/**
 * The prevention ladder: what Lemon does ON THE PHONE as the session's level rises.
 *   1-3  a small Lemon badge          4  a warning notification
 *   5    the caller is put on hold    6  a scripted AI voice check (browser speech, English)
 *   7    the guardian is asked to approve or block; money actions lock
 * An owner match below OWNER_LOCK (stolen phone) locks money actions and goes straight to the guardian.
 * Everything it does is reported to the server (op "prevent"), so every screen's prevention row follows.
 * Only the screen that IS the customer phone runs it (started + online).
 */
import { OWNER_LOCK, VOICE } from '@/data/levels';
import type { Pattern } from '@/data/types';
import { firstName } from '../format';
import type { GuardianInfo, PreventStatus, PreventStepId } from '../protocol';
import { LEVEL, PATTERN, type LevelUpdate, type SessionModel } from '../session';
import { canListen, listenYesNo, say, stopSpeaking } from '../voice';
import type { Overlay, OverlayButton } from './overlay';
import type { PhoneModel } from './phoneModel';

export class PreventionLadder {
  private fired = new Set<string>();
  private held = false;
  private ownerLock = false;
  private last: LevelUpdate | null = null;
  /** per-step status, for the phone's own Lemon app */
  readonly status: Partial<Record<PreventStepId, { status: PreventStatus; note: string }>> = {};
  private voiceRun = 0;
  private answerFn: ((v: boolean | null) => void) | null = null;
  private stopListen: () => void = () => {};

  constructor(private readonly phone: PhoneModel, session: SessionModel) {
    session.on('level', (d) => this.onLevel(d));
    session.on('reset', () => this.reset());
    session.on('guardian', (m) => this.onGuardian(m));
    phone.on('callEnded', () => this.onCallEnded());
  }

  private get acting(): boolean { return this.phone.started && this.phone.online && !this.phone.mirroring; }

  private report(step: PreventStepId, status: PreventStatus, note: string): void {
    this.status[step] = { status, note };
    this.phone.dash({ op: 'prevent', step, status, note });
    this.phone.changed();
  }

  private holdCall(on: boolean): void {
    this.held = on;
    if (this.phone.inCall()) this.phone.dash({ op: 'hold', on });
  }

  /** the behaviour patterns behind the current level, most serious first */
  private reasonsFor(d: Pick<LevelUpdate, 'seen'> | null, min = 1, n = 4): Pattern[] {
    return (d?.seen || []).map((id) => PATTERN[id]).filter((p) => p && p.level >= min).sort((a, b) => b.level - a.level).slice(0, n);
  }

  /** the customer's answer at a decision point: a behaviour for the session (safe answers calm it down) */
  private decide(id: string, note: string): void {
    this.phone.dash({ op: 'pattern', id, on: true, note });
  }

  private show(o: Overlay): void { this.phone.overlay = o; this.phone.changed(); }
  close(): void { this.phone.overlay = null; this.phone.changed(); }

  // ------------------------------------------------------------------ events
  private onLevel(d: LevelUpdate): void {
    this.last = d;
    const up = d.level > this.phone.level, prev = this.phone.level;
    this.phone.level = d.level; this.phone.owner = d.owner;
    this.phone.changed();
    if (d.replay || !this.acting) return;
    if (d.owner < OWNER_LOCK && !this.fired.has('owner')) return this.fireOwner(d);
    // calmed down for real (two levels below a step): that step can step in again if the level rises again.
    // Two levels, not one: a brief 5 → 4 → 5 wobble must not show the same hold screen twice.
    if (d.level < prev) {
      if (d.level < 3) this.fired.delete('warn');
      if (d.level < 4) this.fired.delete('hold');
      if (d.level < 5 && !this.ownerLock) this.fired.delete('voice');
      if (d.level < 6 && this.phone.guardian?.req?.status !== 'pending') this.fired.delete('guardian');
    }
    if (!up) return;
    if (d.level >= 4 && !this.fired.has('warn')) this.fireWarn(d);
    if (d.level === 5 && !this.fired.has('hold')) this.fireHold(d);
    if (d.level === 6 && !this.fired.has('voice')) void this.fireVoice(d);
    if (d.level === 7 && !this.fired.has('guardian')) this.fireGuardian(d, prev < 6 ? 'the money was heading to a scam account' : '');
  }

