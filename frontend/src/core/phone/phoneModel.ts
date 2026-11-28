/**
 * PhoneModel: the simulated customer phone on the live demo. It is a real customer client: the same
 * WebSocket (/ws/call/customer), audio path and payment API as /call/customer, inside a small phone
 * (home screen, Phone, Messages, the Bank of Cyprus demo app, Lemon).
 *
 * Plain data + methods; React draws it. Nothing goes to browser storage. Recents and alerts live in
 * memory only and never hold transcript text (the phone never receives any).
 */
import { CallAudio } from '../audio/callAudio';
import { consentBeep, ringer } from '../audio/tones';
import { Emitter } from '../emitter';
import { eur, firstName, hhmm, mmss } from '../format';
import type {
  Account, Banner, Bilingual, CallState, CustomerCommand, DashboardCommand, CustomerEvent, Device, GuardianInfo, Payee, PayeesResponse, PaymentCheck, Tier,
} from '../protocol';
import { LiveSocket } from '../socket';
import type { Overlay } from './overlay';

export type AppId = 'home' | 'phone' | 'call' | 'bank' | 'lemon' | 'messages' | 'news';
export type BankView = 'home' | 'pay' | 'card';
export type Tone = '' | 'ok' | 'warn' | 'bad';

export interface Note { id: number; kind: Tone; icon: 'lemon' | 'bank' | 'call' | 'msg'; title: string; body: string; sub?: string; target?: AppId; leaving?: boolean }
export interface Alert { t: string; kind: Exclude<Tone, ''>; title: string; sub: string }
export interface Recent { num: string; contact?: string | null; t: string; missed: boolean; declined: boolean; dur: number; verdict: string | null; tier: Tier }
export interface ThreadMsg { in: boolean; text: string; t: string; link?: string }
export interface Thread { id: string; from: string; av: string; unread: boolean; scam?: boolean; msgs: ThreadMsg[] }
export type SheetKind = 'remote' | 'share' | 'link' | 'guardian';
export interface Interstitial { title: Bilingual; nudge: Bilingual; reasons: Bilingual[]; tier: Tier }

/** what the bank app's payment area shows */
export type PayScreen =
  | { kind: 'list' }
  | { kind: 'form'; prefill: Partial<Record<'name' | 'iban' | 'amount' | 'details', string>>; error: string; focus: 'name' | 'amount' }
  | { kind: 'check'; check: PaymentCheck; answers: Record<string, boolean>; coolLeft: number; error: string; callbackRequested: boolean; frozen: string }
  | { kind: 'sca'; amount: number; name: string; url: string; released: boolean }
  | { kind: 'completed'; amount: number; name: string; ref: string }
  | { kind: 'cancelled' }
  | { kind: 'error'; text: string };

/** what each risk tier means to the customer, English + Greek */
export const TIER_LABEL: Record<Tier, Bilingual> = {
  T0: { en: 'all clear', el: 'όλα καλά' }, T1: { en: 'be careful', el: 'προσοχή' }, T2: { en: 'warning', el: 'προειδοποίηση' },
  T3: { en: 'payments on hold', el: 'πληρωμές σε αναμονή' }, T4: { en: 'blocked', el: 'μπλοκαρίστηκε' },
};

const BASE_THREADS: Thread[] = [
  { id: 'eleni', from: 'Eleni (κόρη)', av: 'E', unread: false, msgs: [{ in: true, text: 'Μπαμπά, θα περάσω την Κυριακή για καφέ ☕', t: 'yesterday' }, { in: false, text: 'Τέλεια! Σε περιμένω 🙂', t: 'yesterday' }] },
  { id: 'cyta', from: 'CYTA', av: 'C', unread: false, msgs: [{ in: true, text: 'Your November bill is €44.80, due 15/12. Pay it in your banking app.', t: 'Thu' }] },
];
const SCAM_THREAD: Thread = {
  id: 'scam', from: 'BOC-Info', av: '!', scam: true, unread: true,
  msgs: [{ in: true, t: '', link: 'boc-secure-verify.example/a7', text: 'Τράπεζα Κύπρου: εντοπίσαμε ύποπτη συναλλαγή. Επιβεβαιώστε τα στοιχεία σας εδώ: ' }],
};

