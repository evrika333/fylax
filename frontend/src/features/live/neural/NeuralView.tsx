import { useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LEVEL_THRESHOLD, PATTERNS } from '@/data/levels';
import type { ScenarioPlayer } from '@/core/scenarioPlayer';
import { LEVEL, PATTERN, type SessionModel } from '@/core/session';
import { buildNet, forward, layoutNet, LEVEL_COUNT, outIndex, outLevel, outputs, route, type NetLayout } from '@/core/neural';
import { useModel } from '@/stores/useModel';
import { Card } from '@/ui/Card';
import { LemonMark } from '@/ui/Logo';
import { LV_HEX } from '@/ui/behaviourIcon';
import { CallerSaid } from '../CallerSaid';
import { ScenarioBar } from '../ScenarioBar';

/** the wiring is fixed (seeded from the pattern ids): built once for the whole app */
const NET = buildNet(PATTERNS);
const N = NET.inputs.length;
const [N1, N2] = NET.sizes;
/** safe answers (negative weight, they push the level down) travel as green pulses */
const SAFE = '#22c55e';
/** level label colours on a light surface: the yellow levels need a darker shade to read */
const LV_LABEL = ['#9a7d00', '#8f6a00', '#8a5200', '#e8820f', '#ec6a1f', '#e04a2a', '#c62828'];
const MAX_PULSES = 150;
const FONT = 'JetBrains Mono Variable, monospace';

/** colour of an input: green for a safe answer, else its level's colour */
const inputColour = (i: number) => (NET.inputs[i].safe ? SAFE : LV_HEX[NET.inputs[i].level - 1]);
/** a hidden node's colour: green while it carries mostly safe answers, else the level it carries (see forward()) */
const hiddenColour = (a: number, lv: number) => (a < 0 ? SAFE : LV_HEX[Math.min(LEVEL_COUNT, Math.max(1, Math.round(lv || 1))) - 1]);

/** is a CSS colour dark? (#rrggbb or rgb(): the page theme turns dark from level 5) */
function isDark(c: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(c), r = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c);
  const [R, G, B] = m ? [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16)) : r ? [r[1], r[2], r[3]].map(Number) : [255, 255, 255];
  return 0.299 * R + 0.587 * G + 0.114 * B < 110;
}

/** one signal travelling input → h1 → h2 → output. `seg` is the hop (0-2), `t` its progress (<0 = waiting to start) */
interface Pulse { path: [number, number, number, number]; seg: number; t: number; dur: number; col: string; strong: boolean }

/**
 * The Lemon view as a "neural network": every behaviour pattern on the left, the 7 levels on the right.
 *
 * Honest about what it is: a VISUALISATION of Lemon's real level rule, not a trained model.
 * - Input layer: every pattern in PATTERNS (level 7 at the top … level 1 at the bottom, coloured by
 *   level, safe answers green). Brightness = session.weightNow(id) / the pattern's full weight, so
 *   a behaviour dims smoothly as it fades with time or after a safe answer, and goes dark when forgotten.
 * - Hidden layers (16, 10): fixed, seeded wiring (core/neural.ts); each node sums its inputs' live
 *   weights × an edge weight and squashes it. They only picture "the summing": nothing is learned.
 * - Output layer: the real numbers. Level n's activation = session.evidence[n] / LEVEL_THRESHOLD[n]
 *   (the ring around the node fills to the threshold); the current level (session.level) is the big
 *   glowing node. A dashed ring marks session.target while the level is calming down to it.
 * A newly seen behaviour fires a burst of pulses along its route to its level's output; behaviours
 * that still hold weight keep sending fainter pulses. Drawn on a canvas by an imperative rAF loop
 * that reads the session directly (React renders only the header and the hidden test hooks).
 */
/** the canvas redraws at most this often (ms): ~30 fps */
const FRAME_MS = 33;

