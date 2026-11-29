/**
 * SnatchModel: the real phone on /snatch. It looks and works like a normal phone (home screen,
 * Phone, Messages, Photos, the bank app). Lemon watches in the background:
 *   real signals  snatch (jolt + spin) · moving away (step rhythm) · held differently (tilt) ·
 *                 first tap in the bank app · keystroke rhythm · pasted IBAN · wrong passcodes
 * Each one goes to the server as a dashboard `pattern` op with narration (the same path as the
 * scenario player), so the laptop's map, owner meter, prevention row and simulated phone follow.
 * A snatch puts the phone in LOCKDOWN at once: full-screen block, passcode to unlock, guardian asked.
 *
 * The view state (`view`) is plain data: it is what the laptop mirrors (op "mirror").
 */
import { OWNER_LOCK, PATTERNS } from '@/data/levels';
import { Emitter } from '../emitter';
import type { DashboardCommand, DashboardEvent, GuardianInfo } from '../protocol';
import { LiveSocket } from '../socket';
import { SnatchDetector } from './detector';

const SCENARIO = 'Stolen phone · live iPhone sensors';
const STEPS_OF = 8;
const BALANCE = 4820;
const OWNER_KEY_MS = 280;   // demo profile: Andreas's median time between keys
const KEY_BAND = 0.35;      // ±35% counts as his rhythm
const PIN = '1234';         // demo passcode
/** the investment article on the News app (the demo's lure): a Cyprus lemon grove "investment" */
export const ARTICLE = { site: 'Cyprus Money Daily', payee: 'Golden Grove Citrus Ltd', iban: 'LT34 3250 0457 1290 4471', reference: 'LEMON10', stake: 200, payout: 350, days: 10 };
const LURE_WINDOW_MS = 10 * 60_000;   // the bank app / a transfer opened this soon after the article counts as "straight from the article"
const READ_LOCK_S = 8;            // Lemon's question can't be answered before it has been read for this long
const HESITATION_MS = 8_000;
const TIP_LOCK_S = 4;             // the level-4 tip can be closed after this long      // this long without touching the transfer form = hesitation
const INVEST_SCENARIO = 'Investment article · live phone';
const OWN: Record<string, number> = Object.fromEntries(PATTERNS.map((p) => [p.id, p.own || 0]));
const LABEL: Record<string, string> = Object.fromEntries(PATTERNS.map((p) => [p.id, p.label]));

export type Screen = 'home' | 'bank' | 'phone' | 'messages' | 'photos' | 'news';
export type BankView = 'home' | 'statement' | 'transfer' | 'limits' | 'cards';
export interface Msg { text: string; ok: boolean }

/** Everything the phone shows: drawn by <SnatchPhone>, and sent to the laptop as the mirror. */
export interface SnatchView {
  screen: Screen;
  bankView: BankView;
  /** the Lemon card on the home screen */
  protection: { on: boolean; sub: string };
  lockdown: boolean;
  /** the full-screen lockdown (passcode) */
  block: { msg: string; guardian: string; digits: number; shake: number } | null;
  /** the money-lock sheet (owner match below the lock line) */
  moneyLock: { title: string; text: string; guardian: string; approved: boolean } | null;
  form: { name: string; iban: string; amount: string };
  focus: string;
  sendMsg: Msg | null;
  limitMsg: Msg | null;
  calling: string | null;
  thread: number;
  threads: Array<{ name: string; msgs: Array<[string, boolean]> }>;
  /** a Lemon notification banner at the top of the phone (info = level 2, warn = 3, stop = 6) */
  notice: { title: string; body: string; tone?: 'info' | 'warn' | 'stop' } | null;
  /** level 4: Lemon's tip sheet when a transfer to a new recipient opens right after the article */
  tip: { left: number } | null;
  /** level 6+: Lemon advised against this payment, the Send button says so */
  warnSend: boolean;
  /** Lemon's question after the article's IBAN is pasted: the answers unlock after `left` seconds of reading */
  ibanCheck: { left: number } | null;
  /** the payment was stopped through the banks' shared scam-account API; a guardian call is needed */
  blocked: { amount: number; name: string; reports: number; banks: number; kind: string; stage: 'blocked' | 'approved' | 'refused' } | null;
  /** which screen is scrolled how far (0 top … 1 bottom), so the mirror scrolls along */
  scroll: { key: string; r: number };
  /** payments as the bank receives them (the laptop's bank view shows these, without anything from Lemon) */
  payments: Array<{ id: string; amount: number; name: string; iban: string }>;
}

const THREADS = (): SnatchView['threads'] => [
  { name: 'Eleni Michael', msgs: [['Are you coming for dinner on Sunday?', false], ['Yes! What time?', true], ['See you at 7? 🙂', false]] },
  { name: 'Kostas (work)', msgs: [['Did you get the numbers?', false], ['Report is on the drive', false]] },
  { name: 'Mum', msgs: [['Call me when you can', false]] },
];