interface PhoneEvents extends Record<string, unknown> {
  change: void;
  /** the phone asks the dashboard socket to send something (device toggles, guardian, prevention reports) */
  dash: DashboardCommand;
  /** a short flash of the phone frame (ok / warn / bad) */
  ping: Exclude<Tone, ''>;
  /** the call ended: the prevention ladder closes its call-bound overlays */
  callEnded: void;
}

export class PhoneModel extends Emitter<PhoneEvents> {
  readonly sid = Math.random().toString(36).slice(2, 12);   // lets this page reconnect to its own phone slot
  private socket: LiveSocket<CustomerEvent, CustomerCommand>;
  private take = false;
  started = false;
  online = false;
  /** a real phone (/snatch) is mirrored in the frame: this simulated phone stays quiet meanwhile */
  mirroring = false;
  /** another screen holds the customer phone */
  busy: string | null = null;

  app: AppId = 'home';
  call: CallState = { state: 'idle' };
  banner: Banner | null = null;
  callT0 = 0;
  private callRec: Recent | null = null;
  private declined = false;
  muted = false;
  micLevel = 0;
  audioStatus = '';
  /** answered without audio yet (autoplay rules): show "tap for call audio" */
  needsAudioTap = false;
  consent: Bilingual | null = null;
  nudge: Bilingual | null = null;
  interstitial: Interstitial | null = null;
  riskTier: Tier = 'T0';
  device: Device = {};

  notes: Note[] = [];
  private noteId = 0;
  sheet: SheetKind | null = null;
  alerts: Alert[] = [];
  unseenAlerts = 0;
  missed = 0;
  recents: Recent[] = [];
  threads: Thread[] = BASE_THREADS.map((t) => ({ ...t, msgs: [...t.msgs] }));
  private scam: Thread = { ...SCAM_THREAD, msgs: SCAM_THREAD.msgs.map((m) => ({ ...m })) };
  threadOpen: string | null = null;
  registryAnswer: { pending: true } | { pending: false; yes: boolean; text: Bilingual; agent?: string } | null = null;
  callbackRequested = false;

  // ---- the investment-article story (News app)
  private newsLeftAt = 0;
  private lureSent = new Set<string>();
  private lurePattern(id: string, note: string): void {
    if (this.lureSent.has(id)) return;
    this.lureSent.add(id);
    this.dash({ op: 'pattern', id, on: true, note, scenario: 'Investment article · demo phone', step: this.lureSent.size, of: 5 });
  }
  /** the article was read in the last 10 minutes (or is open now) */
  private readRecently(): boolean {
    return this.lureSent.has('investment_lure') && (this.app === 'news' || Date.now() - this.newsLeftAt <= 10 * 60_000);
  }
  /** the article's "Copy IBAN" button */
  copyIban(): void { this.lurePattern('iban_copied', "He copies the IBAN out of the lemon-grove article. People don't copy bank accounts from the news."); }
  /** a reset clears the story */
  resetStory(): void { this.lureSent.clear(); this.newsLeftAt = 0; }

  // ---- bank app
  bankView: BankView = 'home';
  pay: PayScreen = { kind: 'list' };
  account: Account | null = null;
  private accountAt = 0;
  payees: Payee[] = [];
  demo: PayeesResponse['demo'] | null = null;
  customer: PayeesResponse['customer'] = { name: 'Andreas Michael' };
  private coolTimer = 0;

  // ---- Lemon (the prevention ladder writes these; see guard.ts)
  level = 1;
  owner = 97;
  locked = false;
  overlay: Overlay | null = null;
  guardian: GuardianInfo | null = null;

