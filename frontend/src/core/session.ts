/**
 * SessionModel: what Lemon knows about the current session, fed by the /ws/dashboard stream.
 *
 * Live signals (risk-model codes, call/device/payment state, registry result) switch behaviour
 * patterns on. Each level collects the weight of its patterns seen; the session's level is the highest
 * level whose evidence passes its threshold (LEVEL_THRESHOLD), raised to 6 on a held payment, 7 on a
 * blocked one. The owner match is 97 minus the `own` of every pattern seen.
 * No DOM here: the UI subscribes to `change`, and the phone's prevention ladder to `level`.
 */
import { LEVEL_THRESHOLD, LEVELS, OWNER_LOCK, PATTERNS } from '@/data/levels';
import type { Pattern } from '@/data/types';
import { Emitter } from './emitter';
import { tierN } from './format';
import type {
  BocStatus, CallState, DashboardCommand, DashboardEvent, Device, GuardianInfo, Motion, Payment,
  PreventStatus, PreventStepId, Risk, Tier,
} from './protocol';

/** levels and patterns by key: LEVEL[n], PATTERN[id] */
export const LEVEL = Object.fromEntries(LEVELS.map((l) => [l.n, l]));
export const PATTERN: Record<string, Pattern> = Object.fromEntries(PATTERNS.map((p) => [p.id, p]));

export interface Seen { rel: number; live: boolean; fresh: boolean }
export interface FeedItem { rel: number; lv: number; text: string; ok?: boolean; up?: boolean }
export interface Narration { scenario: string; step: number; of: number; note: string; lv: number; done?: boolean }
export interface PreventState { status: PreventStatus; note: string }
export interface Wipe { ring_bytes: number; segments: number; transcript_bytes: number; cue_evidence_bytes: number; llm_bytes: number }

/** What the phone's prevention ladder needs to know after every evaluation. */
export interface LevelUpdate {
  level: number;
  owner: number;
  replay: boolean;
  seen: string[];
  callLive: boolean;
  realCall: boolean;
  scenario: boolean;
  amount: number | null;
}

interface SessionEvents extends Record<string, unknown> {
  change: void;
  level: LevelUpdate;
  reset: { why: string };
  guardian: GuardianInfo & { status: string; replay: boolean };
  hold: { on: boolean };
  device: Device;
  risk: { tier: Tier; score: number };
  motion: Motion;
  mirror: unknown;
  mirrorTap: { x: number; y: number };
}

export class SessionModel extends Emitter<SessionEvents> {
  // ---- call, money and device state (as the server reports it)
  call: CallState = { state: 'idle' };
  scenario: 'A' | 'B' = 'B';
  payments: Record<string, Payment> = {};
  device: Device = {};
  registry: string | null = null;
  risk: Risk | null = null;
  maxTier: Tier = 'T0';
  boc: BocStatus = { mode: 'mock' };
  stt = { ready: false, label: '' };
  llm = { enabled: false, model: '' };
  clock: number | null = null;
  online = false;

  // ---- what Lemon concluded
  level = 1;
  /** summed weight of the patterns seen, per level (what the threshold chart shows) */
  evidence: Record<number, number> = {};
  owner = 97;
  /** how normal the customer's behaviour looks, 0-100: lowered by every suspicious behaviour (its weight) and by a non-owner holding the phone */
  normality = 97;
  readonly seen = new Map<string, Seen>();
  readonly riskCodes = new Set<string>();
  /** patterns switched on by hand ("simulate") or by the scenario player */
  readonly simulated = new Set<string>();
  readonly fromScenario = new Set<string>();
  /** signal code → the caller's words that triggered it (memory only, dropped on wipe) */
  readonly quotes: Record<string, string> = {};
  readonly done = new Set<string>();
  readonly feed: FeedItem[] = [];
  readonly prevent: Partial<Record<PreventStepId, PreventState>> = {};
  guardian: GuardianInfo | null = null;
  held = false;
  lastSaid = '';
  narration: Narration | null = null;
  wipe: Wipe | null = null;
  /** true while this page's scenario player owns the narration line */
  playing = false;

  private t0 = 0;
  private scnT0 = 0;

  constructor(private readonly sendFn: (cmd: DashboardCommand) => void) { super(); }

  send(cmd: DashboardCommand): void { this.sendFn(cmd); }

