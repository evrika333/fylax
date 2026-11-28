/**
 * Behaviour-map layout (pure): "you" in the centre, the 7 level hubs on an ellipse, each level's
 * visible patterns fanned outward from its hub, then an overlap-relax pass that pushes nodes apart
 * (the centre never moves, hubs move less than leaves) and keeps them inside the box.
 */
import { LEVELS, PATTERNS } from '@/data/levels';
import type { Pattern } from '@/data/types';
import type { Seen } from '@/core/session';

export interface Limits { perLevel: number; preview: number }
/** how many patterns a level shows before a "+N more" chip, and how many "likely next" ones: fewer on small maps */
export function limitsFor(W: number, H: number): Limits {
  if (H < 340 || W < 640) return { perLevel: 2, preview: 2 };
  if (H < 440 || W < 900) return { perLevel: 3, preview: 2 };
  return { perLevel: 4, preview: 3 };
}

export interface Visible { patterns: Pattern[]; more: Record<number, number> }

/** which patterns are on the map: the ones seen (newest first, capped per level) + the next level's likely ones */
export function visibleSet(seen: Map<string, Seen>, level: number, { perLevel, preview }: Limits = { perLevel: 4, preview: 3 }): Visible {
  const patterns: Pattern[] = [], more: Record<number, number> = {};
  for (const l of LEVELS) {
    const s = PATTERNS.filter((p) => p.level === l.n && seen.has(p.id)).sort((a, b) => seen.get(b.id)!.rel - seen.get(a.id)!.rel);
    if (s.length > perLevel) { patterns.push(...s.slice(0, perLevel - 1)); more[l.n] = s.length - (perLevel - 1); }
    else patterns.push(...s);
  }
  if (level < 7) {   // likely next: the next level's patterns that have a live source first
    const nx = PATTERNS.filter((p) => p.level === level + 1 && !seen.has(p.id)).sort((a, b) => (b.signals ? 1 : 0) - (a.signals ? 1 : 0));
    patterns.push(...nx.slice(0, preview));
  }
  return { patterns, more };
}

export interface NodeBox { id: string; w: number; h: number }
export interface Placed { x: number; y: number; w: number; h: number }
interface Item extends Placed { id: string; fixed?: boolean; mob: number }

/** angle of a level's hub (level 1 at the top, clockwise) */
export const hubAngle = (n: number): number => -Math.PI / 2 + ((n - 1) * 2 * Math.PI) / 7;

export function layoutMap(W: number, H: number, visible: Visible, sizes: Record<string, { w: number; h: number }>): Record<string, Placed> {
  const cx = W / 2, cy = H / 2, lw = 134, lh = 40;
  const rxo = Math.max(60, W / 2 - lw / 2 - 6), ryo = Math.max(40, H / 2 - lh / 2 - 6);
  const size = (id: string) => ({ w: (sizes[id]?.w ?? 120) + 8, h: (sizes[id]?.h ?? 34) + 6 });
  const items: Item[] = [{ id: 'you', x: cx, y: cy, fixed: true, mob: 0, ...size('you') }];
  for (const l of LEVELS) {
    const a = hubAngle(l.n);
    items.push({ id: 'L' + l.n, x: cx + rxo * 0.56 * Math.cos(a), y: cy + ryo * 0.56 * Math.sin(a), mob: 0.35, ...size('L' + l.n) });
    const kids = visible.patterns.filter((p) => p.level === l.n).map((p) => p.id);
    if (visible.more[l.n]) kids.push('more' + l.n);
    const step = Math.min(0.42, 1.4 / Math.max(1, kids.length));
    kids.forEach((id, i) => {
      const t = a + (i - (kids.length - 1) / 2) * step, rf = kids.length > 2 && i % 2 ? 0.8 : 0.97;
      items.push({ id, x: cx + rxo * rf * Math.cos(t), y: cy + ryo * rf * Math.sin(t), mob: 1, ...size(id) });
    });
  }
  relax(items, W, H);
  return Object.fromEntries(items.map((it) => [it.id, { x: it.x, y: it.y, w: it.w, h: it.h }]));
}

function relax(items: Item[], W: number, H: number): void {
  for (let it = 0; it < 220; it++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x), oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      const ma = a.fixed ? 0 : a.mob, mb = b.fixed ? 0 : b.mob, sum = ma + mb || 1;
      if (ox < oy) { const d = Math.sign(b.x - a.x || 1) * (ox + 0.5); a.x -= (d * ma) / sum; b.x += (d * mb) / sum; }
      else { const d = Math.sign(b.y - a.y || 1) * (oy + 0.5); a.y -= (d * ma) / sum; b.y += (d * mb) / sum; }
    }
    for (const n of items) if (!n.fixed) {
      n.x = Math.min(W - n.w / 2 + 4, Math.max(n.w / 2 - 4, n.x));
      n.y = Math.min(H - n.h / 2 + 3, Math.max(n.h / 2 - 3, n.y));
    }
    if (!moved) break;
  }
}

/** a gently curved edge from a to b (quadratic Bézier, bend k) */
export function curve(a: { x: number; y: number }, b: { x: number; y: number }, k: number): string {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
  return `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${(mx - dy * k).toFixed(1)},${(my + dx * k).toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
}
