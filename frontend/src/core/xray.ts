/**
 * X-ray: what the session's numbers look like when drawn (tanks per level, the owner meter's bites).
 * Pure functions over SessionModel, no DOM. The X-ray can be switched off at runtime (xrayFlag),
 * which brings back the plain level bar + meter.
 */
import { LEVEL_THRESHOLD, LEVELS } from '@/data/levels';
import { Emitter } from './emitter';
import { PATTERN, type SessionModel } from './session';

/** how many weight units a tank holds at least (thresholds sit at 0.5-1.2); a fuller tank grows its scale so nothing is cut off */
export const TANK_MAX = 1.6;

export interface TankBlock { id: string; w: number; fresh: boolean }
export interface Tank {
  n: number;
  threshold: number;
  sum: number;
  blocks: TankBlock[];
  /** weight units the tank's full height stands for */
  scale: number;
  /** its evidence passed the threshold */
  filled: boolean;
  /** the level was forced here by a rule, not by its tank: the bank held/blocked a payment, or the phone isn't the owner's */
  forced: '' | 'bank' | 'owner';
}

/** one tank per level: the suspicious behaviours seen (in the order they happened), stacked by weight */
export function tanks(s: SessionModel): Tank[] {
  const seen = [...s.seen.entries()].sort((a, b) => a[1].rel - b[1].rel);
  return LEVELS.map((l) => {
    // weights as they stand now: faded with time, cut by the customer's safe answers
    const blocks = seen.filter(([id]) => PATTERN[id]?.level === l.n && PATTERN[id].w > 0)
      .map(([id, st]) => ({ id, w: s.weightNow(id), fresh: st.fresh }));
    const sum = s.evidence[l.n] || 0;
    const threshold = LEVEL_THRESHOLD[l.n] || 0;
    const filled = l.n > 1 && sum >= threshold - 1e-9;
    let forced: Tank['forced'] = '';
    if (!filled && s.level === l.n) {
      if ((l.n === 7 && (s.floors.has('bank_block') || s.floors.has('guardian_block'))) || (l.n === 6 && s.floors.has('bank_hold'))) forced = 'bank';
      else if (l.n === 5 && s.floors.has('not_owner')) forced = 'owner';
    }
    const stacked = blocks.reduce((a, b) => a + b.w, 0);
    return { n: l.n, threshold, sum, blocks, filled, forced, scale: Math.max(TANK_MAX, stacked * 1.12) };
  });
}

export interface Bite { id: string; size: number }

/**
 * What took the meter down from 97: the behaviours, each with its share. The meter is
 * min(owner match, 97 − 12 × suspicious weight), so the bites follow whichever side is lower.
 */
export function bites(s: SessionModel): Bite[] {
  const gone = Math.max(0, 97 - s.normality);
  if (!gone) return [];
  const ids = [...s.seen.entries()].sort((a, b) => a[1].rel - b[1].rel).map(([id]) => id);
  const left = (id: string) => { const st = s.seen.get(id); return st ? st.scale * st.factor : 0; };   // after fading + safe answers
  const own = ids.map((id) => ({ id, size: (PATTERN[id]?.own || 0) * left(id) }));
  const susp = ids.map((id) => ({ id, size: PATTERN[id]?.level > 1 ? Math.max(0, s.weightNow(id)) * 12 : 0 }));
  const raw = (s.owner <= 97 - susp.reduce((a, b) => a + b.size, 0) ? own : susp).filter((b) => b.size > 0);
  const total = raw.reduce((a, b) => a + b.size, 0) || 1;
  return raw.map((b) => ({ id: b.id, size: (b.size / total) * gone }));   // scaled to exactly what's gone
}

// ---------------------------------------------------------------- the on/off switch
const KEY = 'lemon.xray';

/** X-ray on/off: ?xray=0|1 in the URL sets it, the key X or the controls toggle it, remembered per browser */
class XrayFlag extends Emitter<{ change: void } & Record<string, unknown>> {
  enabled = true;
  constructor() {
    super();
    if (typeof window === 'undefined') return;
    const q = new URLSearchParams(location.search).get('xray');
    if (q === '0' || q === '1') localStorage.setItem(KEY, q);
    this.enabled = localStorage.getItem(KEY) !== '0';
  }
  set(v: boolean): void {
    this.enabled = v;
    localStorage.setItem(KEY, v ? '1' : '0');
    this.emit('change', undefined);
  }
  toggle(): void { this.set(!this.enabled); }
}
export const xrayFlag = new XrayFlag();
