import { describe, expect, it } from 'vitest';
import { LEVEL_THRESHOLD, OWNER_LOCK, PATTERNS } from '@/data/levels';
import type { Pattern } from '@/data/types';
import { DECAY } from '@/data/logic';
import { SessionModel } from './session';

const fresh = () => new SessionModel(() => {});
const on = (s: SessionModel, id: string) => s.handle({ type: 'pattern', id, on: true });
const off = (s: SessionModel, id: string) => s.handle({ type: 'pattern', id, on: false });
/** patterns that only add evidence: positive weight, no effect on the owner match */
const plain = (level: number): Pattern[] => PATTERNS.filter((p) => p.level === level && p.w > 0 && !p.own).sort((a, b) => b.w - a.w);

describe('SessionModel level rule', () => {
  it('starts calm: level 1, owner match 97', () => {
    const s = fresh();
    expect(s.level).toBe(1);
    expect(s.owner).toBe(97);
    expect(s.seen.size).toBe(0);
  });

  for (const level of [2, 3, 4, 5, 6, 7]) {
    it(`reaches level ${level} exactly when its evidence passes LEVEL_THRESHOLD[${level}] = ${LEVEL_THRESHOLD[level]}`, () => {
      const s = fresh();
      let sum = 0;
      for (const p of plain(level)) {
        const before = sum >= LEVEL_THRESHOLD[level] - 1e-9;
        if (before) break;
        expect(s.level, `below the threshold (${sum.toFixed(2)})`).toBe(1);
        on(s, p.id);
        sum += p.w;
      }
      expect(sum).toBeGreaterThanOrEqual(LEVEL_THRESHOLD[level] - 1e-9);
      expect(s.evidence[level]).toBeCloseTo(sum);
      expect(s.level).toBe(level);
    });
  }

  it('drops back, one level at a time, when the patterns are switched off', () => {
    let t = 1_000_000;
    const s = new SessionModel(() => {}, () => t);
    const ps = plain(4);
    let sum = 0;
    for (const p of ps) { on(s, p.id); sum += p.w; if (sum >= LEVEL_THRESHOLD[4]) break; }
    expect(s.level).toBe(4);
    for (const id of Array.from(s.seen.keys())) off(s, id);   // a copy: off() deletes from the map
    expect(s.seen.size).toBe(0);
    expect(s.target).toBe(1);
    for (const want of [3, 2, 1]) { t += DECAY.stepDownS * 1000; s.tick(); expect(s.level).toBe(want); }
  });

  it('takes the highest level that passes, not the sum of all levels', () => {
    const s = fresh();
    const low = plain(2), high = plain(3);
    let a = 0, b = 0;
    for (const p of low) { on(s, p.id); a += p.w; if (a >= LEVEL_THRESHOLD[2]) break; }
    for (const p of high) { on(s, p.id); b += p.w; if (b >= LEVEL_THRESHOLD[3]) break; }
    expect(s.level).toBe(3);
  });

  it('ignores unknown pattern ids', () => {
    const s = fresh();
    on(s, 'no_such_pattern');
    expect(s.seen.size).toBe(0);
    expect(s.level).toBe(1);
  });
});

describe('SessionModel owner match', () => {
  const owners = PATTERNS.filter((p) => (p.own || 0) > 0).sort((a, b) => (b.own || 0) - (a.own || 0));

  it('is 97 minus the `own` of every pattern seen', () => {
    const s = fresh();
    const p = owners[owners.length - 1];
    on(s, p.id);
    expect(s.owner).toBe(Math.max(3, 97 - (p.own || 0)));
  });

  it(`raises the level to at least 5 once the owner match falls below OWNER_LOCK (${OWNER_LOCK})`, () => {
    const s = fresh();
    for (const p of owners) {
      on(s, p.id);
      if (s.owner < OWNER_LOCK) break;
    }
    expect(s.owner).toBeLessThan(OWNER_LOCK);
    expect(s.level).toBeGreaterThanOrEqual(5);
  });

  it('never drops below 3', () => {
    const s = fresh();
    for (const p of owners) on(s, p.id);
    expect(s.owner).toBeGreaterThanOrEqual(3);
  });

  it('is restored by a reset', () => {
    const s = fresh();
    for (const p of owners) on(s, p.id);
    s.resetCall('test');
    expect(s.owner).toBe(97);
    expect(s.seen.size).toBe(0);
  });
});

describe('SessionModel UI actions', () => {
  it('clears the narration and the wipe receipt, and switches the scenario', () => {
    const s = fresh();
    let changes = 0;
    s.on('change', () => { changes++; });
    s.narration = { scenario: 'x', step: 1, of: 2, note: '', lv: 2 };
    s.wipe = { ring_bytes: 1, segments: 1, transcript_bytes: 1, cue_evidence_bytes: 0, llm_bytes: 0 };
    s.clearNarration();
    s.dismissWipe();
    s.setScenario('A');
    expect(s.narration).toBeNull();
    expect(s.wipe).toBeNull();
    expect(s.scenario).toBe('A');
    expect(changes).toBe(3);
  });
});