  readonly audio = new CallAudio({
    onFrame: (f) => { if (this.inCall()) this.socket.sendBinary(f); },
    onLevel: (l) => { this.micLevel = l; this.changed(); },
    onStatus: (t) => { this.audioStatus = t; this.changed(); },
  });

  constructor() {
    super();
    this.socket = new LiveSocket(
      () => `/ws/call/customer?sid=${this.sid}` + (this.take ? '' : '&claim=0'),
      {
        onOpen: () => { this.online = true; this.take = false; this.busy = null; this.changed(); },
        onClose: (e) => {
          this.online = false;
          if (e.code === 4001 || e.code === 4000) {   // another screen is (or just became) the customer phone
            this.busy = e.code === 4001 ? 'The demo phone is open on another screen.' : 'Another screen took over the demo phone.';
            ringer(false); this.audio.stop(); this.changed();
            return false;
          }
          this.changed();
        },
        onBinary: (d) => this.audio.play(d),
        onMessage: (m) => this.onMessage(m),
      },
    );
  }

  // ------------------------------------------------------------------ lifecycle
  /** the live page calls this (not on a phone's landing screen, so a visitor's phone never takes the slot) */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.socket.connect();
    void this.loadPayees();
    void this.loadAccount(true);
  }

  takeSlot(): void {
    this.take = true;
    this.socket.close();
    this.socket.connect();
  }

  send(cmd: CustomerCommand): void { this.socket.send(cmd); }
  dash(cmd: DashboardCommand): void { this.emit('dash', cmd); }
  changed(): void { this.emit('change', undefined); }
  inCall(): boolean { return this.call.state === 'connected'; }

  // ------------------------------------------------------------------ navigation
  open(a: AppId): void {
    if (a === 'call' && !this.inCall()) a = 'home';
    if (this.app === 'news' && a !== 'news') this.newsLeftAt = Date.now();
    if (a === 'news') this.lurePattern('investment_lure', 'He opens a sponsored article: "invest €200 in a Cyprus lemon grove, get €350 after the harvest in 10 days". Just reading: nothing wrong yet.');
    if (a === 'bank' && this.app !== 'bank' && this.readRecently()) this.lurePattern('bank_after_news', 'Right after the lemon-grove article he opens his bank app.');
    this.app = a;
    if (a === 'bank') { this.touchedApp(); void this.loadAccount(); }
    if (a === 'messages') this.threadOpen = null;
    if (a === 'lemon') this.unseenAlerts = 0;
    if (a === 'phone') this.missed = 0;
    this.changed();
  }

  goHome(): void { this.sheet = null; this.open('home'); }

  // ------------------------------------------------------------------ notifications + alerts
  notify(n: Omit<Note, 'id'>): void {
    const note: Note = { ...n, id: ++this.noteId };
    this.notes = [note, ...this.notes].slice(0, 3);
    this.changed();
    setTimeout(() => this.dismissNote(note.id), 6500);
  }

  dismissNote(id: number, openTarget = false): void {
    const n = this.notes.find((x) => x.id === id);
    if (!n) return;
    this.notes = this.notes.filter((x) => x.id !== id);
    if (openTarget && n.target) this.open(n.target); else this.changed();
  }

  alert(kind: Alert['kind'], title: string, sub: string): void {
    this.alerts = [{ t: hhmm(), kind, title, sub }, ...this.alerts].slice(0, 40);
    if (this.app !== 'lemon') this.unseenAlerts++;
    this.changed();
  }

  ping(kind: Exclude<Tone, ''>): void { this.emit('ping', kind); }

  // ------------------------------------------------------------------ server messages
  private onMessage(m: CustomerEvent): void {
    switch (m.type) {
      case 'state': return this.onState(m.state);
      case 'banner': return this.setBanner(m.banner);
      case 'consent': return this.onConsent(m.text);
      case 'nudge': return this.onNudge(m);
      case 'interstitial': return this.onInterstitial(m);
      case 'payment': return this.onPaymentUpdate(m);
      case 'registry': return this.onRegistry(m);
    }
  }

  private onState(s: CallState): void {
    const prev = this.call.state;
    this.call = s;
    const ringing = s.state === 'ringing';
    if (ringing && prev !== 'ringing') ringer(true);
    if (!ringing) ringer(false);
    if (s.state === 'connected' && prev !== 'connected') this.callStarted();
    if (prev === 'connected' && s.state !== 'connected') this.callEnded();
    if (prev === 'ringing' && s.state !== 'connected') {
      this.recents.unshift({ num: s.caller_id || '', contact: s.contact, t: hhmm(), missed: !this.declined, declined: this.declined, dur: 0, verdict: null, tier: 'T0' });
      if (!this.declined) {
        if (this.app !== 'phone') this.missed++;
        this.notify({ target: 'phone', kind: '', icon: 'call', title: 'Missed call · αναπάντητη', body: `${s.caller_id} ${s.contact || ''}` });
      }
    }
    if (ringing) this.declined = false;
    if (this.inCall() && s.banner && !this.banner) this.setBanner(s.banner);
    this.changed();
  }

  async answer(): Promise<void> {
    ringer(false);
    try { await this.audio.start(); } catch (e) { this.audioStatus = 'audio failed: ' + (e as Error).message; }
    this.send({ op: 'answer' });
  }

  decline(): void { this.declined = true; ringer(false); this.send({ op: 'hangup' }); }
  hangup(): void { this.send({ op: 'hangup' }); }

  async resumeAudio(): Promise<void> {
    this.needsAudioTap = false; this.audioStatus = '';
    try { await this.audio.start(); } catch (e) { this.audioStatus = 'audio failed: ' + (e as Error).message; }
    this.changed();
  }

  toggleMute(): void { this.muted = !this.muted; this.audio.setMuted(this.muted); this.changed(); }

  private callStarted(): void {
    this.callT0 = Date.now(); this.banner = null;
    this.callRec = { num: this.call.caller_id || '', contact: this.call.contact, t: hhmm(), dur: 0, verdict: null, tier: 'T0', missed: false, declined: false };
    this.nudge = null; this.consent = null;
    this.needsAudioTap = !this.audio.running;
    this.open('call');
  }

  private callEnded(): void {
    this.audio.stop();
    this.interstitial = null; this.nudge = null; this.needsAudioTap = false;
    if (this.callRec) { this.callRec.dur = Date.now() - this.callT0; this.recents.unshift(this.callRec); }
    this.notify({ target: 'phone', kind: '', icon: 'call', title: 'Call ended · τέλος κλήσης', body: `${this.call.caller_id} · ${mmss(Date.now() - this.callT0)}`, sub: 'Lemon wiped the call audio and transcript from memory.' });
    this.callRec = null; this.banner = null;
    this.emit('callEnded', undefined);
    if (this.app === 'call') this.open('home'); else this.changed();
  }

  private setBanner(b: Banner): void {
    if (!b || !this.inCall()) return;
    const fresh = !this.banner || this.banner.kind !== b.kind;
    this.banner = b;
    if (this.callRec) this.callRec.verdict = b.kind;
    this.changed();
    if (!fresh) return;
    const ok = b.kind === 'verified';
    this.ping(ok ? 'ok' : 'bad');
    this.alert(ok ? 'ok' : 'bad', b.en, b.el);
    if (this.app !== 'call') this.notify({ target: 'call', kind: ok ? 'ok' : 'bad', icon: 'lemon', title: 'Lemon', body: b.el, sub: b.en });
  }

  private onConsent(text: Bilingual): void {
    consentBeep();
    this.consent = text;
    this.notify({ target: 'lemon', kind: '', icon: 'lemon', title: 'Lemon', body: text.el, sub: text.en });
    this.send({ op: 'consent_ack' });
  }

  private onNudge(m: Bilingual): void {
    this.nudge = { el: m.el, en: m.en };
    this.ping('warn');
    this.alert('warn', m.en, m.el);
    if (this.app !== 'call') this.notify({ target: 'call', kind: 'warn', icon: 'lemon', title: 'Lemon · careful', body: m.el, sub: m.en });
  }

  private onInterstitial(m: Interstitial): void {
    this.interstitial = { title: m.title, nudge: m.nudge, reasons: m.reasons, tier: m.tier };
    this.nudge = m.nudge;
    if (this.callRec) this.callRec.tier = m.tier;
    this.ping('bad');
    this.alert('bad', `${m.title.en} (${m.tier})`, m.nudge.en);
  }

  closeInterstitial(hangUp: boolean): void {
    this.interstitial = null;
    if (hangUp) this.hangup();
    this.changed();
  }

  // ------------------------------------------------------------------ dashboard signals shown on the phone
  setDevice(d: Device): void {
    const prev = this.device;
    this.device = { ...d };
    if (d.boc_sms_link && !prev.boc_sms_link) {
      this.scam.unread = true; this.scam.msgs[0].t = hhmm();
      this.notify({ target: 'messages', kind: '', icon: 'msg', title: 'BOC-Info', body: this.scam.msgs[0].text + this.scam.msgs[0].link });
    }
    if (d.remote_app && !prev.remote_app) this.notify({ kind: 'bad', icon: 'lemon', title: 'RemoteDesk installed', body: 'A remote-access app is on this phone (simulated).', sub: 'Someone could see and control your screen.' });
    if (this.threadOpen && !this.allThreads().some((t) => t.id === this.threadOpen)) this.threadOpen = null;
    this.changed();
  }

  setRisk(tier: Tier): void {
    this.riskTier = tier;
    if (this.callRec && Number(tier[1]) > Number(this.callRec.tier[1])) this.callRec.tier = tier;
    this.changed();
  }

  /** the tier tint of the phone frame: the risk tier during a call or a payment, else none */
  frameTier(): Tier {
    if (this.pay.kind === 'check') return this.pay.check.tier;
    return this.inCall() ? this.riskTier : 'T0';
  }

  setDeviceSignal(key: 'remote_app' | 'screen_share' | 'boc_sms_link', on: boolean): void { this.dash({ op: 'device', key, on }); }

  // ------------------------------------------------------------------ Messages
  allThreads(): Thread[] { return (this.device.boc_sms_link ? [this.scam] : []).concat(this.threads); }
  unreadThreads(): number { return this.allThreads().filter((t) => t.unread).length; }

  openThread(id: string | null): void {
    this.threadOpen = id;
    const t = this.allThreads().find((x) => x.id === id);
    if (t) t.unread = false;
    this.changed();
  }

  deleteScam(): void {
    this.dash({ op: 'device', key: 'boc_sms_link', on: false });
    this.device = { ...this.device, boc_sms_link: false };
    this.sheet = null;
    this.threadOpen = null;
    this.notify({ target: 'lemon', kind: 'ok', icon: 'lemon', title: 'Lemon', body: 'Message deleted and reported.', sub: 'Διαγράφηκε και αναφέρθηκε.' });
  }

  openSheet(s: SheetKind | null): void { this.sheet = s; this.changed(); }

  // ------------------------------------------------------------------ Lemon app
  askRegistry(): void {
    this.registryAnswer = { pending: true };
    this.send({ op: 'registry_check' });
    this.changed();
  }

  private onRegistry(m: Extract<CustomerEvent, { type: 'registry' }>): void {
    this.registryAnswer = { pending: false, yes: m.registry.boc_calling, text: m.text, agent: m.registry.agent };
    this.ping(m.registry.boc_calling ? 'ok' : 'bad');
    this.changed();
  }

  requestCallback(): void {
    this.send({ op: 'callback' });
    this.callbackRequested = true;
    this.alert('ok', 'In-app call-back requested', 'A bank agent calls you back inside the app (demo: agent queue mock).');
  }

  guardianName(): string { return this.guardian?.guardian?.name || this.customer.trusted?.name || 'your guardian'; }

  saveGuardian(name: string, relation: string, phone: string): void {
    this.dash({ op: 'guardian_set', name, relation, phone });
    this.sheet = null;
    this.changed();
  }

  // ------------------------------------------------------------------ bank app
  setBankView(v: BankView): void {
    this.bankView = v;
    if (v === 'pay') this.payHome();   // a tap on "pay" always starts a new payment
    this.changed();
  }

  touchedApp(): void { if (this.inCall()) this.send({ op: 'opened_app' }); }

  async loadAccount(force = false): Promise<void> {
    if (!force && this.account && Date.now() - this.accountAt < 30000) return;
    try {
      const r = await fetch('/api/account');
      if (!r.ok) return;
      this.account = await r.json() as Account;
      this.accountAt = Date.now();
    } catch { return; }
    this.changed();
  }

  async loadPayees(): Promise<void> {
    const r = await fetch('/api/payees');
    if (!r.ok) return;
    const d = await r.json() as PayeesResponse;
    this.payees = d.payees; this.demo = d.demo; this.customer = d.customer;
    this.changed();
  }

  async freezeCard(on: boolean): Promise<{ cardId: string; status: string }> {
    const r = await (await fetch(on ? '/api/card/freeze' : '/api/card/unfreeze', { method: 'POST' })).json() as { cardId: string; status: string };
    if (this.account) this.account.card_frozen = r.status === 'FROZEN'; else await this.loadAccount(true);
    this.alert(on ? 'ok' : 'warn', on ? `Card ${r.cardId} frozen` : `Card ${r.cardId} active again`, on ? 'Η κάρτα πάγωσε. No card payments until you unfreeze it.' : 'Η κάρτα ενεργοποιήθηκε.');
    this.notify({ target: 'bank', kind: on ? 'ok' : '', icon: 'bank', title: on ? 'Card frozen · η κάρτα πάγωσε' : 'Card active · ενεργή', body: `card ${r.cardId} (mock)` });
    return r;
  }

  payHome(): void {
    clearInterval(this.coolTimer);
    this.pay = { kind: 'list' };
    this.changed();
  }

  openForm(p: Payee | null): void {
    this.touchedApp();
    if (!p && this.readRecently()) this.lurePattern('lure_to_payment', 'Soon after reading the lemon-grove article he starts a payment to a new payee. The amount is small; the behaviour is not.');
    this.pay = { kind: 'form', error: '', focus: p ? 'amount' : 'name', prefill: p ? { name: p.name, iban: p.iban, amount: '', details: p.label.split(' /')[0] } : {} };
    this.changed();
  }

  async submitPayment(body: { name: string; iban: string; amount: string; details: string }): Promise<void> {
    if (this.pay.kind !== 'form') return;
    const setErr = (error: string) => { if (this.pay.kind === 'form') { this.pay = { ...this.pay, prefill: body, error }; this.changed(); } };
    if (this.locked) { setErr(`🔒 Locked by Lemon until ${firstName(this.guardianName())} answers · κλειδωμένο`); this.ping('bad'); return; }
    setErr('checking… · έλεγχος…');
    let d: PaymentCheck;
    try {
      d = await (await fetch('/api/pay/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json() as PaymentCheck;
    } catch (err) { setErr('network error: ' + (err as Error).message); return; }
    if (d.error) { setErr(`${d.el || ''} · ${d.en || d.error}`); return; }
    this.showCheck(d);
  }

  private showCheck(d: PaymentCheck): void {
    clearInterval(this.coolTimer);
    this.pay = { kind: 'check', check: d, answers: {}, coolLeft: d.cooling_off_s || 0, error: '', callbackRequested: false, frozen: '' };
    if (d.action === 'questions') {
      this.coolTimer = window.setInterval(() => {
        if (this.pay.kind !== 'check') return clearInterval(this.coolTimer);
        this.pay = { ...this.pay, coolLeft: Math.max(0, this.pay.coolLeft - 1) };
        if (this.pay.coolLeft <= 0) clearInterval(this.coolTimer);
        this.changed();
      }, 1000);
    }
    if (d.action === 'hold') this.alert('bad', `Payment of ${eur(d.payment.amount)} on hold (T3)`, d.msg?.en || '');
    if (d.action === 'block') this.alert('bad', `Payment of ${eur(d.payment.amount)} blocked (T4)`, d.msg?.en || '');
    this.changed();
  }

  answerQuestion(id: string, yes: boolean): void {
    if (this.pay.kind !== 'check') return;
    this.pay = { ...this.pay, answers: { ...this.pay.answers, [id]: yes } };
    this.changed();
  }

  requestPaymentCallback(): void {
    if (this.pay.kind !== 'check') return;
    this.send({ op: 'callback' });
    this.pay = { ...this.pay, callbackRequested: true };
    this.changed();
  }

  async freezeFromResult(): Promise<void> {
    const r = await this.freezeCard(true);
    if (this.pay.kind === 'check') { this.pay = { ...this.pay, frozen: r.cardId }; this.changed(); }
  }

  async cancelPayment(): Promise<void> {
    if (this.pay.kind !== 'check') return;
    await fetch(`/api/pay/${this.pay.check.payment.id}/cancel`, { method: 'POST' });
  }

  /** continue to the bank's approval (SCA). Must run inside the tap, so the pop-up isn't blocked. */
  async confirmPayment(): Promise<void> {
    if (this.pay.kind !== 'check') return;
    const d = this.pay.check, answers = d.action === 'questions' ? this.pay.answers : null;
    const w = window.open('about:blank', 'fylax-sca', 'popup=yes,width=430,height=820');
    const x = await (await fetch(`/api/pay/${d.payment.id}/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers }) })).json() as PaymentCheck;
    if (x.action === 'sca' && x.url) {
      if (w) w.location.href = x.url;
      this.pay = { kind: 'sca', amount: x.payment.amount, name: x.payment.name, url: x.url, released: false };
      return this.changed();
    }
    w?.close();
    if (x.tier) return this.showCheck(x);
    if (this.pay.kind === 'check') { this.pay = { ...this.pay, error: `${x.error}${x.left ? ` (${x.left}s)` : ''}` }; this.changed(); }
  }

  private onPaymentUpdate(m: Extract<CustomerEvent, { type: 'payment' }>): void {
    if (!['released', 'completed', 'cancelled'].includes(m.update)) return;
    if (this.app !== 'bank') this.open('bank');
    this.bankView = 'pay';
    const p = m.payment;
    if (m.update === 'released') {
      this.pay = { kind: 'sca', amount: p.amount, name: p.name, url: m.url || '', released: true };
      this.notify({ target: 'bank', kind: 'ok', icon: 'bank', title: 'Bank of Cyprus', body: 'Hold released after the call-back.', sub: 'Approve the payment with the bank.' });
    } else if (m.update === 'completed') {
      this.pay = { kind: 'completed', amount: p.amount, name: p.name, ref: p.ref || '' };
      this.notify({ target: 'bank', kind: 'ok', icon: 'bank', title: 'Bank of Cyprus', body: `Paid ${eur(p.amount)} → ${p.name}`, sub: `ref ${p.ref}` });
      void this.loadAccount(true);
    } else {
      this.pay = { kind: 'cancelled' };
      this.alert('ok', `Payment of ${eur(p.amount)} cancelled`, 'The money never left your account.');
    }
    this.changed();
  }
}
