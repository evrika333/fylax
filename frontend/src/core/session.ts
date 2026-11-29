/**
 * SessionModel: what Lemon knows about the current session, fed by the /ws/dashboard stream.
 *
 * Live signals (risk-model codes, call/device/payment state, registry result) switch behaviour
 * patterns on. Each level collects the weight of its patterns seen; the session's level is the highest
 * level whose evidence passes its threshold (LEVEL_THRESHOLD), raised to 6 on a held payment, 7 on a
 * blocked one. The owner match is 97 minus the `own` of every pattern seen.
 *
 * Suspicion is not forever (data/logic.ts DECAY): once nothing suspicious has happened for a few
 * seconds, every behaviour's weight halves with time (unless it is a state that is still there, or a
 * sticky fact), and the level steps down one level at a time. The customer's answers at Lemon's
 * decision points are behaviours too: a risky answer adds weight, a safe one (`relief`) clears a share
 * of the suspicion at once. tick() moves the clock; the page calls it every second.
 * No DOM here: the UI subscribes to `change`, and the phone's prevention ladder to `level`.
 */
import { LEVEL_THRESHOLD, LEVELS, OWNER_LOCK, PATTERNS } from '@/data/levels';
import { DECAY, STATE_SIGNALS, type FloorId } from '@/data/logic';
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

