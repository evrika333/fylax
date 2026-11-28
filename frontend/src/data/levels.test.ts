import { describe, expect, it } from 'vitest';
import { BY_ID } from '@/ui/behaviourIcon';
import { LEVEL_THRESHOLD, LEVELS, OWNER_LOCK, PATTERNS, PREVENT, SCENARIOS, SOURCES } from './levels';

const ids = new Set(PATTERNS.map((p) => p.id));

describe('levels.ts integrity', () => {
  it('has the 7 levels, numbered 1-7, each with a threshold', () => {
    expect(LEVELS.map((l) => l.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const l of LEVELS) expect(LEVEL_THRESHOLD[l.n]).toBeTypeOf('number');
    expect(OWNER_LOCK).toBeGreaterThan(0);
  });

  it('has unique pattern ids', () => {
    expect(ids.size).toBe(PATTERNS.length);
    expect(PATTERNS.length).toBeGreaterThan(100);
  });

  it('puts every pattern on a level 1-7, with a known source and a finite weight', () => {
    for (const p of PATTERNS) {
      expect(Number.isInteger(p.level) && p.level >= 1 && p.level <= 7, `${p.id} level ${p.level}`).toBe(true);
      expect(SOURCES[p.src], `${p.id} source ${p.src}`).toBeDefined();
      expect(Number.isFinite(p.w), `${p.id} weight`).toBe(true);
      expect(p.label && p.hint, `${p.id} text`).toBeTruthy();
    }
  });

  it('has unique scenario ids, and every scenario step names an existing pattern', () => {
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
    for (const s of SCENARIOS) {
      expect(s.steps.length, s.id).toBeGreaterThan(0);
      for (const step of s.steps) expect(ids.has(step.id), `${s.id} → ${step.id}`).toBe(true);
    }
  });

  it('gives an icon only to behaviours that exist', () => {
    for (const id of Object.keys(BY_ID)) expect(ids.has(id), id).toBe(true);
  });

  it('keeps the prevention ladder within levels 1-7', () => {
    for (const step of PREVENT) {
      expect(step.from).toBeGreaterThanOrEqual(1);
      expect(step.to).toBeLessThanOrEqual(7);
      expect(step.from).toBeLessThanOrEqual(step.to);
    }
  });
});