  private reset(): void {
    this.voiceRun++; this.stopListen(); stopSpeaking();
    this.fired.clear(); this.held = false; this.ownerLock = false;
    for (const k of Object.keys(this.status) as PreventStepId[]) delete this.status[k];
    Object.assign(this.phone, { level: 1, owner: 97, locked: false, overlay: null, notes: [] });
    this.phone.resetStory();
    this.phone.changed();
  }

  private onGuardian(m: GuardianInfo & { status: string; replay: boolean }): void {
    this.phone.guardian = { guardian: m.guardian, req: m.req, online: m.online, customer: m.customer };
    this.phone.changed();
    if (m.replay || !this.acting || !m.req) return this.refreshGuardianOverlay();
    if (['approve', 'block', 'call'].includes(m.status)) this.onGuardianAnswer(m);
    else this.refreshGuardianOverlay();
  }

  private onCallEnded(): void {
    this.held = false;
    const k = this.phone.overlay?.kind;
    if (k === 'hold') { this.close(); this.report('hold', 'done', 'call ended'); }
    if (k === 'voice') { this.voiceRun++; this.stopListen(); stopSpeaking(); this.close(); this.report('voice', 'done', 'call ended during the check'); }
  }

  // ------------------------------------------------------------------ level 4: warning notification
  private fireWarn(d: LevelUpdate): void {
    this.fired.add('warn');
    const top = this.reasonsFor(d, 4, 1)[0] || this.reasonsFor(d, 2, 1)[0];
    const what = top ? top.label : 'Something on this phone looks unusual';
    this.phone.notify({ target: 'lemon', kind: 'warn', icon: 'lemon', title: 'Lemon · warning', body: `${what}.`, sub: 'A real bank never rushes you or asks for secrecy. You can hang up. · Μπορείτε να κλείσετε.' });
    this.phone.alert('warn', `Level 4 warning: ${what}`, 'A real bank never rushes you or asks for secrecy.');
    this.phone.ping('warn');
    this.report('warn', 'on', `warning shown: ${what.toLowerCase()}`);
  }

  // ------------------------------------------------------------------ level 5: put the caller on hold
  private fireHold(d: LevelUpdate): void {
    this.fired.add('hold');
    const rs = this.reasonsFor(d, 5, 3);
    const asked = rs.length ? rs.map((p) => p.label.toLowerCase()).join(', ') : 'access to your codes or your phone';
    if (d.callLive) {
      if (d.realCall) this.holdCall(true);
      this.report('hold', 'wait', 'caller put on hold');
      this.show({
        kind: 'hold', level: 5, icon: 'pause', title: 'Lemon put the caller on hold', el: 'Η κλήση είναι σε αναμονή', reasons: rs,
        body: ['This call reached ', { b: 'access grab' }, `: ${asked}. Bank of Cyprus never asks for a code or for control of your phone. The caller can't hear you now.`],
        buttons: [
          { label: 'hang up · κλείστε', tone: 'red', onClick: () => { this.close(); if (this.phone.inCall()) this.phone.hangup(); this.report('hold', 'done', 'you hung up'); this.decide('hangs_up', 'He hangs up on the held caller: the safe answer, the suspicion drops.'); } },
          { label: 'resume the call', tone: 'ghost', onClick: () => { this.close(); this.holdCall(false); this.report('hold', 'done', 'call resumed by you'); this.decide('resumes_call', 'He takes the held caller back.'); } },
        ],
      });
    } else {   // no call to cut: pause sign-ins and account changes, tell the customer (doesn't block the screen)
      this.report('hold', 'on', 'no call: sign-ins + account changes paused');
      this.phone.notify({ target: 'lemon', kind: 'bad', icon: 'lemon', title: 'Lemon · access paused', body: `${asked[0].toUpperCase() + asked.slice(1)}.`, sub: 'New sign-ins, password and limit changes are paused. · Παύση πρόσβασης.' });
    }
    this.phone.ping('bad');
    this.phone.alert('bad', 'Level 5: ' + (d.callLive ? 'caller put on hold' : 'access paused'), asked);
  }