export function NeuralView({ session, player }: { session: SessionModel; player: ScenarioPlayer }) {
  useModel(session);
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  /** the current layout, for the hover tooltip */
  const lay = useRef<NetLayout | null>(null);

  useLayoutEffect(() => {
    const c = cv.current, el = box.current;
    if (!c || !el) return;
    const fit = () => { const r = Math.min(1.5, devicePixelRatio || 1);   // capped: a full-panel canvas at 2-3× is costly on a projector laptop
      c.width = Math.round(el.clientWidth * r); c.height = Math.round(el.clientHeight * r); };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    // smoothed activations (what is drawn) and short "just lit" flashes, per layer
    const aI = new Float32Array(N), aH1 = new Float32Array(N1), aH2 = new Float32Array(N2), aO = new Float32Array(LEVEL_COUNT);
    /** the level each hidden node carries (kept while it fades out, so its colour doesn't jump) */
    const lH1 = new Float32Array(N1), lH2 = new Float32Array(N2);
    const fI = new Float32Array(N), fH1 = new Float32Array(N1), fH2 = new Float32Array(N2), fO = new Float32Array(LEVEL_COUNT);
    const x = new Float32Array(N);
    const idx = new Map(NET.inputs.map((p, i) => [p.id, i]));
    let pulses: Pulse[] = [];
    let prev = new Set<string>(), prevLevel = session.level;
    let L: NetLayout | null = null, key = '', last = performance.now(), raf = 0, ambient = 0, dirty = true;

    const clear = () => {
      pulses = []; prev = new Set(); ambient = 0;
      for (const a of [aI, aH1, aH2, aO, lH1, lH2, fI, fH1, fH2, fO]) a.fill(0);
      prevLevel = 1;
      dirty = true;
    };
    const offReset = session.on('reset', clear);
    const offChange = session.on('change', () => { dirty = true; });

    const fire = (i: number, strong: boolean, delay = 0) => {
      if (reduce || pulses.length >= MAX_PULSES) return;
      const p = NET.inputs[i];
      pulses.push({ path: route(NET, i, p.level), seg: 0, t: -delay, dur: strong ? 0.32 : 0.6, col: inputColour(i), strong });
    };

    let lastFrame = 0;
    const still = document.createElement('canvas');   // the idle network, redrawn only on resize/theme change
    let staticKey = '';
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - lastFrame < FRAME_MS - 1) return;   // ~30 fps is plenty for pulses, and halves the cost
      lastFrame = now;
      const dpr = Math.min(1.5, devicePixelRatio || 1), W = c.width / dpr, H = c.height / dpr;
      if (W < 20 || H < 20) return;
      const k = `${c.width}x${c.height}`;
      if (k !== key) { key = k; L = layoutNet(NET, W, H); lay.current = L; dirty = true; }
      if (reduce && !dirty) return;   // reduced motion: a still picture, redrawn only when something changed
      dirty = false;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;

      // ---- the real data: live weights → hidden sums; evidence / threshold → outputs
      for (let i = 0; i < N; i++) x[i] = session.weightNow(NET.inputs[i].id);
      const { h1, h2, lv1, lv2 } = forward(NET, x);
      // evidence is the sum of the seen behaviours' weights: none seen = none (a reset clears `seen` before the next evaluation)
      const out = outputs(session.seen.size ? session.evidence : {}, LEVEL_THRESHOLD, session.level);
      const ease = reduce ? 1 : Math.min(1, dt * 3);
      for (let i = 0; i < N; i++) aI[i] += (Math.min(1, Math.abs(x[i]) / (Math.abs(NET.inputs[i].w) || 1)) - aI[i]) * ease;
      for (let j = 0; j < N1; j++) { aH1[j] += (h1[j] - aH1[j]) * ease; if (lv1[j]) lH1[j] += (lv1[j] - lH1[j]) * (lH1[j] ? ease : 1); }
      for (let j = 0; j < N2; j++) { aH2[j] += (h2[j] - aH2[j]) * ease; if (lv2[j]) lH2[j] += (lv2[j] - lH2[j]) * (lH2[j] ? ease : 1); }
      for (let o = 0; o < LEVEL_COUNT; o++) aO[o] += (out[o] - aO[o]) * ease;

      // ---- new behaviours fire a burst; held ones keep a trickle of pulses going
      const keys = new Set(session.seen.keys());
      for (const id of keys) {
        const i = idx.get(id);
        if (i === undefined || prev.has(id)) continue;
        fI[i] = 1;
        for (let b = 0; b < 4; b++) fire(i, true, b * 0.1);
      }
      prev = keys;
      if (session.level !== prevLevel) { fO[outIndex(session.level)] = 1; prevLevel = session.level; }
      ambient += dt;
      if (!reduce && ambient > 0.16) {
        ambient = 0;
        const live: number[] = [];
        for (let i = 0; i < N; i++) if (aI[i] > 0.06) live.push(i);
        for (let n = 0; n < Math.min(2, live.length); n++) {
          const i = live[Math.floor(Math.random() * live.length)];
          if (Math.random() < 0.35 + aI[i] * 0.6) fire(i, false);
        }
      }
      // ---- move the pulses; a hop's arrival lights the node it reaches
      for (const p of pulses) {
        p.t += dt / p.dur;
        while (p.t >= 1 && p.seg < 3) {
          p.t -= 1; p.seg++;
          const v = p.strong ? 1 : 0.45;
          if (p.seg === 1) fH1[p.path[1]] = Math.max(fH1[p.path[1]], v);
          else if (p.seg === 2) fH2[p.path[2]] = Math.max(fH2[p.path[2]], v);
          else fO[p.path[3]] = Math.max(fO[p.path[3]], v * 0.8);
        }
      }
      pulses = pulses.filter((p) => p.seg < 3);
      const fade = Math.exp(-dt * 3.2);
      for (const f of [fI, fH1, fH2, fO]) for (let i = 0; i < f.length; i++) f[i] *= fade;

      // ---- theme colours (they flip to dark from level 5), read once per frame
      const css = getComputedStyle(c);
      const line = css.getPropertyValue('--line').trim() || '#d9dfe8', muted = css.getPropertyValue('--muted').trim() || '#535b67';
      const ink = css.getPropertyValue('--ink').trim() || '#121417', surf = css.getPropertyValue('--surface-2').trim() || '#f1f4f8';
      const dark = isDark(surf);
      const g = L!;
      const t = now / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.lineCap = 'round';

      // ---- the idle network (every faint edge + every idle input dot) is drawn once per size/theme into
      // an offscreen canvas and copied each frame: ~500 lines + ~150 dots cost one drawImage
      const sk = `${c.width}x${c.height}|${line}|${muted}|${dark}`;
      if (sk !== staticKey) {
        staticKey = sk;
        still.width = c.width; still.height = c.height;
        const sx = still.getContext('2d')!;
        sx.setTransform(dpr, 0, 0, dpr, 0, 0); sx.lineCap = 'round';
        sx.globalAlpha = dark ? 0.32 : 0.3; sx.strokeStyle = muted; sx.lineWidth = 1;   // visible on a projector, still behind the lit edges
        sx.beginPath();
        for (const e of NET.e1) { sx.moveTo(g.ix[e.from], g.iy[e.from]); sx.lineTo(g.h1x[e.to], g.h1y[e.to]); }
        for (const e of NET.e2) { sx.moveTo(g.h1x[e.from], g.h1y[e.from]); sx.lineTo(g.h2x[e.to], g.h2y[e.to]); }
        for (const e of NET.e3) { sx.moveTo(g.h2x[e.from], g.h2y[e.from]); sx.lineTo(g.ox[e.to], g.oy[e.to]); }
        sx.stroke();
        // idle inputs in their level's colour, half strength: the colour bands read from across the room
        sx.globalAlpha = 0.55;
        for (let i = 0; i < N; i++) {
          sx.fillStyle = inputColour(i);
          sx.beginPath(); sx.arc(g.ix[i], g.iy[i], g.ir * 0.9, 0, Math.PI * 2); sx.fill();
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(still, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // ---- the lit edges, batched: one path per colour and alpha step instead of one stroke per edge
      const batches = new Map<string, number[]>();
      const add = (col: string, alpha: number, x0: number, y0: number, x1: number, y1: number) => {
        const bk = `${col}|${Math.round(alpha * 20) / 20}`;
        const b = batches.get(bk);
        if (b) b.push(x0, y0, x1, y1); else batches.set(bk, [x0, y0, x1, y1]);
      };
      const flush = (width: number) => {
        ctx.lineWidth = width;
        for (const [bk, pts] of batches) {
          const [col, al] = bk.split('|');
          ctx.strokeStyle = col; ctx.globalAlpha = Number(al);
          ctx.beginPath();
          for (let q = 0; q < pts.length; q += 4) { ctx.moveTo(pts[q], pts[q + 1]); ctx.lineTo(pts[q + 2], pts[q + 3]); }
          ctx.stroke();
        }
        batches.clear();
      };
      for (const e of NET.e1) {
        const a = aI[e.from];
        if (a < 0.03) continue;
        add(inputColour(e.from), Math.min(0.95, (0.3 + 0.65 * a) * e.w + fI[e.from] * 0.4), g.ix[e.from], g.iy[e.from], g.h1x[e.to], g.h1y[e.to]);
      }
      flush(2.2);
      for (const e of NET.e2) {
        const a = aH1[e.from];
        if (Math.abs(a) < 0.04) continue;
        add(hiddenColour(a, lH1[e.from]), Math.min(0.95, 0.15 + Math.abs(a) * e.w * 0.9 + fH1[e.from] * 0.3), g.h1x[e.from], g.h1y[e.from], g.h2x[e.to], g.h2y[e.to]);
      }
      flush(3);
      for (const e of NET.e3) {
        const a = aH2[e.from];
        if (Math.abs(a) < 0.04) continue;
        add(hiddenColour(a, lH2[e.from]), Math.min(0.95, 0.15 + Math.abs(a) * e.w * 0.95 + fH2[e.from] * 0.3), g.h2x[e.from], g.h2y[e.from], g.ox[e.to], g.oy[e.to]);
      }
      flush(3.6);
      for (let i = 0; i < N; i++) {
        const a = aI[i];
        if (a < 0.03) continue;
        const beat = reduce ? 1 : 1 + 0.22 * Math.sin(t * 6 + i);
        const r = g.ir * (0.9 + 0.5 * a) * beat;
        ctx.fillStyle = inputColour(i);
        ctx.globalAlpha = 0.18 * a + fI[i] * 0.35;
        ctx.beginPath(); ctx.arc(g.ix[i], g.iy[i], r * 2.4 + fI[i] * 6, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.35 + 0.65 * a;
        ctx.beginPath(); ctx.arc(g.ix[i], g.iy[i], r, 0, Math.PI * 2); ctx.fill();
      }

      // ---- hidden layers
      const hidden = (xs: Float32Array, ys: Float32Array, a: Float32Array, lv: Float32Array, f: Float32Array, n: number, r0: number) => {
        for (let j = 0; j < n; j++) {
          const v = Math.abs(a[j]), col = hiddenColour(a[j], lv[j]), r = r0 * (1 + 0.35 * v + 0.3 * f[j]);
          if (v + f[j] > 0.05) {
            ctx.globalAlpha = Math.min(0.5, 0.25 * v + 0.45 * f[j]); ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(xs[j], ys[j], r * 2.2, 0, Math.PI * 2); ctx.fill();
          }
          ctx.globalAlpha = 1; ctx.fillStyle = surf;
          ctx.beginPath(); ctx.arc(xs[j], ys[j], r, 0, Math.PI * 2); ctx.fill();
          if (v + f[j] > 0.03) { ctx.globalAlpha = Math.min(1, 0.15 + v + f[j]); ctx.fillStyle = col; ctx.fill(); }
          ctx.globalAlpha = 1; ctx.strokeStyle = v + f[j] > 0.1 ? col : muted; ctx.lineWidth = 2.2;
          ctx.stroke();
        }
      };
      const hr = Math.max(4, Math.min(8, H / 60));
      hidden(g.h1x, g.h1y, aH1, lH1, fH1, N1, hr);
      hidden(g.h2x, g.h2y, aH2, lH2, fH2, N2, hr * 1.15);

      // ---- pulses, batched by colour: a soft halo and a bright core
      const byCol = new Map<string, Pulse[]>();
      for (const p of pulses) if (p.t >= 0) { const list = byCol.get(p.col); if (list) list.push(p); else byCol.set(p.col, [p]); }
      const at = (p: Pulse, hop: number): [number, number] =>
        hop === 0 ? [g.ix[p.path[0]], g.iy[p.path[0]]] : hop === 1 ? [g.h1x[p.path[1]], g.h1y[p.path[1]]] : hop === 2 ? [g.h2x[p.path[2]], g.h2y[p.path[2]]] : [g.ox[p.path[3]], g.oy[p.path[3]]];
      for (const [col, list] of byCol) {
        ctx.fillStyle = col;
        for (const [alpha, size] of [[0.22, 2.6], [1, 1]] as const) {
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          for (const p of list) {
            const [x0, y0] = at(p, p.seg), [x1, y1] = at(p, p.seg + 1);
            const e = p.t * p.t * (3 - 2 * p.t), px = x0 + (x1 - x0) * e, py = y0 + (y1 - y0) * e;
            const r = (p.strong ? 2.8 : 2) * size;
            ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }

      // ---- output layer: the 7 levels. Ring = evidence vs threshold; the current level is big and glowing
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let o = 0; o < LEVEL_COUNT; o++) {
        const n = outLevel(o), cur = n === session.level, col = LV_HEX[n - 1], a = aO[o], f = fO[o];
        const r = g.or * (cur ? 1.45 + (reduce ? 0 : 0.05 * Math.sin(t * 4)) : 1) * (1 + 0.12 * f);
        const X = g.ox[o], Y = g.oy[o];
        if (f > 0.03) {   // a signal just arrived: an expanding ring
          ctx.globalAlpha = f * 0.6; ctx.strokeStyle = col; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(X, Y, r + (1 - f) * 18 + 4, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (cur) {   // a soft halo (two translucent discs: shadowBlur is expensive without a GPU)
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.14; ctx.beginPath(); ctx.arc(X, Y, r * 1.55, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 0.22; ctx.beginPath(); ctx.arc(X, Y, r * 1.25, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = cur ? col : surf;
        ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.fill();
        if (!cur && a > 0.02) { ctx.globalAlpha = Math.min(0.55, a * 0.4); ctx.fillStyle = col; ctx.fill(); }
        ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.strokeStyle = cur ? col : line;
        ctx.stroke();
        if (!cur && n > 1 && a > 0.01) {   // how far this level's evidence has come towards its threshold
          ctx.lineWidth = 4; ctx.strokeStyle = col;
          ctx.beginPath(); ctx.arc(X, Y, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.min(1, a) * Math.PI * 2); ctx.stroke();
        }
        if (n === session.target && session.target < session.level) {   // calming down towards this level
          ctx.setLineDash([4, 4]); ctx.lineWidth = 2; ctx.strokeStyle = col;
          ctx.beginPath(); ctx.arc(X, Y, r + 8, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.fillStyle = cur ? (n <= 3 ? '#121417' : '#ffffff') : a >= 1 ? ink : muted;
        ctx.font = `${cur ? 800 : 700} ${Math.round(r * 1.05)}px ${FONT}`;
        ctx.fillText(String(n), X, Y + 1);
        if (cur && g.nameRoom) {
          ctx.textAlign = 'left'; ctx.fillStyle = dark ? col : LV_LABEL[n - 1];
          ctx.font = `800 ${Math.round(Math.min(22, g.nameRoom / 7))}px ${FONT}`;
          ctx.fillText(LEVEL[n].name, X + r + 10, Y + 1, g.nameRoom - 4);
          ctx.textAlign = 'center';
        }
      }
      ctx.globalAlpha = 1;
      if (!reduce) dirty = true;
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); offReset(); offChange(); };
  }, [session, reduce]);

  /** hover: the nearest node's name as the canvas tooltip (set imperatively, no re-render) */
  const hover = (e: MouseEvent<HTMLCanvasElement>) => {
    const g = lay.current, c = e.currentTarget;
    if (!g) return;
    const b = c.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    let best = '', d = 64;
    for (let i = 0; i < N; i++) {
      const dd = (g.ix[i] - mx) ** 2 + (g.iy[i] - my) ** 2;
      if (dd < d) { d = dd; best = `${NET.inputs[i].label} · level ${NET.inputs[i].level}`; }
    }
    for (let o = 0; o < LEVEL_COUNT; o++) {
      const dd = (g.ox[o] - mx) ** 2 + (g.oy[o] - my) ** 2;
      if (dd < g.or * g.or * 2) best = `level ${outLevel(o)} · ${LEVEL[outLevel(o)].name}`;
    }
    if (c.title !== best) c.title = best;
  };

  const seen = PATTERNS.filter((p) => session.seen.has(p.id)).sort((a, b) => session.seen.get(b.id)!.rel - session.seen.get(a.id)!.rel);
  const L = LEVEL[session.level];
  return (
    <Card id="lemonView" className="flex min-h-0 flex-col">
      {/* big enough to read from the back of the room: the Lemon mark + name; the count is for screen readers */}
      <header className="flex items-center gap-3 px-5 pt-4 pb-3 compact:pt-3 compact:pb-2">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-white shadow-sm compact:h-9 compact:w-9"><LemonMark className="h-9 w-9 compact:h-7 compact:w-7" /></span>
        <h2 className="text-3xl font-extrabold tracking-[-0.02em] text-ink compact:text-2xl">Lemon</h2>
        <span id="lemonCount" className="sr-only"><b>{seen.filter((p) => p.level > 1).length}</b> behaviours seen</span>
      </header>
      {/* the scenario player's line stays in the page (its controls work), not shown */}
      <div hidden><ScenarioBar session={session} player={player} /></div>
      <div ref={box} className="relative mx-4 mb-4 min-h-[180px] flex-1 overflow-hidden rounded-2xl bg-surface-2 compact:mb-3">
        <canvas ref={cv} onMouseMove={hover} className="absolute inset-0 h-full w-full"
          aria-label={`behaviour network: ${seen.length} of ${N} behaviours active, level ${session.level}, ${L.name}`} />
      </div>
      {/* the behaviours as text: screen readers and tests (too small to read on a board) */}
      <div id="events" className="sr-only">
        <AnimatePresence initial={false}>
          {seen.map((p) => (
            <motion.span key={p.id} data-p={p.id} initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
              className="ev inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold text-ink"
              style={{ borderColor: LV_HEX[p.level - 1], background: `color-mix(in srgb, ${LV_HEX[p.level - 1]} 12%, transparent)` }}
              title={`${p.hint} · level ${p.level} · w ${p.w > 0 ? '+' : ''}${p.w.toFixed(1)}`}>
              <i className="h-1.5 w-1.5 rounded-full" style={{ background: LV_HEX[p.level - 1] }} />{PATTERN[p.id].label}
            </motion.span>
          ))}
        </AnimatePresence>
        {!seen.length && <span className="text-sm text-muted">Steady: no suspicious behaviour yet.</span>}
      </div>
      <CallerSaid session={session} />
    </Card>
  );
}
