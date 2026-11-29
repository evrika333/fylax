import { describe, expect, it } from 'vitest';
import { LEVEL_THRESHOLD, PATTERNS } from '@/data/levels';
import { DECAY, DECISION_TREE } from '@/data/logic';
import { branchState, topWeights } from './logic';
import { PATTERN, SessionModel } from './session';

/** a session on a hand-driven clock */
function clocked() {
  const c = { t: 1_000_000 };
  const s = new SessionModel(() => {}, () => c.t);
  const on = (id: string) => s.handle({ type: 'pattern', id, on: true });
  const wait = (sec: number) => { for (let i = 0; i < sec; i++) { c.t += 1000; s.tick(); } };
  return { s, on, wait, c };
}

describe('suspicion fades with time', () => {
  it('holds during the quiet grace, then halves per half-life', () => {
    const { s, on, wait } = clocked();
    on('lure_to_payment');                    // level 4, w 1.0
    expect(s.level).toBe(4);
    wait(DECAY.graceS);
    expect(s.weightNow('lure_to_payment')).toBeCloseTo(1.0);
    wait(DECAY.halfLifeS[4]);
    expect(s.weightNow('lure_to_payment')).toBeCloseTo(0.5, 1);
  });

  it('steps the level down one level at a time, never faster than DECAY.stepDownS', () => {
    const { s, on, wait } = clocked();
    on('confirms_article'); on('hesitates_after_article');   // level 6: 2.7 of 1.2
    on('lure_to_payment');                                   // level 4 too
    expect(s.level).toBe(6);
    const seen: number[] = [];
    for (let i = 0; i < 400 && s.level > 1; i++) { wait(1); if (seen.at(-1) !== s.level) seen.push(s.level); }
    expect(s.level).toBe(1);
    for (let i = 1; i < seen.length; i++) expect(seen[i - 1] - seen[i]).toBe(1);   // 6, 5, 4, … no jumps
    wait(300);
    expect(s.seen.size).toBe(0);                                                // all forgotten in the end
    expect(s.trail.some((t) => t.kind === 'down')).toBe(true);
    expect(s.trail.some((t) => t.kind === 'fade')).toBe(true);
  });

  it('restarts the grace whenever something new and suspicious happens', () => {
    const { s, on, wait } = clocked();
    on('lure_to_payment');
    wait(DECAY.graceS - 2);
    on('iban_copied');                      // new activity: the clock starts again
    wait(DECAY.graceS - 2);
    expect(s.seen.get('lure_to_payment')!.factor).toBe(1);
  });

  it('keeps sticky facts', () => {
    const { s, on, wait } = clocked();
    on('ignores_warning');                  // sticky, level 7
    expect(PATTERN.ignores_warning.sticky).toBe(true);
    wait(300);
    expect(s.level).toBe(7);
    expect(s.weightNow('ignores_warning')).toBeCloseTo(PATTERN.ignores_warning.w);
  });
});

describe("the customer's answers", () => {
  it('a safe answer clears its share of the suspicion at once, and the level starts stepping down soon', () => {
    const { s, on, wait } = clocked();
    on('bank_after_news'); on('lure_to_payment');
    expect(s.level).toBe(4);
    on('heeds_tip');                         // relief 0.5
    expect(s.weightNow('lure_to_payment')).toBeCloseTo(0.5);
    expect(s.target).toBeLessThan(4);
    wait(2);
    expect(s.level).toBe(3);                 // the first step down comes within 2 s
    expect(s.trail.some((t) => t.kind === 'safe' && t.id === 'heeds_tip')).toBe(true);
  });

  it('a risky answer pushes the level up', () => {
    const { s, on } = clocked();
    on('iban_from_article');
    expect(s.level).toBe(5);
    on('denies_article');
    expect(s.level).toBe(6);
    expect(s.trail.at(-2)?.kind).toBe('risky');
  });

  it('the guardian approving lifts the bank floor, blocking pins level 7', () => {
    const { s } = clocked();
    s.handle({ type: 'payment', payment: { id: 'p1', amount: 2000, status: 'held', tier: 'T3', score: 0.9 } } as never);
    expect(s.floors.has('bank_hold')).toBe(true);
    expect(s.level).toBeGreaterThanOrEqual(6);
    const g = { guardian: { name: 'Eleni Michael' }, req: { id: 'r1', status: 'approve' }, online: true };
    s.handle({ type: 'guardian', status: 'approve', ...g } as never);
    expect(s.floors.has('bank_hold')).toBe(false);
    expect(s.seen.has('guardian_ok')).toBe(true);
    s.handle({ type: 'guardian', status: 'block', ...g } as never);
    expect(s.floors.has('guardian_block')).toBe(true);
    expect(s.level).toBe(7);
  });
});