  // ------------------------------------------------------------------ level 6: scripted AI voice check
  private voice(patch: Partial<NonNullable<Overlay['voice']>>): void {
    const o = this.phone.overlay;
    if (!o?.voice) return;
    o.voice = { ...o.voice, ...patch };
    this.phone.changed();
  }

  private setAnswerButtons(on: boolean): void {
    const o = this.phone.overlay;
    if (!o) return;
    o.buttons = o.buttons.map((b) => (b.id ? { ...b, disabled: !on } : b));
    if (!on) this.voice({ mic: '' });
    this.phone.changed();
  }

  private speak(text: string, run: number): Promise<void> {
    const v = this.phone.overlay?.voice;
    this.voice({ caption: text, captionKey: (v?.captionKey || 0) + 1, speaking: true });
    return say(text, () => run === this.voiceRun).then(() => this.voice({ speaking: false }));
  }

  /** wait for a yes / no (voice or buttons); null = no answer in time, undefined = the check was aborted */
  private waitAnswer(ms: number, run: number): Promise<boolean | null | undefined> {
    return new Promise((resolve) => {
      const done = (v: boolean | null) => {
        if (this.answerFn !== done) return;
        clearTimeout(t); this.answerFn = null; this.stopListen(); this.setAnswerButtons(false);
        resolve(run === this.voiceRun ? v : undefined);
      };
      const t = setTimeout(() => done(null), ms);
      this.answerFn = done;
      this.setAnswerButtons(true);
      this.voice({ mic: canListen() ? '🎙 listening… say yes or no, or tap' : 'tap yes or no' });
      this.stopListen = listenYesNo((heard) => this.voice({ heard: `you: “${heard}”` }), (yes) => done(yes), () => this.voice({ mic: 'tap yes or no' }));
    });
  }