/** the phone's starting view: home screen, protection off, empty forms */
export const blankView = (): SnatchView => ({
  screen: 'home', bankView: 'home', protection: { on: false, sub: 'tap to turn on protection' }, lockdown: false, block: null, moneyLock: null,
  form: { name: '', iban: '', amount: '' }, focus: '', sendMsg: null, limitMsg: null, calling: null, thread: -1, threads: THREADS(),
  notice: null, tip: null, warnSend: false, ibanCheck: null, blocked: null, payments: [], scroll: { key: '', r: 0 },
});

interface SnatchEvents extends Record<string, unknown> { change: void; tap: { x: number; y: number } }

export class SnatchModel extends Emitter<SnatchEvents> {
  view: SnatchView = blankView();
  readonly detector = new SnatchDetector();
  private socket: LiveSocket<DashboardEvent, DashboardCommand>;
  /** the session is on: the laptop was reset for it, the story is tracked and the screen is mirrored */
  private live = false;
  /** motion sensors are on (iOS asks inside a tap; refusing them leaves the session on) */
  private started = false;
  private starting = false;
  private myReset = 0;
  private sent = new Set<string>();
  private step = 0;
  private owner = 97;
  private locked = false;
  private guardian: GuardianInfo | null = null;
  private wrongPins = 0;
  private pin = '';
  private firstAction = '';
  /** the investment-article story: when the article was last open, and the transfer form's activity */
  private lure = { readAt: 0, leftAt: 0, lastInput: 0, returns: 0 };
  private readTimer = 0;
  private tipTimer = 0;
  private noticeTimer = 0;
  private keys = { last: 0, gaps: [] as number[], field: '', judged: false };
  private movingFallback = 0;
  private wake: { release(): Promise<void> } | null = null;

  constructor() {
    super();
    this.socket = new LiveSocket(() => '/ws/dashboard', { onMessage: (ev) => this.onEvent(ev) });
    const d = this.detector;
    d.on('snatch', ({ pa, pr }) => this.onSnatch(pa, pr, pa === 0 && pr === 0));
    d.on('moving', ({ cadence }) => {
      clearTimeout(this.movingFallback);
      this.pattern('new_place', `Real accelerometer: ${cadence.toFixed(1)} steps a second, ${cadence >= 2.4 ? 'running' : 'walking fast'}, right after the grab. The phone is moving away from where Andreas left it.`);
    });
    d.on('grip', ({ b, g, d: off, learnB, learnG }) => this.pattern('grip_unfamiliar',
      `Real gyro: now held at ${Math.round(b)}° tilt, ${Math.round(Math.abs(g))}° to the side. Andreas holds it at ${Math.round(learnB)}° and ${Math.round(Math.abs(learnG))}° (${Math.round(off)}° off).`));
  }

