/**
 * The Logic view's reading of the session: which inputs are lit, which answers were taken, which
 * floors hold the level up. Pure functions over SessionModel (no DOM), plus the view's on/off switch.
 */
import { SOURCES } from '@/data/levels';
import type { Branch } from '@/data/logic';
import type { SourceId } from '@/data/types';
import { Emitter } from './emitter';
import { PATTERN, type SessionModel } from './session';

/** suspicious behaviours seen right now, per source (call, messages, app use…) */
export function sourceCounts(s: SessionModel): Record<SourceId, number> {
  const out = Object.fromEntries(Object.keys(SOURCES).map((k) => [k, 0])) as Record<SourceId, number>;
  for (const id of s.seen.keys()) { const p = PATTERN[id]; if (p && p.level > 1 && p.w > 0) out[p.src] += 1; }
  return out;
}

export interface Weighed { id: string; level: number; w: number; full: number; left: number; holding: boolean }

/** the behaviours that weigh most right now (after fading and safe answers), heaviest first */
export function topWeights(s: SessionModel, n = 4): Weighed[] {
  return [...s.seen.entries()]
    .map(([id, st]) => ({ id, level: PATTERN[id].level, w: s.weightNow(id), full: PATTERN[id].w, left: st.scale * st.factor, holding: st.holding }))
    .filter((x) => x.level > 1 && x.full > 0)
    .sort((a, b) => b.w - a.w)
    .slice(0, n);
}

/** an answer at a decision point: on now, taken earlier this session (since faded), or not taken */
export function branchState(s: SessionModel, b: Branch, level: number): 'on' | 'taken' | '' {
  if (b.pattern) {
    if (s.seen.has(b.pattern)) return 'on';
    return s.trail.some((t) => t.id === b.pattern) ? 'taken' : '';
  }
  if (level === 7 && b.kind === 'risky') return s.floors.has('guardian_block') ? 'on' : '';   // "guardian blocks"
  if (b.kind === 'risky' && level < 4) return s.level > level ? 'taken' : '';                 // "anomaly ↑": the session went past this level
  if (b.kind === 'safe' && level === 1) return s.level === 1 ? 'on' : '';                     // "normal use"
  return '';
}

// ---------------------------------------------------------------- the on/off switch
const KEY = 'lemon.logic';

/** Logic view on/off: ?logic=1|0 sets it, the key L or the top-bar tabs toggle it, remembered per browser */
class LogicFlag extends Emitter<{ change: void } & Record<string, unknown>> {
  enabled = false;
  constructor() {
    super();
    if (typeof window === 'undefined') return;
    const q = new URLSearchParams(location.search).get('logic');
    if (q === '0' || q === '1') localStorage.setItem(KEY, q);
    this.enabled = localStorage.getItem(KEY) === '1';
  }
  set(v: boolean): void {
    this.enabled = v;
    localStorage.setItem(KEY, v ? '1' : '0');
    this.emit('change', undefined);
  }
  toggle(): void { this.set(!this.enabled); }
}
export const logicFlag = new LogicFlag();

// ---------------------------------------------------------------- neural view on/off
const NKEY = 'lemon.neural';

/** Neural view (on) or the plain level line (off): ?neural=0|1 sets it, the key N toggles it, remembered per browser */
class NeuralFlag extends Emitter<{ change: void } & Record<string, unknown>> {
  enabled = true;
  constructor() {
    super();
    if (typeof window === 'undefined') return;
    const q = new URLSearchParams(location.search).get('neural');
    if (q === '0' || q === '1') localStorage.setItem(NKEY, q);
    this.enabled = localStorage.getItem(NKEY) !== '0';
  }
  toggle(): void {
    this.enabled = !this.enabled;
    localStorage.setItem(NKEY, this.enabled ? '1' : '0');
    this.emit('change', undefined);
  }
}
export const neuralFlag = new NeuralFlag();
