import { useEffect, useLayoutEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LEVEL_THRESHOLD, PATTERNS } from '@/data/levels';
import type { ScenarioPlayer } from '@/core/scenarioPlayer';
import { LEVEL, PATTERN, type SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { Card } from '@/ui/Card';
import { LemonMark } from '@/ui/Logo';
import { behaviourIcon, isMarked, LV_HEX } from '@/ui/behaviourIcon';
import { CallerSaid } from './CallerSaid';
import { ScenarioBar } from './ScenarioBar';

const PEN_GAP = 56;     // css px between the pen and the right edge (the level numbers)
const MARK = 40;        // css px: a behaviour marker's size
/** label colours: the yellow levels need a darker shade to read on a light background */
const LV_LABEL = ['#9a7d00', '#8f6a00', '#8a5200', '#e8820f', '#ec6a1f', '#e04a2a', '#c62828'];
const PX_PER_S = 9;     // trace speed: slow enough that a whole story (~1 min) and its markers stay on the chart

/**
 * Where the trace sits: one band per level. Inside the current level's band it climbs as evidence
 * for the next level builds (its summed weight vs that level's threshold); crossing the line into the
 * next band is exactly the moment the session's level goes up.
 */
function heat(s: SessionModel): number {
  const lv = s.level;
  if (lv >= 7) return 6.5;
  const next = lv + 1;
  const prog = Math.min(0.92, Math.max(0, (s.evidence[next] || 0) / LEVEL_THRESHOLD[next]));
  return lv - 1 + 0.08 + prog * 0.84;
}

/**
 * The Lemon view: a line moving across the level bands. It climbs as suspicious behaviour builds
 * and crosses a level line exactly when the session's level goes up.
 */
export function LemonView({ session, player }: { session: SessionModel; player: ScenarioPlayer }) {
  useModel(session);
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const live = useRef({ target: 0, y: 0, level: 1 });
  /** one marker per behaviour: the trace column it appeared at (so it rides along with the line) */
  const marks = useRef(new Map<string, { col: number; el: HTMLElement | null }>());
  const cols = useRef({ total: 0, wipe: false });
  // The chart is an imperative canvas loop (rAF, below) that reads these refs; render only feeds it.
  // Marker columns are assigned during render on purpose: the markers' ref callbacks (which run before
  // any effect) must find their entry. Refs are stable, so the effects need no ref dependencies.
  /* oxlint-disable react/refs, react/exhaustive-effect-dependencies */
  for (const id of session.seen.keys()) if (isMarked(id) && !marks.current.has(id)) marks.current.set(id, { col: cols.current.total, el: null });
  useEffect(() => session.on('reset', () => { marks.current.clear(); cols.current.wipe = true; live.current.y = 0; }), [session]);

  // feed the line: target height and level
  live.current.target = heat(session);
  live.current.level = session.level;
  /* oxlint-enable react/refs, react/exhaustive-effect-dependencies */

  useLayoutEffect(() => {
    const c = cv.current, el = box.current;
    if (!c || !el) return;
    const fit = () => { const r = devicePixelRatio || 1; c.width = el.clientWidth * r; c.height = el.clientHeight * r; };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const trace: number[] = [];   // y values in band units, one per device pixel column
    let last = performance.now(), raf = 0, carry = 0;
    const draw = (now: number) => {
      const st = live.current, dpr = devicePixelRatio || 1;
      const W = c.width, H = c.height, pad = 14 * dpr, plotH = H - pad * 2;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      st.y += (st.target - st.y) * Math.min(1, dt * 2.2);
      // advance the trace
      carry += dt * PX_PER_S * dpr;
      const n = Math.floor(carry); carry -= n;
      if (cols.current.wipe) { trace.length = 0; cols.current.wipe = false; }   // a reset starts a fresh line (no drop from 7 to 1)
      for (let i = 0; i < n; i++) trace.push(st.y);
      cols.current.total += n;
      while (trace.length > W) trace.shift();

      const css = getComputedStyle(c);
      const line = css.getPropertyValue('--line').trim() || '#ddd', muted = css.getPropertyValue('--muted').trim() || '#888';
      const yOf = (v: number) => pad + plotH - (v / 7) * plotH;
      ctx.clearRect(0, 0, W, H);
      // level bands + threshold lines
      for (let k = 0; k < 7; k++) {
        const top = yOf(k + 1), bottom = yOf(k);
        if (k + 1 === st.level) { ctx.fillStyle = LV_HEX[k] + '1f'; ctx.fillRect(0, top, W, bottom - top); }
        if (k > 0) {
          ctx.strokeStyle = k < st.level ? LV_HEX[k] + 'aa' : line;
          ctx.setLineDash([6 * dpr, 6 * dpr]); ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath(); ctx.moveTo(0, bottom); ctx.lineTo(W, bottom); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.fillStyle = k + 1 === st.level ? LV_LABEL[k] : muted;
        ctx.font = `${k + 1 === st.level ? 800 : 600} ${(k + 1 === st.level ? 24 : 18) * dpr}px JetBrains Mono Variable, monospace`;
        ctx.textAlign = 'right';
        ctx.fillText(String(k + 1), W - 12 * dpr, top + (bottom - top) / 2 + 7 * dpr);
      }
      // the trace: glowing line in the level colour, fading towards the left
      const col = LV_HEX[st.level - 1];
      const x0 = W - trace.length - PEN_GAP * dpr;
      const grad = ctx.createLinearGradient(Math.max(0, x0), 0, W - 44 * dpr, 0);
      // the behaviour markers sit on the line where each behaviour happened
      const first = cols.current.total - trace.length;
      // markers close together stack upwards instead of covering each other; all stay inside the chart
      let px = -1e9, py = 0;
      const lo = MARK / 2 + 4, hi = H / dpr - MARK / 2 - 4;
      for (const mk of [...marks.current.values()].sort((m1, m2) => m1.col - m2.col)) {
        if (!mk.el) continue;
        const i = Math.min(trace.length - 1, Math.max(0, mk.col - first));
        const x = (x0 + i) / dpr;
        let y = Math.min(hi, Math.max(lo, trace.length ? yOf(trace[i]) / dpr : hi));
        if (Math.abs(x - px) < MARK * 0.9 && Math.abs(y - py) < MARK * 0.95) y = Math.max(lo, py - MARK * 1.05);
        px = x; py = y;
        mk.el.style.transform = `translate(${x - MARK / 2}px, ${y - MARK / 2}px)`;
        mk.el.style.opacity = x < MARK / 2 ? '0' : '1';
      }
      grad.addColorStop(0, col + '00'); grad.addColorStop(0.35, col + 'aa'); grad.addColorStop(1, col);
      ctx.strokeStyle = grad; ctx.lineWidth = 4 * dpr; ctx.lineJoin = 'round';
      ctx.shadowColor = col; ctx.shadowBlur = 10 * dpr;
      ctx.beginPath();
      trace.forEach((v, i) => { const x = x0 + i, y = yOf(v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke();
      ctx.shadowBlur = 0;
      // the pen
      if (trace.length) {
        const y = yOf(trace[trace.length - 1]);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x0 + trace.length - 1, y, 4.5 * dpr, 0, Math.PI * 2); ctx.fill();
      }
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  // oxlint-disable-next-line react/exhaustive-effect-dependencies -- only refs besides `reduce` (see above)
  }, [reduce]);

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
        <canvas ref={cv} className="absolute inset-0 h-full w-full" aria-label={`level line: level ${session.level}, ${L.name}`} />
        {seen.filter((p) => isMarked(p.id)).map((p) => {
          const Icon = behaviourIcon(p.id);
          return (
            <span key={p.id} data-mark={p.id} aria-hidden ref={(el) => { const m = marks.current.get(p.id); if (m) m.el = el; }}
              className="pointer-events-none absolute left-0 top-0 opacity-0" style={{ width: MARK, height: MARK }}>
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 18 }}
                className="grid h-full w-full place-items-center rounded-full text-white shadow-[0_0_0_4px_var(--surface-2),0_6px_18px_rgb(0_0_0/0.35)]"
                style={{ background: LV_HEX[p.level - 1] }}>
                <Icon className="h-5 w-5" strokeWidth={2.6} />
              </motion.span>
            </span>
          );
        })}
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