  // ------------------------------------------------------------------ clocks
  relNow(ev?: object): number {
    const rel = (ev as { rel?: unknown } | undefined)?.rel;
    if (typeof rel === 'number' && rel > 0) return rel;
    if (this.t0) return (Date.now() - this.t0) / 1000;
    if (this.scnT0) return (Date.now() - this.scnT0) / 1000;
    return 0;
  }

  // ------------------------------------------------------------------ signals → patterns → level
  /** signals present right now: the risk model's + the ones read straight from call/device/payment state */
  liveSignals(): Set<string> {
    const s = new Set(this.riskCodes);
    const d = this.device;
    if (this.call.state === 'ringing' || this.call.state === 'connected') s.add('call_live');
    if (this.registry === 'pass') s.add('call_verified');
    if (d.remote_app || d.screen_share) s.add('remote_access');
    if (d.remote_app) s.add('remote_app');
    if (d.screen_share) s.add('screen_share');
    if (d.boc_sms_link) s.add('boc_sms_link');
    if (d.app_opened_mid_call) s.add('app_opened_mid_call');
    const pays = Object.values(this.payments);
    if (pays.some((p) => p.status === 'completed' && tierN(p.tier) === 0)) s.add('payment_ok');
    if (pays.some((p) => p.status === 'held' || p.status === 'blocked') || tierN(this.maxTier) >= 3) s.add('payment_held');
    if (this.risk?.hard_rules?.length) s.add('rule_hit');
    // a scenario's call steps count as an ongoing call; its "verified" step as a verified one
    if (this.narration && !this.narration.done && [...this.fromScenario].some((id) => PATTERN[id]?.src === 'call')) s.add('call_live');
    if (this.fromScenario.has('verified')) s.add('call_verified');
    return s;
  }

  evaluate(replay: boolean, ev?: object): void {
    const live = this.liveSignals();
    for (const p of PATTERNS) {
      if ((p.unless || []).some((c) => live.has(c))) { this.seen.delete(p.id); continue; }   // e.g. the "unexpected" call was the bank
      const on = (p.signals || []).some((c) => live.has(c)) || this.simulated.has(p.id);
      const st = this.seen.get(p.id);
      if (on && !st) {
        this.seen.set(p.id, { rel: this.relNow(ev), live: true, fresh: !replay });
        this.addFeed({ rel: this.relNow(ev), lv: p.level, text: p.label + (this.simulated.has(p.id) && !this.fromScenario.has(p.id) ? ' (demo)' : ''), ok: p.level === 1 });
      } else if (st) {
        if (st.live && !on && p.level > 1) this.addFeed({ rel: this.relNow(ev), lv: p.level, text: `${p.label}: stopped`, ok: true });
        st.live = on;
      }
    }
    const evidence: Record<number, number> = {};
    for (const id of this.seen.keys()) { const p = PATTERN[id]; evidence[p.level] = (evidence[p.level] || 0) + p.w; }
    this.evidence = evidence;
    let lv = 1;
    for (const l of LEVELS) if (l.n > 1 && (evidence[l.n] || 0) >= LEVEL_THRESHOLD[l.n] - 1e-9) lv = Math.max(lv, l.n);
    if (tierN(this.maxTier) >= 3) lv = Math.max(lv, 6);
    const ownerNow = Math.max(3, Math.min(99, 97 - [...this.seen.keys()].reduce((s, id) => s + (PATTERN[id].own || 0), 0)));
    if (ownerNow < OWNER_LOCK) lv = Math.max(lv, 5);   // not the owner holding the phone: access grab at least
    if (tierN(this.maxTier) >= 4) lv = 7;
    if (lv > this.level && !replay) this.addFeed({ rel: this.relNow(ev), lv, text: `level ${lv} · ${LEVEL[lv].name}`, up: true });
    this.level = lv;

    let own = 97;
    for (const id of this.seen.keys()) own -= PATTERN[id].own || 0;
    own = Math.max(3, Math.min(99, own));
    if (own < OWNER_LOCK && this.owner >= OWNER_LOCK && !replay) this.addFeed({ rel: this.relNow(ev), lv: Math.max(5, lv), text: `owner match ${own}%: not Andreas`, up: true });
    this.owner = own;
    const suspicion = [...this.seen.keys()].reduce((s, id) => s + (PATTERN[id].level > 1 ? Math.max(0, PATTERN[id].w) : 0), 0);
    this.normality = Math.max(3, Math.min(own, Math.round(97 - suspicion * 12)));

    this.emit('change', undefined);
    this.emit('level', {
      level: this.level, owner: this.owner, replay, seen: [...this.seen.keys()],
      callLive: live.has('call_live'), realCall: this.call.state === 'connected',
      scenario: !!(this.narration && !this.narration.done), amount: this.lastAmount(),
    });
  }

