/**
 * Lemon's decision logic, as data: how suspicion fades with time, and the decision tree of what Lemon
 * does at each level and what the customer can answer. The session model (core/session.ts) runs on
 * these numbers and the Logic view (features/live/logic) draws them, so the map is the real logic.
 */

/** How suspicion fades when nothing new happens. */
export const DECAY = {
  /** quiet seconds after the last suspicious behaviour before anything starts to fade */
  graceS: 12,
  /** seconds for a behaviour's weight to halve, per level: the more serious, the longer it is remembered */
  halfLifeS: { 1: 15, 2: 20, 3: 25, 4: 30, 5: 35, 6: 45, 7: 60 } as Record<number, number>,
  /** a behaviour faded below this share of its weight is forgotten */
  goneAt: 0.1,
  /** the level falls one step at a time, at most once every this many seconds (it rises at once) */
  stepDownS: 5,
};

/**
 * Signals that describe a state that is still there (a call in progress, remote access running):
 * while they are on, their behaviours don't fade. Everything else is an event and fades once quiet.
 */
export const STATE_SIGNALS = new Set(['call_live', 'call_verified', 'remote_access', 'remote_app', 'screen_share', 'boc_sms_link']);

/** Rules that put a floor under the level, whatever the evidence says. */
export const FLOORS = [
  { id: 'bank_hold', level: 6, label: 'bank held a payment (T3)', short: 'bank hold' },
  { id: 'bank_block', level: 7, label: 'bank blocked a payment (T4)', short: 'bank block' },
  { id: 'not_owner', level: 5, label: 'owner match below 40%', short: 'not the owner' },
  { id: 'guardian_block', level: 7, label: 'guardian blocked', short: 'guardian block' },
] as const;
export type FloorId = (typeof FLOORS)[number]['id'];

/** One answer the customer can give at a decision point. `pattern` is the behaviour it records. */
export interface Branch {
  pattern?: string;
  kind: 'safe' | 'risky' | 'wait';
  label: string;
}
/** What Lemon does at a level, and the answers that decide what happens next. */
export interface DecisionNode {
  level: number;
  act: string;
  /** the phone UI that shows it */
  where: string;
  branches: Branch[];
}

/** The decision tree: Lemon's step per level and the customer's possible answers (labels kept short: they're drawn on the map). */
export const DECISION_TREE: DecisionNode[] = [
  { level: 1, act: 'Watch quietly', where: 'Lemon badge', branches: [{ kind: 'safe', label: 'normal use' }, { kind: 'risky', label: 'anomaly ↑' }] },
  { level: 2, act: 'Quiet note', where: '"Lemon noticed"', branches: [{ kind: 'risky', label: 'more ↑' }] },
  { level: 3, act: 'Warning banner', where: 'orange banner', branches: [{ kind: 'risky', label: 'more ↑' }] },
  { level: 4, act: 'Tip · warning', where: 'tip sheet · warning', branches: [
    { pattern: 'heeds_tip', kind: 'safe', label: 'stop −50%' },
    { pattern: 'continues_after_tip', kind: 'risky', label: 'carry on' },
  ] },
  { level: 5, act: 'Hold caller · ask', where: 'hold screen · IBAN question', branches: [
    { pattern: 'hangs_up', kind: 'safe', label: 'hang up −60%' },
    { pattern: 'owner_back', kind: 'safe', label: 'passcode −90%' },
    { pattern: 'resumes_call', kind: 'risky', label: 'resume call' },
    { pattern: 'confirms_article', kind: 'risky', label: 'admits it → 6' },
    { pattern: 'denies_article', kind: 'risky', label: 'denies it → 6' },
  ] },
  { level: 6, act: 'Stop · voice check', where: 'red banner · voice check', branches: [
    { pattern: 'cancels_payment', kind: 'safe', label: 'cancel −65%' },
    { pattern: 'voice_ok', kind: 'safe', label: 'voice OK −50%' },
    { pattern: 'ignores_warning', kind: 'risky', label: 'send anyway → 7' },
    { pattern: 'continues_anyway', kind: 'risky', label: 'stays on → 7' },
  ] },
  { level: 7, act: 'Block · guardian', where: 'blocked screen · guardian', branches: [
    { pattern: 'guardian_ok', kind: 'safe', label: 'guardian OK' },
    { kind: 'risky', label: 'guardian blocks' },
  ] },
];

/** the decision node for a level */
export const nodeFor = (level: number): DecisionNode => DECISION_TREE[Math.min(7, Math.max(1, level)) - 1];