describe('the decision tree (data/logic.ts)', () => {
  const ids = new Set(PATTERNS.map((p) => p.id));
  it('has a node per level and only names patterns that exist, with the right kind', () => {
    expect(DECISION_TREE.map((n) => n.level)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const answers = DECISION_TREE.flatMap((n) => n.branches).filter((b) => b.pattern);
    for (const b of answers) expect(ids.has(b.pattern!), b.pattern).toBe(true);
    // safe answers calm (negative weight + relief), risky ones add weight
    const wrong = answers.filter((b) => { const p = PATTERN[b.pattern!]; return (p.w < 0 && (p.relief || 0) > 0) !== (b.kind === 'safe'); });
    expect(wrong.map((b) => b.pattern)).toEqual([]);
  });

  it('every safe answer clears between 0 and 100%', () => {
    for (const p of PATTERNS.filter((x) => x.relief != null)) expect(p.relief! > 0 && p.relief! < 1, p.id).toBe(true);
    expect(Object.keys(LEVEL_THRESHOLD).length).toBe(7);
  });

  it('marks the answers taken this session', () => {
    const { s, on } = clocked();
    on('lure_to_payment'); on('heeds_tip');
    const tip = DECISION_TREE[3].branches.find((b) => b.pattern === 'heeds_tip')!;
    expect(branchState(s, tip, 4)).toBe('on');
    expect(topWeights(s)[0].id).toBe('lure_to_payment');
  });
});

describe('review fixes', () => {
  it('nothing fades while the phone shows one of Lemon\'s questions', () => {
    const { s, on, wait } = clocked();
    on('iban_from_article');
    s.handle({ type: 'mirror', state: { ibanCheck: { left: 0 } } } as never);
    wait(60);
    expect(s.level).toBe(5);
    s.handle({ type: 'mirror', state: {} } as never);   // answered: the clock runs again
    wait(DECAY.graceS + 40);
    expect(s.level).toBeLessThan(5);
  });

  it('a behaviour sent again after a safe answer counts again at full weight', () => {
    const { s, on, wait } = clocked();
    on('bank_after_news'); on('lure_to_payment'); on('heeds_tip');
    wait(30);
    expect(s.level).toBeLessThan(4);
    on('lure_to_payment');   // the same transfer, retried
    expect(s.weightNow('lure_to_payment')).toBeCloseTo(PATTERN.lure_to_payment.w);
    expect(s.level).toBe(4);
  });

  it('after the guardian blocks, every behaviour stays (the ending frame keeps them)', () => {
    const { s, on, wait } = clocked();
    on('investment_lure'); on('iban_copied'); on('ignores_warning');
    s.handle({ type: 'guardian', status: 'block', guardian: { name: 'E' }, req: { id: 'r', status: 'block' }, online: true } as never);
    wait(300);
    expect(['investment_lure', 'iban_copied', 'ignores_warning'].every((id) => s.seen.has(id))).toBe(true);
    expect(s.level).toBe(7);
  });
});