  lastAmount(): number | null {
    const ps = Object.values(this.payments);
    return ps.length ? ps[ps.length - 1].amount : null;
  }

  addFeed(f: FeedItem): void {
    this.feed.push(f);
    if (this.feed.length > 80) this.feed.shift();
  }

  /** is the phone waiting for the customer or the guardian? (the scenario player pauses meanwhile) */
  phoneWaiting(): boolean {
    return Object.values(this.prevent).some((x) => x?.status === 'wait') || this.guardian?.req?.status === 'pending';
  }

  // ------------------------------------------------------------------ UI actions
  /** hide the scenario line (stop / close on the scenario bar) */
  clearNarration(): void { this.narration = null; this.emit('change', undefined); }

  /** close the "call audio wiped" receipt */
  dismissWipe(): void { this.wipe = null; this.emit('change', undefined); }

  /** which demo scenario a new call starts with (A: the real bank calls, B: a scammer) */
  setScenario(s: 'A' | 'B'): void { this.scenario = s; this.emit('change', undefined); }

  // ------------------------------------------------------------------ reset
  resetCall(why: string): void {
    if (!this.playing) this.narration = null;   // a scenario that's starting keeps its line
    for (const k of Object.keys(this.prevent) as PreventStepId[]) delete this.prevent[k];
    this.held = false;
    this.owner = 97;
    this.normality = 97;
    if (this.guardian) this.guardian = { ...this.guardian, req: null };
    if (why) this.emit('reset', { why });   // the phone clears its Lemon overlays + lock
    this.riskCodes.clear(); this.simulated.clear(); this.fromScenario.clear(); this.seen.clear(); this.done.clear();
    this.feed.length = 0;
    this.payments = {}; this.registry = null; this.risk = null; this.maxTier = 'T0'; this.device = {}; this.scnT0 = 0;
    for (const k of Object.keys(this.quotes)) delete this.quotes[k];
    this.lastSaid = ''; this.wipe = null;
  }

  // ------------------------------------------------------------------ the event stream
  handle(ev: DashboardEvent): void {
    if (ev.type === 'snapshot') this.onSnapshot(ev);
    else this.dispatch(ev, false);
  }

  private onSnapshot(s: Extract<DashboardEvent, { type: 'snapshot' }>): void {
    this.resetCall(s.reset || !(s.history || []).length ? 'fresh' : '');   // a reconnect mid-call keeps the phone's Lemon state
    this.call = { state: 'idle' };
    this.device = s.device || {};
    if (s.guardian) this.onGuardian({ status: 'snapshot', ...s.guardian }, true);
    for (const id in s.nodes || {}) this.onNode(s.nodes![id], true);
    for (const ev of s.history || []) this.dispatch(ev, true);
    if (s.risk) this.onRisk(s.risk, true);
    (s.payments || []).forEach((p) => this.onPayment(p, true));
    this.onDevice(s.device || {}, true);
    this.onState(s.state, true);
    this.clock = s.clock ?? null;
    this.boc = s.boc;
    this.stt = s.stt;
    this.llm = s.llm;
    this.emit('change', undefined);
  }

  dispatch(ev: DashboardEvent, replay: boolean): void {
    switch (ev.type) {
      case 'node': return this.onNode(ev, replay);
      case 'risk': return this.onRisk(ev, replay);
      case 'transcript':
        if (ev.role === 'caller' && ev.final && ev.text) { this.lastSaid = ev.text; this.emit('change', undefined); }
        return;
      case 'cue':
        if (ev.evidence) this.quotes[ev.code] = ev.evidence;
        this.riskCodes.add(ev.code);   // the risk update follows; this lights the pattern at once
        return this.evaluate(replay, ev);
      case 'pattern': return this.onPattern(ev, replay);
      case 'prevent': return this.onPrevent(ev, replay);
      case 'guardian': return this.onGuardian(ev, replay);
      case 'hold':
        this.held = !!ev.on;
        this.emit('hold', { on: this.held });
        return this.emit('change', undefined);
      case 'state':
        if (!replay && ev.state.state === 'armed' && this.call.state !== 'armed') this.resetCall('arm');
        if (ev.state.state !== 'connected') this.held = false;
        return this.onState(ev.state, replay);
      case 'wipe':
        if (replay) return;
        for (const k of Object.keys(this.quotes)) delete this.quotes[k];
        this.lastSaid = '';
        this.wipe = ev;
        return this.emit('change', undefined);
      case 'payment': return this.onPayment(ev.payment, replay);
      case 'device': return this.onDevice(ev.device, replay);
      case 'clock': this.clock = ev.hour; return this.emit('change', undefined);
      case 'boc': this.boc = ev; return this.emit('change', undefined);
      case 'motion': return this.emit('motion', ev);
      case 'mirror': return this.emit('mirror', ev.state);
      case 'mirror_tap': return this.emit('mirrorTap', { x: ev.x, y: ev.y });
      default: return;
    }
  }

