/**
 * The maths behind the Lemon "network" view (features/live/neural/NeuralView.tsx). No DOM here.
 *
 * It is a VISUALISATION of Lemon's real level rule, not a trained model. The real rule is:
 *   behaviour weights (what's left after fading / safe answers) → summed per level (evidence)
 *   → the level is the highest one whose evidence passes its threshold (LEVEL_THRESHOLD).
 * The view draws that as a network: input layer = every behaviour pattern, output layer = the 7
 * levels (activation = evidence / threshold, the real numbers). The two hidden layers in between are
 * a picture of "the summing": fixed pseudo-random wiring and edge weights (seeded from the pattern
 * id, so the picture is identical on every render and every screen), fed by the real live weights.
 *
 * Indexing: every layer is ordered top → bottom, and "up" means higher levels, so the inputs are
 * sorted level 7 first and output index o is level 7 - o. A node's `u` (0 top … 1 bottom) is used
 * to wire each input mostly to the hidden nodes at the same height, so a level-6 behaviour's signal
 * visibly travels along the band that ends at the level-6 output.
 */
import type { Pattern } from '@/data/types';

/** one connection between two layers; `w` (0.35-1) is a fixed, seeded edge weight */
export interface Edge { from: number; to: number; w: number }

export interface NetInput { id: string; level: number; label: string; safe: boolean; w: number }

export interface Net {
  inputs: NetInput[];
  /** hidden layer sizes */
  sizes: [number, number];
  /** edges input→h1, h1→h2, h2→output (output index o = level 7 - o) */
  e1: Edge[];
  e2: Edge[];
  e3: Edge[];
  /** outgoing edges per node, per layer (adjacency of e1, e2, e3) */
  out1: Edge[][];
  out2: Edge[][];
  out3: Edge[][];
}

export const LEVEL_COUNT = 7;

/** FNV-1a: a stable 32-bit seed from a string */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** mulberry32: a small seeded PRNG returning [0, 1) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** height of a level in the layers (0 = level 7 at the top, 1 = level 1 at the bottom) */
export const levelU = (level: number) => (LEVEL_COUNT - level) / (LEVEL_COUNT - 1);
/** output index of a level, and back */
export const outIndex = (level: number) => LEVEL_COUNT - level;
export const outLevel = (o: number) => LEVEL_COUNT - o;

/** `k` distinct node indices of a layer of `n`: mostly the ones near height `u`, plus one random */
function pick(n: number, u: number, k: number, r: () => number): number[] {
  const near = Array.from({ length: n }, (_, j) => j)
    .map((j) => ({ j, d: Math.abs(j / Math.max(1, n - 1) - u) + r() * 0.18 }))
    .sort((a, b) => a.d - b.d)
    .map((x) => x.j);
  const out = near.slice(0, Math.max(1, k - 1));
  while (out.length < k && out.length < n) {
    const j = Math.floor(r() * n);
    if (!out.includes(j)) out.push(j);
  }
  return out;
}

const adjacency = (n: number, edges: Edge[]) => {
  const a: Edge[][] = Array.from({ length: n }, () => []);
  for (const e of edges) a[e.from].push(e);
  return a;
};

/**
 * Wire the network. Deterministic: the same patterns give the same wiring (each input's edges are
 * seeded from its id; the hidden wiring from a fixed seed).
 */