export interface Seen {
  rel: number;
  live: boolean;
  fresh: boolean;
  /** ms clock when it was (last) triggered */
  at: number;
  /** what's left after safe decisions cleared part of it (1 = all of it) */
  scale: number;
  /** what's left after fading with time (1 = all of it) */
  factor: number;
  /** it doesn't fade right now (a state still on, a call still running, or a sticky fact) */
  holding: boolean;
}
/** one step on the session's path: a behaviour, an answer, a level change */
export interface TrailItem { at: number; rel: number; kind: 'behaviour' | 'safe' | 'risky' | 'up' | 'down' | 'fade'; lv: number; id?: string; text: string }
/** where the decay clock stands (the Logic view and the X-ray read it) */
export interface DecayInfo { quietS: number; graceLeftS: number; fading: boolean; target: number; nextDropS: number | null }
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
  /** the level the evidence + floors point at right now (the level follows it, one step down at a time) */
  target = 1;
  /** the floors under the level right now (bank hold, not the owner…) */
  floors = new Set<FloorId>();
  /** the path the session took: behaviours, the customer's answers, level changes */
  readonly trail: TrailItem[] = [];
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
  /** ms: the last time something suspicious was triggered (the decay clock starts from here) */
  private lastActivity = 0;
  /** ms: the last level change (a drop waits DECAY.stepDownS after it) */
  private lastStep = 0;
  /** behaviours that faded while their signal was still on: not counted again until the signal goes off */
  private readonly faded = new Set<string>();
  /** the bank tier the guardian released (floors from the bank only count above it) */
  private releasedTier = 0;
  private guardianBlocked = false;
  /** the real phone (/snatch, mirrored) is showing one of Lemon's questions/warnings: the decay clock waits for the answer */
  private prompt = false;

  constructor(private readonly sendFn: (cmd: DashboardCommand) => void, private readonly now: () => number = Date.now) { super(); }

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

  /** a behaviour's weight right now: its weight × what safe decisions left × what time left */
  weightNow(id: string): number {
    const st = this.seen.get(id), p = PATTERN[id];
    return st && p ? p.w * st.scale * st.factor : 0;
  }

  /** how far the decay clock has run */
  decayInfo(): DecayInfo {
    const now = this.now();
    const quietS = this.lastActivity ? (now - this.lastActivity) / 1000 : 0;
    const fading = [...this.seen.values()].some((st) => !st.holding && st.factor < 1);
    const nextDropS = this.target < this.level ? Math.max(0, DECAY.stepDownS - (now - this.lastStep) / 1000) : null;
    return { quietS, graceLeftS: this.lastActivity ? Math.max(0, DECAY.graceS - quietS) : 0, fading, target: this.target, nextDropS };
  }

  /** move the clock: suspicion fades and the level steps down (called every second by the page) */
  tick(): void {
    if (this.seen.size || this.level > 1) this.evaluate(false, undefined, true);
  }

  /** what the screens show, coarsely: a tick only re-renders when this changes */
  private shown = '';

  private trailAdd(t: Omit<TrailItem, 'at'>): void {
    this.trail.push({ at: this.now(), ...t });
    if (this.trail.length > 60) this.trail.shift();
  }

  evaluate(replay: boolean, ev?: object, fromTick = false): void {
    const now = this.now();
    // a decision is open on a phone (tip, IBAN question, "don't send", hold, voice check, guardian): nothing fades meanwhile
    if (this.prompt || this.phoneWaiting()) this.lastActivity = Math.max(this.lastActivity, now);
    const live = this.liveSignals();
    const callOn = live.has('call_live');
    for (const p of PATTERNS) {
      if ((p.unless || []).some((c) => live.has(c))) { this.seen.delete(p.id); continue; }   // e.g. the "unexpected" call was the bank
      const bySignal = (p.signals || []).some((c) => live.has(c));
      if (!bySignal) this.faded.delete(p.id);   // its signal went away: a new one counts again
      const on = (bySignal && !this.faded.has(p.id)) || this.simulated.has(p.id);
      const st = this.seen.get(p.id);
      if (on && !st) this.trigger(p, now, replay, ev);
      else if (st) {
        if (st.live && !on && p.level > 1) this.addFeed({ rel: this.relNow(ev), lv: p.level, text: `${p.label}: stopped`, ok: true });
        st.live = on;
      }
    }
    // fading: quiet time after the last suspicious behaviour, then each weight halves per its level's half-life
    for (const [id, st] of this.seen) {   // forget() deletes while iterating: fine for a Map
      const p = PATTERN[id];
      st.holding = !!p.sticky || (st.live && (p.signals || []).some((c) => STATE_SIGNALS.has(c) && live.has(c))) || (p.src === 'call' && callOn && st.live);
      // the story has ended (guardian blocked, bank blocked): freeze, so the ending frame keeps every behaviour
      if (st.holding || replay || this.guardianBlocked || this.floors.has('bank_block')) { st.factor = 1; continue; }
      const age = (now - Math.max(st.at, this.lastActivity)) / 1000 - DECAY.graceS;
      st.factor = age > 0 ? 0.5 ** (age / (DECAY.halfLifeS[p.level] || 30)) : 1;
      if (st.factor * st.scale < DECAY.goneAt) this.forget(id, p, ev);
    }

    const evidence: Record<number, number> = {};
    // a safe answer works once, through its relief when it's given: it doesn't keep cancelling what comes after (a retried transfer counts again)
    for (const id of this.seen.keys()) { const p = PATTERN[id]; if (p.choice === 'safe') continue; evidence[p.level] = (evidence[p.level] || 0) + this.weightNow(id); }
    this.evidence = evidence;

    let own = 97;
    for (const [id, st] of this.seen) own -= (PATTERN[id].own || 0) * st.scale * st.factor;
    own = Math.round(Math.max(3, Math.min(99, own)));

    // the level the evidence points at, then the floors no evidence can talk down
    let lv = 1;
    for (const l of LEVELS) if (l.n > 1 && (evidence[l.n] || 0) >= LEVEL_THRESHOLD[l.n] - 1e-9) lv = Math.max(lv, l.n);
    const tier = tierN(this.maxTier), bank = tier > this.releasedTier ? tier : 0;
    const floors = new Set<FloorId>();
    if (bank >= 3) floors.add('bank_hold');
    if (bank >= 4) floors.add('bank_block');
    if (own < OWNER_LOCK) floors.add('not_owner');   // not the owner holding the phone: access grab at least
    if (this.guardianBlocked) floors.add('guardian_block');
    if (floors.has('bank_hold')) lv = Math.max(lv, 6);
    if (floors.has('not_owner')) lv = Math.max(lv, 5);
    if (floors.has('bank_block') || floors.has('guardian_block')) lv = 7;
    this.floors = floors;
    this.target = lv;

    // the level rises at once, and falls one step at a time
    const was = this.level;
    if (replay || lv > this.level) this.level = lv;
    else if (lv < this.level && now - this.lastStep >= DECAY.stepDownS * 1000) this.level -= 1;
    if (this.level !== was) {
      this.lastStep = now;
      if (!replay) {
        const up = this.level > was;
        this.addFeed({ rel: this.relNow(ev), lv: this.level, text: `level ${this.level} · ${LEVEL[this.level].name}${up ? '' : ' (calming down)'}`, up, ok: !up });
        this.trailAdd({ rel: this.relNow(ev), kind: up ? 'up' : 'down', lv: this.level, text: `${up ? '↑' : '↓'} ${this.level} ${LEVEL[this.level].name}` });
      }
    }

    if (own < OWNER_LOCK && this.owner >= OWNER_LOCK && !replay) this.addFeed({ rel: this.relNow(ev), lv: Math.max(5, this.level), text: `owner match ${own}%: not Andreas`, up: true });
    this.owner = own;
    const suspicion = [...this.seen.keys()].reduce((sum, id) => sum + (PATTERN[id].level > 1 ? Math.max(0, this.weightNow(id)) : 0), 0);
    this.normality = Math.max(3, Math.min(own, Math.round(97 - suspicion * 12)));

    // a clock tick only tells the screens when something they show moved (a weight by 5%, the level, the floors)
    const shown = `${this.level}|${this.target}|${own}|${this.normality}|${[...floors].join()}|${[...this.seen.keys()].map((id) => `${id}:${Math.round(this.weightNow(id) * 20)}`).join()}`;
    const quietTick = fromTick && shown === this.shown;
    this.shown = shown;
    if (quietTick) return;
    this.emit('change', undefined);
    this.emit('level', {
      level: this.level, owner: this.owner, replay, seen: [...this.seen.keys()],
      callLive: callOn, realCall: this.call.state === 'connected',
      scenario: !!(this.narration && !this.narration.done), amount: this.lastAmount(),
    });
  }

  /** a behaviour starts: it's remembered, a safe answer clears part of what came before */
  private trigger(p: Pattern, now: number, replay: boolean, ev?: object): void {
    const rel = this.relNow(ev);
    if (p.relief) {
      for (const st of this.seen.values()) st.scale *= 1 - p.relief;
      this.lastStep = Math.min(this.lastStep, now - DECAY.stepDownS * 1000 + 1500);   // the first step down comes soon
    }
    if (p.w > 0 && p.level > 1) this.lastActivity = now;
    this.seen.set(p.id, { rel, live: true, fresh: !replay, at: now, scale: 1, factor: 1, holding: false });
    this.addFeed({ rel, lv: p.level, text: p.label + (this.simulated.has(p.id) && !this.fromScenario.has(p.id) ? ' (demo)' : ''), ok: p.level === 1 || p.w < 0 });
    if (!replay) this.trailAdd({ rel, kind: p.choice || 'behaviour', lv: p.level, id: p.id, text: p.label });
  }

  /** a behaviour faded away: forgotten until it happens again */
  private forget(id: string, p: Pattern, ev?: object): void {
    this.seen.delete(id);
    this.simulated.delete(id);
    if ((p.signals || []).length) this.faded.add(id);
    if (p.level > 1 && p.w > 0) this.trailAdd({ rel: this.relNow(ev), kind: 'fade', lv: p.level, id, text: `${p.label}: faded` });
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
    this.level = 1; this.target = 1; this.floors = new Set(); this.evidence = {};
    this.lastActivity = 0; this.lastStep = 0; this.releasedTier = 0; this.guardianBlocked = false; this.prompt = false;
    this.faded.clear(); this.trail.length = 0;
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
      case 'mirror': {
        const v = (ev.state || {}) as { tip?: unknown; ibanCheck?: unknown; warnSend?: unknown; blocked?: unknown };
        this.prompt = !!(v.tip || v.ibanCheck || v.warnSend || v.blocked);
        return this.emit('mirror', ev.state);
      }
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
    // sent again (e.g. the same transfer retried after a safe answer): it counts again, at full weight
    if (m.on) { if (PATTERN[m.id].w > 0 && !replay) this.seen.delete(m.id); this.simulated.add(m.id); }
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
    // the lockdown lifted (right passcode, or the guardian): the owner is back, most suspicion clears
    if (m.step === 'owner' && m.status === 'done' && was !== 'done' && !this.seen.has('owner_back')) { this.simulated.add('owner_back'); this.evaluate(replay, m); }
    const lv = ({ warn: 4, hold: 5, voice: 6, guardian: 7, owner: 5 } as Record<string, number>)[m.step] || this.level;
    if (!replay && m.status !== was && m.note) this.addFeed({ rel: this.relNow(m), lv, text: `Lemon: ${m.note}`, ok: m.status === 'done' });
    this.emit('change', undefined);
  }

  private onGuardian(m: GuardianInfo & { status: string; rel?: number }, replay: boolean): void {
    this.guardian = { guardian: m.guardian, req: m.req, online: m.online, customer: m.customer };
    // the guardian's answer is a decision too: approve releases the bank's hold, block freezes everything
    if (m.status === 'approve' && !this.seen.has('guardian_ok')) {
      this.releasedTier = tierN(this.maxTier);
      this.simulated.add('guardian_ok');
      this.evaluate(replay, m);
    }
    if (m.status === 'block' && !this.guardianBlocked) { this.guardianBlocked = true; this.evaluate(replay, m); }
    if (!replay && m.req && ['approve', 'block', 'call'].includes(m.status)) {
      const what = ({ approve: 'approved', block: 'blocked + froze the card', call: 'is calling Andreas' } as Record<string, string>)[m.status];
      this.addFeed({ rel: this.relNow(m), lv: 7, text: `guardian ${m.guardian.name}: ${what}`, ok: true });
    }
    this.emit('guardian', { ...m, replay });
    this.emit('change', undefined);
  }
}