  connect(): void {
    this.socket.connect();
    window.setInterval(() => this.relayMotion(), 80);
    window.setInterval(() => this.relayMirror(), 120);
    window.setInterval(() => this.watchHesitation(), 1000);
    document.addEventListener('copy', () => this.onCopy(String(document.getSelection() || '')));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this.started && !this.wake) void this.keepAwake(); });
  }

  private send(cmd: DashboardCommand, queue = true): void { this.socket.send(cmd, queue); }
  private changed(): void { this.emit('change', undefined); }
  private set(patch: Partial<SnatchView>): void { this.view = { ...this.view, ...patch }; this.changed(); }

  // ------------------------------------------------------------------ switching protection on (iOS asks for motion access inside a tap)
  async start(): Promise<void> {
    // The session starts NOW, synchronously, inside the first tap: the reset has to reach the server
    // before that tap's own action (e.g. opening News). Starting it after the awaits below wiped the
    // article the person had just opened, and the whole story never fired.
    if (!this.live) {
      this.live = true;
      this.myReset = Date.now();
      this.send({ op: 'reset' });
      this.begin();
    }
    if (this.starting || this.started) return;
    this.starting = true;
    try {
      const DM = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
      const DO = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
      if (typeof DM?.requestPermission === 'function' && (await DM.requestPermission()) !== 'granted') throw new Error('motion access refused: Safari aA → Website Settings → Motion → Allow');
      if (typeof DO?.requestPermission === 'function') await DO.requestPermission().catch(() => 'denied');
    } catch (err) {
      this.starting = false;
      return this.set({ protection: { on: false, sub: (err as Error).message || String(err) } });
    }
    window.addEventListener('devicemotion', (e) => this.detector.onMotion(e));
    window.addEventListener('deviceorientation', (e) => this.detector.onOrientation(e));
    this.detector.begin();   // learn the grip now that sensor data flows
    await this.keepAwake();
    this.started = true; this.starting = false;
    this.set({ protection: { on: true, sub: 'watching how this phone is held and used' } });
    setTimeout(() => { if (!this.detector.gotData) this.set({ protection: { on: false, sub: 'no motion data: use Safari on https and allow Motion access' } }); }, 2500);
  }

  private async keepAwake(): Promise<void> {
    try { this.wake = await (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* not supported */ }
  }

  /** (re)start watching: learn the owner's grip silently for 3 s, then wait for a grab */
  private begin(): void {
    this.sent.clear(); this.step = 0; this.owner = 97; this.locked = false;
    this.detector.begin();
    this.set({ protection: { on: true, sub: 'watching how this phone is held and used' } });
    setTimeout(() => this.pattern('usual_device', "Andreas's own iPhone, unlocked, in his hand. Lemon learns how he holds it (real gyro, 3 s)."), 500);
  }

  /** the laptop pressed reset: back to a fresh, protected phone (motion access stays granted) */
  private softReset(): void {
    clearTimeout(this.movingFallback);
    this.pin = ''; this.wrongPins = 0; this.firstAction = '';
    this.keys = { last: 0, gaps: [], field: '', judged: false };
    this.lure = { readAt: 0, leftAt: 0, lastInput: 0, returns: 0 };
    clearInterval(this.readTimer); clearInterval(this.tipTimer); clearTimeout(this.noticeTimer);
    this.view = { ...blankView(), protection: this.view.protection };
    this.begin();
  }

  // ------------------------------------------------------------------ patterns → server
  private pattern(id: string, note: string, scenario = SCENARIO): void {
    if (this.sent.has(id) || !(id in OWN)) return;
    this.sent.add(id);
    this.step += 1;
    this.owner = Math.max(0, this.owner - OWN[id]);
    this.send({ op: 'pattern', id, on: true, note, scenario, step: this.step, of: Math.max(STEPS_OF, this.step) });
    if (scenario === INVEST_SCENARIO) this.preventFor(id);
    if (this.owner < OWNER_LOCK && !this.locked) this.lockMoney();
    else if (this.locked) this.refreshLockText();
  }

  private reasons(): string[] { return [...this.sent].filter((id) => OWN[id]).map((id) => LABEL[id]); }

  // ------------------------------------------------------------------ the snatch → lockdown
  private onSnatch(pa: number, pr: number, fake: boolean): void {
    const when = new Date().toTimeString().slice(0, 5);
    this.pattern('snatch', fake
      ? `${when}. (simulated grab) The phone is grabbed off the table, still unlocked.`
      : `${when}. Real sensors: a jolt of ${pa.toFixed(1)} m/s² and a ${Math.round(pr)}°/s spin at the same moment. The phone was grabbed, still unlocked.`);
    this.firstAction = ''; this.keys = { last: 0, gaps: [], field: '', judged: false };   // from here on, whoever holds it is checked
    this.lockdown();
    this.movingFallback = window.setTimeout(() => {
      if (!this.sent.has('new_place')) { this.detector.markMoving(); this.pattern('new_place', "(scripted) The phone moves fast across town, away from Andreas's usual places."); }
    }, 10000);
  }

  private lockdown(): void {
    this.locked = true;
    this.send({ op: 'prevent', step: 'owner', status: 'on', note: 'LOCKDOWN: phone snatched, money actions locked' });
    this.send({ op: 'guardian_request', level: 7, reasons: ['Phone snatched'], why: "Andreas's phone was snatched: Lemon put it in lockdown" });
    this.pin = ''; this.wrongPins = 0;
    this.set({
      lockdown: true, calling: null, protection: { on: true, sub: 'LOCKDOWN: phone blocked' },
      block: { msg: 'This phone was snatched. Enter the passcode to unlock it.', guardian: this.guardianLine(), digits: 0, shake: 0 },
    });
  }

  private lockMoney(): void {
    this.locked = true;
    this.send({ op: 'guardian_request', level: 7, reasons: this.reasons(), why: `the person using the phone doesn't match Andreas (owner match ${this.owner}%)` });
    this.refreshLockText(true);
  }

  private refreshLockText(open = false): void {
    const text = this.view.lockdown
      ? `${this.reasons().join(', ')}. This phone was snatched: payments, transfers and limit changes are locked, even though the phone and the bank app are unlocked.`
      : `${this.reasons().join(', ')}. Lemon locked money actions, even though the phone and the bank app are unlocked.`;
    const ml = this.view.moneyLock;
    if (!ml && !open) return;
    this.set({ moneyLock: { title: this.view.lockdown ? 'Lemon lockdown' : "This doesn't look like Andreas", text, guardian: this.guardianLine(), approved: false } });
  }

  private guardianLine(): string {
    const g = this.guardian, who = g?.guardian ? `${g.guardian.name.split(' ')[0]} (${g.guardian.relation})` : 'the guardian';
    const s = g?.req?.status;
    if (s === 'approve') return `${who} approved: unlocked.`;
    if (s === 'block') return `${who} blocked it and froze the card.`;
    if (g?.req?.calling) return `${who} is calling Andreas…`;
    return `${who} has been asked to approve or block.`;
  }

  // ------------------------------------------------------------------ passcode
  pinKey(k: string): void {
    const b = this.view.block;
    if (!b) return;
    if (k === 'del') { this.pin = this.pin.slice(0, -1); return this.set({ block: { ...b, digits: this.pin.length } }); }
    if (this.pin.length >= 4) return;
    this.pin += k;
    this.set({ block: { ...b, digits: this.pin.length } });
    if (this.pin.length < 4) return;
    if (this.pin === PIN) { setTimeout(() => this.unlock('passcode'), 150); return; }
    this.wrongPins += 1; this.pin = '';
    setTimeout(() => {
      const cur = this.view.block;
      if (!cur) return;
      this.set({ block: { ...cur, digits: 0, shake: cur.shake + 1, msg: this.wrongPins >= 3 ? 'Too many wrong tries. The phone stays locked.' : `Wrong passcode (${this.wrongPins} of 3).` } });
    }, 120);
    if (this.wrongPins === 2) this.pattern('wrong_pin', "Two wrong passcodes on the lockdown screen: someone who doesn't know the code is trying to get in.");
  }

  /** back to normal: the right passcode (the owner), or the guardian approved */
  private unlock(by: 'passcode' | 'guardian'): void {
    this.locked = false;
    clearTimeout(this.movingFallback);
    this.send({ op: 'prevent', step: 'owner', status: 'done', note: by === 'passcode' ? 'owner unlocked the phone with the passcode' : 'guardian approved: lockdown lifted' });
    this.detector.rearm();   // keep watching for the next grab
    this.set({ lockdown: false, block: null, moneyLock: null, screen: 'home', protection: { on: true, sub: by === 'passcode' ? 'unlocked with the passcode · watching' : 'guardian approved · watching' } });
  }

  // ------------------------------------------------------------------ apps
  openApp(s: Screen): void {
    if (this.view.lockdown) return;
    this.trackLure(s);
    this.set({ screen: s, ...(s === 'bank' ? { bankView: 'home' as const } : {}), ...(s === 'messages' ? { thread: -1 } : {}) });
  }

  goHome(): void { this.trackLure('home'); this.set({ screen: 'home' }); }

  /** the bank app: the first thing done after a snatch is a behaviour signal */
  go(v: BankView): void {
    if (!this.firstAction && this.detector.phase === 'stolen') {
      this.firstAction = v;
      if (v === 'transfer' || v === 'limits') this.pattern('nav_unfamiliar', `First tap in the bank app: ${v === 'transfer' ? 'Transfer' : 'Limits'}. Andreas always opens his statement first.`);
    }
    if (v === 'transfer') this.onTransferOpened();
    this.set({ bankView: v, focus: v === 'transfer' ? 'tName' : '' });
  }

  setField(field: keyof SnatchView['form'], value: string): void {
    this.lure.lastInput = Date.now();
    this.set({ form: { ...this.view.form, [field]: value } });
    if (field === 'iban' && this.sent.has('investment_lure') && value.replace(/\s/g, '').toUpperCase().includes(ARTICLE.iban.replace(/\s/g, ''))) this.ibanFromArticle(this.pasted ? 'pasted' : 'typed');
  }
  /** a paste into a transfer field (the DOM paste event: more reliable on iOS than the input's inputType) */
  onPaste(fieldId: string): void {
    this.lure.lastInput = Date.now();
    if (fieldId === 'tIban') { this.pasted = true; setTimeout(() => { this.pasted = false; }, 1500); }
  }
  private pasted = false;

  /** something was copied: the article's Copy button, or text selected and copied while the article is open */
  onCopy(text = ''): void {
    const digits = ARTICLE.iban.replace(/\s/g, '');
    if (this.view.screen !== 'news' && !text.replace(/\s/g, '').toUpperCase().includes(digits)) return;
    this.pattern('iban_copied', `Real: he copies the IBAN "${ARTICLE.iban}" out of the news article. People don't copy bank accounts from the news.`, INVEST_SCENARIO);
  }

  setFocus(id: string): void { this.lure.lastInput = Date.now(); if (this.view.focus !== id) this.set({ focus: id }); }

  /** keystroke timing across the transfer form (only single typed characters count) */
  onKey(fieldId: string, inputType: string, data: string | null): void {
    if (fieldId === 'tIban' && inputType === 'insertFromPaste' && this.sent.has('investment_lure')) this.ibanFromArticle('pasted');
    if (this.detector.phase !== 'stolen') return;   // the owner's own typing before a snatch isn't judged
    const t = performance.now();
    if (inputType === 'insertFromPaste' && fieldId === 'tIban') {
      this.pattern('pasted_iban', 'Real input: the IBAN was pasted in, not typed or picked from saved payees.');
      return;
    }
    const k = this.keys;
    if (inputType !== 'insertText' || !data || data.length !== 1) { k.last = 0; return; }
    if (k.last && k.field === fieldId && t - k.last < 2000) k.gaps.push(t - k.last);
    k.last = t; k.field = fieldId;
    if (k.gaps.length >= 8 && !this.sent.has('typing_unfamiliar') && !k.judged) {
      const g = [...k.gaps].sort((x, y) => x - y), med = g[g.length >> 1];
      if (Math.abs(med - OWNER_KEY_MS) / OWNER_KEY_MS > KEY_BAND) {
        this.pattern('typing_unfamiliar', `Real keystrokes: ${Math.round(med)} ms between keys (${med < OWNER_KEY_MS ? 'faster' : 'slower'} than Andreas's ${OWNER_KEY_MS} ms). This is not his typing.`);
      } else k.judged = true;
    }
  }

  sendMoney(): void {
    const { name, iban } = this.view.form, amt = parseFloat(this.view.form.amount.replace(',', '.')) || 0;
    const refuse = (text: string) => this.set({ sendMsg: { text, ok: false } });
    if (!name.trim() || !iban.trim() || !amt) return refuse('Fill in payee, IBAN and amount.');
    if (this.detector.phase !== 'stolen') {
      // the bank receives the request either way (the laptop's bank view: what the bank sees without Lemon)
      this.set({ payments: [...this.view.payments, { id: 'p' + Date.now(), amount: amt, name: name.trim(), iban: iban.trim() }] });
      if (this.sent.has('investment_lure') || this.sent.has('lure_to_payment')) { void this.apiCheck(amt, name.trim(), iban.trim()); return; }
      return this.set({ sendMsg: { text: 'Demo: would be sent. No real money moves.', ok: true } });
    }
    const pct = Math.round((amt / BALANCE) * 100);
    const eur = '€' + amt.toLocaleString('en-GB', { maximumFractionDigits: 2 });
    this.pattern('new_payee', `A new payee: "${name.trim()}". Never paid before.`);
    if (amt >= BALANCE * 0.8) this.pattern('drain', `${eur}, ${pct}% of the balance, to the new payee. ${this.locked ? 'Refused: payments are locked until the guardian answers.' : 'Lemon stops it and asks the guardian.'}`);
    else if (amt >= 1000) this.pattern('big_amount', `${eur} to a brand-new payee: far above Andreas's normal.`);
    if (this.locked && this.guardian?.req?.status !== 'approve') { this.refreshLockText(true); return refuse(`Refused by Lemon: ${eur} not sent. Money actions are locked.`); }
    if (amt >= 1000) {
      this.send({ op: 'guardian_request', level: 7, reasons: ['New payee', `${eur} (${pct}% of the balance)`], why: 'a large payment to a new payee', amount: amt });
      return refuse(`Held by Lemon: ${eur} waits for the guardian. (Demo: no real money moves.)`);
    }
    this.set({ sendMsg: { text: `Demo: ${eur} would be sent. No real money moves.`, ok: true } });
  }

  // ------------------------------------------------------------------ the investment-article story
  /** screen changes: reading the article, opening the bank right after it, going back to it mid-transfer */
  private trackLure(next: Screen): void {
    const now = Date.now(), cur = this.view.screen;
    if (cur === 'news' && next !== 'news') this.lure.leftAt = now;
    if (next === 'news') {
      this.lure.readAt = now;
      this.pattern('investment_lure', `He opens a sponsored article: "invest €${ARTICLE.stake} in a Cyprus lemon grove, get €${ARTICLE.payout} after the harvest in ${ARTICLE.days} days". Just reading: nothing wrong yet.`, INVEST_SCENARIO);
      if (cur === 'bank' && this.view.bankView === 'transfer') {
        this.lure.returns += 1;
        this.pattern('rechecks_article', `Real: he leaves the half-filled transfer to go back to the article, re-reading the promise and the IBAN.`, INVEST_SCENARIO);
      }
    }
    if (next === 'bank' && cur !== 'bank' && this.recentlyRead()) {
      this.pattern('bank_after_news', `Real: ${this.agoText()} after the lemon-grove article he opens his bank app.${this.sent.has('iban_copied') ? ' With the article\'s IBAN on the clipboard.' : ''}`, INVEST_SCENARIO);
    }
  }

  /** the article was read recently enough that what follows counts as "straight from the article" */
  private recentlyRead(): boolean {
    if (!this.sent.has('investment_lure')) return false;
    const since = this.view.screen === 'news' ? 0 : Date.now() - (this.lure.leftAt || this.lure.readAt);
    return since <= LURE_WINDOW_MS;
  }
  private agoText(): string {
    const s = Math.max(1, Math.round((Date.now() - (this.lure.leftAt || this.lure.readAt)) / 1000));
    return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
  }

  /** a new transfer opened after the article: the behaviour that gives the scam away */
  private onTransferOpened(): void {
    this.lure.lastInput = Date.now();
    if (!this.recentlyRead()) return;
    this.pattern('lure_to_payment', `Real: ${this.agoText()} after the article he starts a transfer to a new recipient. Lemon shows him a tip.`, INVEST_SCENARIO);
  }

  /** long pauses on the transfer form while the article's promise is fresh */
  private watchHesitation(): void {
    const v = this.view;
    if (v.screen !== 'bank' || v.bankView !== 'transfer' || !this.sent.has('lure_to_payment') || this.sent.has('hesitates_after_article') || v.tip || v.ibanCheck || v.blocked) return;
    const idle = Date.now() - this.lure.lastInput;
    if (idle < HESITATION_MS) return;
    this.pattern('hesitates_after_article', `Real: ${Math.round(idle / 1000)} s without touching the transfer form. He hesitates: unsure, half-convinced.`, INVEST_SCENARIO);
  }

  /** Lemon's answer on the phone, one step per level: the higher the level, the stronger the step */
  private preventFor(id: string): void {
    const promise = `€${ARTICLE.stake} → €${ARTICLE.payout} in ${ARTICLE.days} days`;
    switch (id) {
      case 'iban_copied':   // level 2: a quiet note
        return this.notify('Lemon noticed', 'You copied a bank account out of a news article. Lemon keeps an eye on what happens next.', 'info', 6000);
      case 'bank_after_news':   // level 3: a warning banner
        return this.notify('Lemon · you just read an article', `It promised ${promise} from a lemon harvest. If you're about to pay someone from that article, stop and check first.`, 'warn', 10000);
      case 'lure_to_payment': {   // level 4: a tip sheet that has to be read
        clearInterval(this.tipTimer); this.dismissNotice();
        this.set({ tip: { left: TIP_LOCK_S } });
        this.tipTimer = window.setInterval(() => {
          const t = this.view.tip;
          if (!t || t.left <= 0) return clearInterval(this.tipTimer);
          this.set({ tip: { left: t.left - 1 } });
        }, 1000);
        return;
      }
      case 'hesitates_after_article':
        this.set({ warnSend: true });
        return this.notify("Lemon · it's OK to stop", "You've paused for a while. If something about this payment feels off, it probably is. You don't have to send it.", 'stop', 10000);
      case 'rechecks_article':
        this.set({ warnSend: true });
        return this.notify('Lemon · checking the article again?', `Nobody can guarantee ${promise}. Real investments never ask you to wire money to an IBAN in an article.`, 'stop', 10000);
      case 'confirms_article':
        this.set({ warnSend: true });
        return this.notify("Lemon · please don't send", `Nobody can guarantee a 75% return in ${ARTICLE.days} days. If you send it anyway, Lemon checks the account with the banks first.`, 'stop', 12000);
    }
  }

  /** the tip's "I understand, continue": the risky branch, he goes on with the payment */
  closeTip(): void {
    if (!this.view.tip || this.view.tip.left > 0) return;
    clearInterval(this.tipTimer);
    this.lure.lastInput = Date.now();
    this.set({ tip: null });
    this.pattern('continues_after_tip', 'He reads the tip and carries on with the payment to the new payee.', INVEST_SCENARIO);
  }

  /** the tip's "stop, don't pay": the safe branch. The transfer closes and Lemon calms down. */
  stopAfterTip(): void {
    if (!this.view.tip || this.view.tip.left > 0) return;
    clearInterval(this.tipTimer);
    this.pattern('heeds_tip', 'He listens to the tip and closes the transfer: the safe answer. Half the suspicion clears, the level steps down.', INVEST_SCENARIO);
    this.calmDown('Good call', 'Transfer closed. Lemon calms down; it watches a little longer, just in case.');
  }

  /** the red "Cancel payment" next to "Send anyway": the safe branch at level 6 */
  cancelPayment(): void {
    if (!this.view.warnSend) return;
    this.pattern('cancels_payment', 'He cancels the payment Lemon warned about: the safe answer. Most of the suspicion clears, the level steps down.', INVEST_SCENARIO);
    this.calmDown('Payment cancelled', 'Nothing was sent. Lemon calms down step by step.');
  }

  /**
   * After a safe answer: back to the bank's home screen, and the story's checks can fire again,
   * so if he comes back to the same payment later, Lemon steps in again (from the level it has fallen to).
   */
  private calmDown(title: string, body: string): void {
    for (const id of ['bank_after_news', 'lure_to_payment', 'iban_from_article', 'hesitates_after_article', 'rechecks_article', 'confirms_article', 'denies_article', 'continues_after_tip', 'heeds_tip', 'cancels_payment']) this.sent.delete(id);
    this.lure.lastInput = Date.now();
    this.set({ tip: null, ibanCheck: null, warnSend: false, bankView: 'home', form: { name: '', iban: '', amount: '' }, sendMsg: null });
    this.notify(title, body, 'info', 7000);
  }

  /** the IBAN of the article lands in the transfer: Lemon asks, and the answers stay locked until it has been read */
  private ibanFromArticle(how: 'pasted' | 'typed'): void {
    if (this.sent.has('iban_from_article')) return;
    this.pattern('iban_from_article', `Real input: the recipient's IBAN was ${how} straight from the investment article. Lemon asks him where it comes from.`, INVEST_SCENARIO);
    clearInterval(this.readTimer); clearInterval(this.tipTimer);
    this.set({ ibanCheck: { left: READ_LOCK_S }, notice: null, tip: null });
    this.readTimer = window.setInterval(() => {
      const c = this.view.ibanCheck;
      if (!c || c.left <= 0) return clearInterval(this.readTimer);
      this.set({ ibanCheck: { left: c.left - 1 } });
    }, 1000);
  }

  answerIban(fromArticle: boolean): void {
    const c = this.view.ibanCheck;
    if (!c || c.left > 0) return;   // locked until it has been read
    clearInterval(this.readTimer);
    this.set({ ibanCheck: null });
    this.lure.lastInput = Date.now();
    if (!fromArticle) {   // the risky branch: Lemon saw where the IBAN came from
      this.pattern('denies_article', `He answers "no, I know this payee", but Lemon saw the IBAN come straight from the article. Saying no doesn't make it safe.`, INVEST_SCENARIO);
      this.set({ warnSend: true });
      return this.notify('Lemon · the IBAN came from the article', `You copied it from the lemon-grove article a moment ago. If someone told you to say otherwise, that's a scam sign.`, 'stop', 12000);
    }
    this.pattern('confirms_article', `He confirms: the IBAN is from the lemon-grove article promising €${ARTICLE.payout} for €${ARTICLE.stake}. Lemon advises him not to send.`, INVEST_SCENARIO);
  }

  /** "send anyway": Lemon checks the recipient with the banks' shared scam-account API, and blocks */
  private async apiCheck(amount: number, name: string, iban: string): Promise<void> {
    const warned = this.sent.has('lure_to_payment') || this.sent.has('iban_from_article');
    this.pattern('new_payee', `He sends €${amount} to "${name}": a new payee he has never paid. The bank alone would let it through.`, INVEST_SCENARIO);
    // the block comes from BEHAVIOUR: sending anyway after Lemon's warnings. No list needed.
    if (warned) this.pattern('ignores_warning', `He presses "Send anyway" after Lemon's warnings. On behaviour alone, Lemon stops the €${amount}: it never leaves.`, INVEST_SCENARIO);
    this.set({ blocked: { amount, name, reports: 0, banks: 0, kind: '', stage: 'blocked' }, notice: null, tip: null });
    // then, as a confirmation only: the banks' shared scam-account register
    let r: { listed?: boolean; reports?: number; banks?: number; kind?: string } = {};
    try { r = await (await fetch(`/mock/consortium/iban-risk?iban=${encodeURIComponent(iban.replace(/\s/g, ''))}`)).json(); } catch { /* offline: the behaviour block stands */ }
    const reports = r.reports || 0, banks = r.banks || 0, kind = r.kind || 'fraud';
    if (r.listed) this.pattern('mule', `Confirmation: the banks' shared register knows this IBAN, reported ${reports} times by ${banks} banks (${kind}). Lemon had already stopped it on behaviour.`, INVEST_SCENARIO);
    else if (!warned) this.pattern('stopped', `Lemon holds the €${amount}: everything he did points to an investment scam.`, INVEST_SCENARIO);
    this.send({ op: 'guardian_request', level: 7, reasons: ['Read a lemon-grove investment promise', 'IBAN taken from the article', 'Sent anyway after Lemon\'s warnings', ...(r.listed ? [`Confirmed: IBAN reported ${reports}× by ${banks} banks`] : [])], why: 'an investment scam: he sent anyway after Lemon\'s warnings', amount });
    const bl = this.view.blocked;
    if (bl && r.listed) this.set({ blocked: { ...bl, reports, banks, kind } });
  }

  /** the blocked screen's "call your guardian": the call screen; the guardian answers on her phone */
  callGuardian(): void {
    this.set({ calling: this.guardian?.guardian?.name || 'Eleni Michael' });
    // no guardian phone open (/guardian): a stand-in Eleni answers, hears the story and blocks it
    if (!this.guardian?.online) setTimeout(() => this.send({ op: 'guardian_answer', id: this.guardian?.req?.id || '', verdict: 'block' }), 4500);
  }
  closeBlocked(): void { this.set({ blocked: null, bankView: 'home', form: { name: '', iban: '', amount: '' } }); }

  private notify(title: string, body: string, tone: 'info' | 'warn' | 'stop' = 'warn', ms = 9000): void {
    clearTimeout(this.noticeTimer);
    this.set({ notice: { title, body, tone } });
    this.noticeTimer = window.setTimeout(() => this.set({ notice: null }), ms);
  }

  dismissNotice(): void { clearTimeout(this.noticeTimer); this.set({ notice: null }); }

  raiseLimit(): void {
    if (this.detector.phase !== 'stolen') return this.set({ limitMsg: { text: 'Limit raised to €10,000 (demo).', ok: true } });
    this.pattern('limit_raise', this.locked ? 'They try to raise the daily transfer limit. Locked by Lemon.' : 'The daily transfer limit is raised from €2,000 to €10,000, right after the grab.');
    if (this.locked && this.guardian?.req?.status !== 'approve') this.set({ limitMsg: { text: "Locked by Lemon: limits can't change right now.", ok: false } });
    else this.set({ limitMsg: { text: 'Limit raised to €10,000 (demo).', ok: true } });
  }

  /** the phone was scrolled: no re-render here, the mirror relay picks it up */
  setScroll(key: string, r: number): void { this.view = { ...this.view, scroll: { key, r: Math.round(r * 1000) / 1000 } }; }

  dismissMoneyLock(): void { this.set({ moneyLock: null }); }
  call(name: string | null): void { this.set({ calling: name }); }
  openThread(i: number): void { this.set({ thread: i }); }
  sendMessage(text: string): void {
    const t = text.trim();
    if (!t || this.view.thread < 0) return;
    const threads = this.view.threads.map((th, i) => (i === this.view.thread ? { ...th, msgs: [...th.msgs, [t.slice(0, 200), true] as [string, boolean]] } : th));
    this.set({ threads });
  }

  /** hidden fallback: triple-tap the big clock = simulate the grab (sensors not reacting) */
  fakeGrab(): void { this.detector.fakeSnatch(); }

  tap(x: number, y: number): void {
    if (this.live) this.send({ op: 'mirror_tap', x: +x.toFixed(3), y: +y.toFixed(3) }, false);
  }

  // ------------------------------------------------------------------ server
  private onEvent(ev: DashboardEvent): void {
    if (ev.type === 'snapshot') {
      if (ev.guardian) this.guardian = ev.guardian;
      if (ev.reset && this.live && Date.now() - this.myReset > 3000) this.softReset();
      return;
    }
    if (ev.type !== 'guardian') return;
    this.guardian = ev;
    const line = this.guardianLine();
    if (this.view.block) this.set({ block: { ...this.view.block, guardian: line, msg: ev.status === 'block' && this.view.lockdown ? 'Blocked by the guardian. The card is frozen.' : this.view.block.msg } });
    if (this.view.moneyLock) this.set({ moneyLock: { ...this.view.moneyLock, guardian: line, approved: ev.status === 'approve' } });
    if (ev.status === 'approve' && this.locked) this.unlock('guardian');
    const b = this.view.blocked;
    if (b && (ev.status === 'approve' || ev.status === 'block')) this.set({ blocked: { ...b, stage: ev.status === 'approve' ? 'approved' : 'refused' }, calling: null });
  }

  private relayMotion(): void {
    const d = this.detector;
    if (!this.started || !d.gotData) return;
    const peaks = d.takePeaks();
    const recentIgnore = d.phase === 'armed' && d.ignored && performance.now() - d.ignored.t < 2500;
    const phase = d.phase === 'stolen' ? (this.firstAction ? 'thief in the bank app' : 'snatched')
      : recentIgnore ? d.ignored!.why : d.phase === 'armed' && d.walking() ? 'walking: swings ignored' : d.phase;
    this.send({ op: 'motion', a: peaks.a, r: peaks.r, b: d.b ?? undefined, g: d.g ?? undefined, steps: d.phase === 'stolen' ? d.cadence() : 0, phase }, false);
  }

  private mirrorLast = '';
  private mirrorAt = 0;
  /** send the screen to the laptop when it changes (+ a heartbeat every 2 s) */
  private relayMirror(): void {
    if (!this.live) return;
    const j = JSON.stringify(this.view), t = Date.now();
    if (j === this.mirrorLast && t - this.mirrorAt < 2000) return;
    this.mirrorLast = j; this.mirrorAt = t;
    this.send({ op: 'mirror', state: this.view }, false);
  }
}
