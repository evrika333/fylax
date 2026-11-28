import { describe, expect, it } from 'vitest';
import { Banknote, Phone, Smartphone } from 'lucide-react';
import { PATTERNS } from '@/data/levels';
import { BY_ID, behaviourIcon, isMarked } from './behaviourIcon';

describe('behaviourIcon', () => {
  it('uses a story behaviour\'s own icon', () => {
    for (const [id, icon] of Object.entries(BY_ID)) expect(behaviourIcon(id)).toBe(icon);
  });

  it('falls back to the pattern\'s source icon', () => {
    const call = PATTERNS.find((p) => p.src === 'call' && !BY_ID[p.id])!;
    const pay = PATTERNS.find((p) => p.src === 'payment' && !BY_ID[p.id])!;
    expect(behaviourIcon(call.id)).toBe(Phone);
    expect(behaviourIcon(pay.id)).toBe(Banknote);
  });

  it('falls back to a phone for an unknown id', () => {
    expect(behaviourIcon('no_such_behaviour')).toBe(Smartphone);
  });

  it('has an icon for every pattern', () => {
    for (const p of PATTERNS) expect(behaviourIcon(p.id), p.id).toBeTruthy();
  });

  it('marks suspicious behaviours and the opening article, not calm ones', () => {
    expect(isMarked('investment_lure')).toBe(true);
    for (const p of PATTERNS) expect(isMarked(p.id), p.id).toBe(p.level > 1 || p.id === 'investment_lure');
    expect(isMarked('no_such_behaviour')).toBe(false);
  });
});