  private async fireVoice(d: LevelUpdate): Promise<void> {
    this.fired.add('voice');
    const run = ++this.voiceRun;
    const aborted = () => run !== this.voiceRun;
    const fill = (t: string) => t.replaceAll('{name}', firstName(this.phone.customer.name || 'Andreas')).replaceAll('{guardian}', firstName(this.phone.guardianName()));
    if (d.realCall && !this.held) this.holdCall(true);
    this.report('voice', 'wait', 'AI voice check: talking to the customer');
    this.phone.ping('bad');
    const answer = (v: boolean) => this.answerFn?.(v);
    this.show({
      kind: 'voice', level: 6, icon: 'voice', title: 'Lemon voice check', el: 'Φωνητικός έλεγχος · 30 δευτερόλεπτα', reasons: [],
      body: [d.callLive ? 'Money is about to move during this call. Lemon put the caller on hold and talks to you first.' : 'Money is about to move. Lemon talks to you first.'],
      voice: { caption: '', captionKey: 0, mic: '', heard: '', log: [], speaking: false },
      buttons: [
        { label: 'yes · ναι', tone: 'pri', id: 'vcYes', disabled: true, onClick: () => answer(true) },
        { label: 'no · όχι', tone: '', id: 'vcNo', disabled: true, onClick: () => answer(false) },
      ],
    });
    await this.speak(fill(VOICE.intro), run); if (aborted()) return;
    let q: typeof VOICE.questions[number] | undefined = VOICE.questions[0];
    let outcome: 'none' | 'scam' | 'ok' = 'none';
    while (q) {
      const cur: typeof VOICE.questions[number] = q;
      this.voice({ log: [...(this.phone.overlay?.voice?.log || []), { who: 'ai', text: cur.say }] });
      const spoken = this.speak(cur.say, run);
      let v = await this.waitAnswer(VOICE.answer_s * 1000, run);
      if (v === undefined || aborted()) return;
      if (v === null) {
        await spoken;
        await this.speak("Sorry, I didn't catch that. " + cur.say, run); if (aborted()) return;
        v = await this.waitAnswer(VOICE.answer_s * 1000, run);
        if (v === undefined || aborted()) return;
      }
      stopSpeaking();
      if (v === null) break;
      this.voice({ log: [...(this.phone.overlay?.voice?.log || []), { who: 'me', text: v ? 'yes' : 'no' }] });
      const nx = v ? cur.yes : cur.no;
      if (nx === 'scam' || nx === 'ok') { outcome = nx; break; }
      q = VOICE.questions.find((x) => x.id === nx);
    }
    const o = this.phone.overlay;
    if (o) o.buttons = [];
    if (outcome === 'ok') {
      this.report('voice', 'done', 'AI check: customer says it is fine');
      this.decide('voice_ok', 'The voice check answers fit a normal call.');
      await this.speak(fill(VOICE.ok), run); if (aborted()) return;
      if (this.held) this.holdCall(false);
      return this.close();
    }
    if (outcome === 'none') {
      this.report('voice', 'done', 'no answer: asking the guardian');
      await this.speak(fill(VOICE.none), run); if (aborted()) return;
      return this.fireGuardian(this.last || d, 'no answer to the voice check');
    }
    this.report('voice', 'done', 'AI check: scam confirmed, told to hang up');
    if (o) {
      o.scam = true;
      o.title = 'Lemon: this is a scam';
      o.el = 'Πρόκειται για απάτη. Κλείστε το τηλέφωνο.';
      o.buttons = [
        { label: 'hang up · κλείστε', tone: 'red', onClick: () => { this.close(); if (this.phone.inCall()) this.phone.hangup(); this.decide('hangs_up', 'He hangs up after the voice check: the safe answer.'); } },
        { label: `ask ${firstName(this.phone.guardianName())} to check`, tone: '', onClick: () => this.fireGuardian(this.last || d, 'the voice check found a scam pattern') },
        { label: 'continue anyway (not advised)', tone: 'ghost', onClick: () => { this.close(); if (this.held) this.holdCall(false); this.decide('continues_anyway', 'He goes on with the call although the voice check found a scam.'); } },
      ];
    }
    this.phone.ping('bad');
    this.phone.changed();
    await this.speak(fill(VOICE.scam), run);
  }

  // ------------------------------------------------------------------ level 7 (and owner mismatch): the guardian
  private fireOwner(d: LevelUpdate): void {
    this.fired.add('owner');
    this.phone.locked = true;
    this.report('owner', 'on', `owner match ${d.owner}%: not Andreas, money locked`);
    if (!this.fired.has('voice')) { this.fired.add('voice'); this.report('voice', 'skip', 'skipped: the person holding the phone is not Andreas'); }
    this.phone.notify({ kind: 'bad', icon: 'lemon', title: "Lemon · this isn't Andreas", body: 'Payments are locked on this phone.', sub: `${firstName(this.phone.guardianName())} has been asked to check.` });
    this.fireGuardian(d, `the person using the phone doesn't match Andreas (owner match ${d.owner}%)`, true);
  }

  fireGuardian(d: LevelUpdate, why = '', owner = false): void {
    this.fired.add('guardian');
    this.phone.locked = true;
    this.ownerLock = owner || this.ownerLock;
    this.voiceRun++; this.stopListen();
    const rs = this.reasonsFor(d, 4, 5);
    this.phone.dash({ op: 'guardian_request', level: Math.max(7, d.level), why: why || `level ${d.level}: ${LEVEL[d.level]?.name || ''}`, reasons: rs.map((p) => p.label), amount: d.amount ?? undefined });
    this.phone.alert('bad', `Level 7: ${firstName(this.phone.guardianName())} asked to check`, why || 'Money actions locked until your guardian answers.');
    this.phone.ping('bad');
    this.showGuardianOverlay(rs);
  }

  /** a presence update: refresh the guardian overlay if it is the one showing */
  private refreshGuardianOverlay(): void {
    const k = this.phone.overlay?.kind;
    if (!this.fired.has('guardian') || k !== 'guardian') return;
    this.showGuardianOverlay();
  }

