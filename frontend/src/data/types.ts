/** Where a behaviour pattern is observed. */
export type SourceId = 'call' | 'msg' | 'app' | 'device' | 'typing' | 'login' | 'account' | 'payment';
export interface Source { icon: string; name: string }

/** One of the 7 threat levels (1 Calm … 7 Loss). */
export interface Level {
  n: number;
  id: string;
  name: string;
  /** Greek name */
  el: string;
  color: string;
  line: string;
}

/** A behaviour pattern: an anomaly that puts the session on a level. */
export interface Pattern {
  id: string;
  level: number;
  src: SourceId;
  label: string;
  hint: string;
  /** live signal codes that switch it on; patterns without signals are triggered by hand or by scenarios */
  signals?: string[];
  /** switches the pattern off while one of these signals is present */
  unless?: string[];
  /** how much it lowers the owner match (0-100) */
  own?: number;
  /** research signal id (BEH-, DEV-, CALL-, TXN-, CTX-) */
  ref?: string;
  /** log-odds weight of the pattern */
  w: number;
  /** where the weight comes from: the bank's risk model, the research strength, or the level default */
  wFrom: 'model' | 'research' | 'level';
  /** a fact that time doesn't wash out (a snatch, a blocked payment): only a safe decision or a reset clears it */
  sticky?: boolean;
  /** the customer's answer at one of Lemon's decision points (see DECISION_TREE) */
  choice?: 'safe' | 'risky';
  /** a safe choice: the share (0-1) of the suspicion seen before it that it clears at once */
  relief?: number;
}

/** A "do this now" step. `do` names a phone action the button performs. */
export interface ActionStep {
  t: string;
  s: string;
  do?: PhoneAction;
  btn?: string;
  /** only shown while this signal is present */
  when?: string;
}
export type PhoneAction = 'ask' | 'hangup' | 'callback' | 'freeze' | 'uninstall' | 'stopshare' | 'deletesms';

/** A rung of the prevention ladder (what Lemon does on the phone). */
export interface PreventStep {
  id: PreventId;
  from: number;
  to: number;
  icon: string;
  name: string;
  s: string;
}
export type PreventId = 'badge' | 'warn' | 'hold' | 'voice' | 'guardian';

export interface VoiceQuestion { id: string; say: string; yes: string; no: string }
export interface VoiceScript {
  intro: string;
  questions: VoiceQuestion[];
  scam: string;
  ok: string;
  none: string;
  answer_s: number;
}

export interface ScenarioStep { id: string; note: string }
export interface Scenario { id: string; name: string; blurb: string; steps: ScenarioStep[] }
