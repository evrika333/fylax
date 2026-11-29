import { describe, expect, it } from 'vitest';
import { PATTERNS } from '@/data/levels';
import { SessionModel } from './session';
import { bites, tanks } from './xray';

const fresh = () => new SessionModel(() => {});
const on = (s: SessionModel, id: string) => s.handle({ type: 'pattern', id, on: true });
const STORY = ['investment_lure', 'iban_copied', 'bank_after_news', 'lure_to_payment', 'iban_from_article', 'confirms_article', 'new_payee', 'ignores_warning'];

describe('X-ray', () => {
  it('a tank is filled exactly when the session reached its level from evidence', () => {
    const s = fresh();
    for (const id of STORY) {
      on(s, id);
      const top = Math.max(1, ...tanks(s).filter((t) => t.filled).map((t) => t.n));
      expect(top).toBe(s.level);
    }
  });

  it('each tank holds its level\'s positive-weight behaviours, never above its scale', () => {
    const s = fresh();
    STORY.forEach((id) => on(s, id));
    for (const t of tanks(s)) {
      for (const b of t.blocks) expect(PATTERNS.find((p) => p.id === b.id)?.level).toBe(t.n);
      expect(t.blocks.reduce((a, b) => a + b.w, 0)).toBeLessThanOrEqual(t.scale);
    }
  });

  it('the bites add up to what the meter lost', () => {
    const s = fresh();
    expect(bites(s)).toEqual([]);
    for (const id of [...STORY, 'snatch']) {
      on(s, id);
      const sum = bites(s).reduce((a, b) => a + b.size, 0);
      expect(sum).toBeCloseTo(97 - s.normality, 6);
    }
  });
});