  private showGuardianOverlay(rs?: Pattern[]): void {
    const info = this.phone.guardian, req = info?.req;
    if (req && req.status !== 'pending') return;
    const g = info?.guardian || { name: this.phone.guardianName(), relation: '', phone: '' };
    const nobody = !!info && !info.online;
    const reasons = (rs || this.reasonsFor(this.last, 4, 3)).slice(0, 3);
    const first = firstName(g.name);
    const buttons: OverlayButton[] = [
      { label: `☏ call ${first}`, tone: '', onClick: () => this.phone.notify({ kind: '', icon: 'call', title: `Calling ${g.name}…`, body: g.phone || '', sub: 'demo: no real call is made' }) },
      ...(nobody ? [
        { label: 'demo: approve as guardian', tone: 'ghost' as const, onClick: () => this.phone.dash({ op: 'guardian_answer', id: req?.id || '', verdict: 'approve' }) },
        { label: 'demo: block as guardian', tone: 'ghost' as const, onClick: () => this.phone.dash({ op: 'guardian_answer', id: req?.id || '', verdict: 'block' }) },
      ] : []),
      { label: 'minimise (stays locked)', tone: 'ghost', onClick: () => this.close() },
    ];
    this.show({
      kind: 'guardian', level: 7, icon: 'heart', reasons, buttons, wait: { name: first, nobody },
      title: this.ownerLock ? "This doesn't look like Andreas" : `Lemon asked ${first} to check`,
      el: this.ownerLock ? 'Δεν μοιάζει με τον Ανδρέα · πληρωμές κλειδωμένες' : 'Ειδοποιήθηκε ο κηδεμόνας σας',
      body: this.ownerLock
        ? ["Typing rhythm, grip and app use don't match. Lemon locked money actions, ", { b: 'even though the phone and the bank app are unlocked' }, `, and asked ${g.name} (${g.relation}) to check.`]
        : ['Money actions are locked until ', { b: g.name }, ` (${g.relation || 'guardian'}) approves or blocks. She sees what Lemon noticed, never your call.`],
    });
  }

  private onGuardianAnswer(m: GuardianInfo & { status: string }): void {
    const g = m.guardian, v = m.status as 'approve' | 'block' | 'call', nm = firstName(g.name);
    if (v === 'approve') { this.phone.locked = false; this.ownerLock = false; }
    if (v === 'block') { if (this.phone.account) this.phone.account.card_frozen = true; void this.phone.loadAccount(true); }
    const T = {
      approve: [`${nm} approved`, 'Εγκρίθηκε', `${g.name} confirmed it's really you and it's OK. Money actions are unlocked.`, 'ok'],
      block: [`${nm} blocked it`, 'Μπλοκαρίστηκε από τον κηδεμόνα', "Nothing can leave the account and the card is frozen. The bank's fraud team has been told.", 'bad'],
      call: [`${nm} is calling you`, 'Σας καλεί', `${g.name} wants to talk first. Money actions stay locked until she approves.`, 'warn'],
    }[v] as [string, string, string, 'ok' | 'bad' | 'warn'];
    this.show({
      kind: 'gdone', level: 7, icon: v === 'approve' ? 'check' : v === 'block' ? 'block' : 'phone', title: T[0], el: T[1], body: [T[2]], reasons: [], result: v,
      buttons: [
        ...(this.phone.inCall() && v !== 'approve' ? [{ label: 'hang up · κλείστε', tone: 'red' as const, onClick: () => { this.close(); this.phone.hangup(); } }] : []),
        { label: 'ok', tone: 'pri', onClick: () => this.close() },
      ],
    });
    this.phone.notify({ kind: T[3], icon: 'lemon', title: 'Lemon · guardian', body: T[0], sub: T[1] });
    this.phone.alert(T[3], `Guardian: ${T[0]}`, T[1]);
    this.phone.ping(T[3]);
    if (v === 'approve') setTimeout(() => { if (this.phone.overlay?.kind === 'gdone') this.close(); }, 6000);
  }
}