  private onNode(n: { id: string; status: string; rel?: number }, replay: boolean): void {
    if (n.id === 'registry' && n.status !== 'pending' && n.status !== 'running') {
      this.registry = n.status;
      this.evaluate(replay, n);
    }
  }

  private onRisk(r: Risk & { rel?: number }, replay: boolean): void {
    this.risk = r;
    this.riskCodes.clear();
    (r.contributions || []).forEach((c) => this.riskCodes.add(c.code));
    if (r.why !== 'idle' && r.why !== 'armed' && tierN(r.tier) > tierN(this.maxTier)) this.maxTier = r.tier;
    this.emit('risk', { tier: r.tier, score: r.score });
    this.evaluate(replay, r);
  }

  private onPattern(m: Extract<DashboardEvent, { type: 'pattern' }>, replay: boolean): void {
    if (!PATTERN[m.id]) return;
    if (m.on) this.simulated.add(m.id);
    else { this.simulated.delete(m.id); this.seen.delete(m.id); }
    if (m.scenario) {
      this.fromScenario.add(m.id);
      if (Number(m.step) === 1 || !this.scnT0) this.scnT0 = Date.now();
      this.narration = { scenario: m.scenario, step: Number(m.step), of: Number(m.of), note: m.note || '', lv: PATTERN[m.id].level };
    }
    this.evaluate(replay, m);
  }

  private onState(s: CallState, replay: boolean): void {
    const prev = this.call.state;
    this.call = s;
    this.scenario = s.scenario || this.scenario;
    if (s.state === 'connected' && !this.t0) this.t0 = Date.now();
    if (s.state !== 'connected' && s.state !== 'ringing') this.t0 = 0;
    if (!replay && prev && prev !== s.state) {
      if (s.state === 'connected') this.addFeed({ rel: 0, lv: 2, text: `call connected · ${s.caller_id || 'unknown number'}` });
      if (s.state === 'ended') this.addFeed({ rel: this.relNow(), lv: 1, text: 'call ended', ok: true });
    }
    this.evaluate(replay, s);
  }

  private onPayment(p: Payment, replay: boolean): void {
    this.payments[p.id] = p;
    if (tierN(p.tier) > tierN(this.maxTier) && (p.status === 'held' || p.status === 'blocked')) this.maxTier = p.tier;
    this.evaluate(replay, p);
  }

  private onDevice(d: Device, replay: boolean): void {
    this.device = { ...d };
    this.emit('device', this.device);
    this.evaluate(replay, d);
  }

  private onPrevent(m: { step: PreventStepId; status: PreventStatus; note?: string; rel?: number }, replay: boolean): void {
    const was = this.prevent[m.step]?.status;
    this.prevent[m.step] = { status: m.status, note: m.note || '' };
    const lv = ({ warn: 4, hold: 5, voice: 6, guardian: 7, owner: 5 } as Record<string, number>)[m.step] || this.level;
    if (!replay && m.status !== was && m.note) this.addFeed({ rel: this.relNow(m), lv, text: `Lemon: ${m.note}`, ok: m.status === 'done' });
    this.emit('change', undefined);
  }

  private onGuardian(m: GuardianInfo & { status: string; rel?: number }, replay: boolean): void {
    this.guardian = { guardian: m.guardian, req: m.req, online: m.online, customer: m.customer };
    if (!replay && m.req && ['approve', 'block', 'call'].includes(m.status)) {
      const what = ({ approve: 'approved', block: 'blocked + froze the card', call: 'is calling Andreas' } as Record<string, string>)[m.status];
      this.addFeed({ rel: this.relNow(m), lv: 7, text: `guardian ${m.guardian.name}: ${what}`, ok: true });
    }
    this.emit('guardian', { ...m, replay });
    this.emit('change', undefined);
  }
}