export function buildNet(patterns: readonly Pattern[], sizes: [number, number] = [16, 10], fanIn = 3, fanHidden = 3, fanOut = 3): Net {
  const inputs: NetInput[] = patterns
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p.level - a.p.level || a.i - b.i)   // level 7 on top, story order inside a level
    .map(({ p }) => ({ id: p.id, level: p.level, label: p.label, safe: p.choice === 'safe' || p.w < 0, w: p.w }));
  const [n1, n2] = sizes;
  const e1: Edge[] = [], e2: Edge[] = [], e3: Edge[] = [];
  inputs.forEach((inp, i) => {
    const r = rng(hash(inp.id));
    for (const to of pick(n1, levelU(inp.level), fanIn, r)) e1.push({ from: i, to, w: 0.35 + r() * 0.65 });
  });
  const r = rng(hash('lemon-hidden'));
  for (let j = 0; j < n1; j++) for (const to of pick(n2, j / (n1 - 1), fanHidden, r)) e2.push({ from: j, to, w: 0.35 + r() * 0.65 });
  for (let k = 0; k < n2; k++) for (const to of pick(LEVEL_COUNT, k / (n2 - 1), fanOut, r)) e3.push({ from: k, to, w: 0.35 + r() * 0.65 });
  // every level output gets at least one incoming edge
  for (let o = 0; o < LEVEL_COUNT; o++) {
    if (e3.some((e) => e.to === o)) continue;
    e3.push({ from: Math.round((o / (LEVEL_COUNT - 1)) * (n2 - 1)), to: o, w: 0.8 });
  }
  return { inputs, sizes, e1, e2, e3, out1: adjacency(inputs.length, e1), out2: adjacency(n1, e2), out3: adjacency(n2, e3) };
}

/** signed squash to (-1, 1): sign kept, magnitude 1 - e^(-k|v|) */
export const squash = (v: number, k = 1.1) => Math.sign(v) * (1 - Math.exp(-k * Math.abs(v)));

/**
 * Hidden activations from the inputs' live weights (`x[i]` = session.weightNow(inputs[i].id), signed:
 * safe answers are negative). Each hidden node sums its incoming edges (edge weight × activation)
 * and squashes the sum to (-1, 1). Purely a picture of the summing; the level comes from outputs().
 * `lv1` / `lv2` say which level a hidden node is carrying: the mean level of what flows into it,
 * weighted by |edge weight × activation| (0 when nothing does). The view colours nodes by it.
 */
export function forward(net: Net, x: ArrayLike<number>): { h1: Float32Array; h2: Float32Array; lv1: Float32Array; lv2: Float32Array } {
  const [n1, n2] = net.sizes;
  const h1 = new Float32Array(n1), h2 = new Float32Array(n2), lv1 = new Float32Array(n1), lv2 = new Float32Array(n2);
  const m1 = new Float32Array(n1), m2 = new Float32Array(n2);
  for (const e of net.e1) {
    const v = e.w * x[e.from];
    h1[e.to] += v; lv1[e.to] += Math.abs(v) * net.inputs[e.from].level; m1[e.to] += Math.abs(v);
  }
  for (let j = 0; j < n1; j++) { h1[j] = squash(h1[j]); lv1[j] = m1[j] > 0 ? lv1[j] / m1[j] : 0; }
  for (const e of net.e2) {
    const v = e.w * h1[e.from];
    h2[e.to] += v; lv2[e.to] += Math.abs(v) * lv1[e.from]; m2[e.to] += Math.abs(v);
  }
  for (let k = 0; k < n2; k++) { h2[k] = squash(h2[k]); lv2[k] = m2[k] > 0 ? lv2[k] / m2[k] : 0; }
  return { h1, h2, lv1, lv2 };
}

/**
 * The output layer: the real level rule. Activation of level n = its evidence / its threshold
 * (1 = the threshold is reached), capped at `cap`. Level 1 has no threshold: it is on while the
 * session is calm. Indexed by output index (0 = level 7).
 */
export function outputs(evidence: Record<number, number>, threshold: Record<number, number>, level: number, cap = 1.3): Float32Array {
  const a = new Float32Array(LEVEL_COUNT);
  for (let n = 1; n <= LEVEL_COUNT; n++) {
    const t = threshold[n] || 0;
    a[outIndex(n)] = t > 0 ? Math.min(cap, Math.max(0, (evidence[n] || 0) / t)) : level === 1 ? 1 : 0.15;
  }
  return a;
}

/**
 * A route for a signal pulse: input → h1 → h2 → the output of `level`, along real edges when the
 * wiring has one (it nearly always does: wiring follows the level bands), else the best-placed h2
 * flies straight to that output. `r` picks among the possible routes, so pulses spread out.
 * Returns [input, h1, h2, output] node indices within their layers.
 */
export function route(net: Net, input: number, level: number, r: () => number = Math.random): [number, number, number, number] {
  const o = outIndex(level);
  const ok: [number, number][] = [];
  for (const a of net.out1[input]) for (const b of net.out2[a.to]) if (net.out3[b.to].some((c) => c.to === o)) ok.push([a.to, b.to]);
  if (ok.length) { const [j, k] = ok[Math.floor(r() * ok.length)]; return [input, j, k, o]; }
  const first = net.out1[input][Math.floor(r() * net.out1[input].length)];
  const hops = net.out2[first.to];
  const best = hops.reduce((m, e) => (Math.abs(e.to / (net.sizes[1] - 1) - o / (LEVEL_COUNT - 1)) < Math.abs(m.to / (net.sizes[1] - 1) - o / (LEVEL_COUNT - 1)) ? e : m), hops[0]);
  return [input, first.to, best.to, o];
}

/** node positions (css px) for a canvas of w × h */
export interface NetLayout {
  ix: Float32Array; iy: Float32Array;
  h1x: Float32Array; h1y: Float32Array;
  h2x: Float32Array; h2y: Float32Array;
  ox: Float32Array; oy: Float32Array;
  /** input dot radius, output node radius */
  ir: number; or: number;
  /** px right of the output column kept free for the current level's name (0 = too narrow, no name) */
  nameRoom: number;
}

/**
 * Lay the network out left → right. Inputs fill 3-6 tight columns row by row, one block per level
 * (a level starts a new row), so the levels read as coloured bands from 7 at the top to 1 at the
 * bottom, matching the output column on the right.
 */
export function layoutNet(net: Net, w: number, h: number): NetLayout {
  const padY = 14, top = padY, plotH = Math.max(40, h - padY * 2);
  const counts = new Map<number, number>();
  for (const inp of net.inputs) counts.set(inp.level, (counts.get(inp.level) || 0) + 1);
  const groups = [...counts.keys()].sort((a, b) => b - a);
  const layoutFor = (cols: number) => groups.reduce((s, l) => s + Math.ceil(counts.get(l)! / cols), 0) + (groups.length - 1) * 0.8;
  // more columns when the rows get tight (bigger dots read better from across the room), at most 6
  const maxCols = w > 480 ? 6 : 3;
  let cols = 3;
  while (cols < maxCols && plotH / layoutFor(cols) < 11) cols++;
  const rowH = plotH / layoutFor(cols);
  const ir = Math.max(1.6, Math.min(4.5, rowH * 0.34));
  const colW = Math.max(ir * 2.6, Math.min(15, rowH * 1.15));
  const x0 = 16;
  const ix = new Float32Array(net.inputs.length), iy = new Float32Array(net.inputs.length);
  let row = 0, i = 0;
  groups.forEach((l, g) => {
    const n = counts.get(l)!;
    for (let k = 0; k < n; k++, i++) {
      ix[i] = x0 + (k % cols) * colW;
      iy[i] = top + (row + Math.floor(k / cols) + 0.5) * rowH;
    }
    row += Math.ceil(n / cols) + (g < groups.length - 1 ? 0.8 : 0);
  });
  const or = Math.max(7, Math.min(24, plotH / LEVEL_COUNT / 2.6, w / 22));
  const nameRoom = w > 520 ? Math.min(150, w * 0.2) : 0;   // room on the right for the current level's name
  const outX = w - or * 1.5 - 10 - nameRoom;
  const inRight = x0 + (cols - 1) * colW;
  const span = outX - inRight;
  const col = (n: number, frac: number, margin: number) => {
    const x = new Float32Array(n), y = new Float32Array(n);
    for (let j = 0; j < n; j++) { x[j] = inRight + span * frac; y[j] = top + margin + (plotH - 2 * margin) * (n > 1 ? j / (n - 1) : 0.5); }
    return { x, y };
  };
  const a = col(net.sizes[0], 0.36, plotH * 0.04), b = col(net.sizes[1], 0.68, plotH * 0.1), o = col(LEVEL_COUNT, 1, or * 1.5);
  return { ix, iy, h1x: a.x, h1y: a.y, h2x: b.x, h2y: b.y, ox: o.x, oy: o.y, ir, or, nameRoom };
}
