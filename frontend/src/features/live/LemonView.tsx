import { useEffect, useLayoutEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LEVEL_THRESHOLD, PATTERNS } from '@/data/levels';
import type { ScenarioPlayer } from '@/core/scenarioPlayer';
import { LEVEL, PATTERN, type SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { Card, CardHeader } from '@/ui/Card';
import { CallerSaid } from './CallerSaid';
import { ScenarioBar } from './ScenarioBar';

const LV_HEX = ['#f5d000', '#f2b705', '#ee9f0a', '#e8820f', '#ec6a1f', '#e04a2a', '#c62828'];
/** label colours: the yellow levels need a darker shade to read on a light background */
const LV_LABEL = ['#9a7d00', '#8f6a00', '#8a5200', '#e8820f', '#ec6a1f', '#e04a2a', '#c62828'];
const PX_PER_S = 110;   // trace speed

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

  // feed the line: target height and level
  live.current.target = heat(session);
  live.current.level = session.level;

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
      for (let i = 0; i < n; i++) trace.push(st.y);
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
        ctx.font = `${k + 1 === st.level ? 800 : 600} ${15 * dpr}px JetBrains Mono Variable, monospace`;
        ctx.textAlign = 'right';
        ctx.fillText(String(k + 1), W - 12 * dpr, top + (bottom - top) / 2 + 4 * dpr);
      }
      // the trace: glowing line in the level colour, fading towards the left
      const col = LV_HEX[st.level - 1];
      const x0 = W - trace.length - 44 * dpr;
      const grad = ctx.createLinearGradient(Math.max(0, x0), 0, W - 44 * dpr, 0);
      grad.addColorStop(0, col + '00'); grad.addColorStop(0.35, col + 'aa'); grad.addColorStop(1, col);
      ctx.strokeStyle = grad; ctx.lineWidth = 2.6 * dpr; ctx.lineJoin = 'round';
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
  }, [reduce]);

  const seen = PATTERNS.filter((p) => session.seen.has(p.id)).sort((a, b) => session.seen.get(b.id)!.rel - session.seen.get(a.id)!.rel);
  const L = LEVEL[session.level];
  return (
    <Card id="lemonView" className="flex min-h-0 flex-col">
      <CardHeader title="Lemon view" right={<span id="lemonCount" className="flex items-baseline gap-1.5 text-sm text-muted"><b className="text-2xl font-black text-ink tabular">{seen.filter((p) => p.level > 1).length}</b>behaviours seen</span>} />
      {/* the scenario player's line stays in the page (its controls work), not shown */}
      <div hidden><ScenarioBar session={session} player={player} /></div>
      <div ref={box} className="relative mx-4 min-h-[180px] flex-1 overflow-hidden rounded-2xl bg-surface-2">
        <canvas ref={cv} className="absolute inset-0 h-full w-full" aria-label={`level line: level ${session.level}, ${L.name}`} />
      </div>
      <div id="events" className="mx-4 mt-2 mb-3 flex min-h-8 flex-wrap gap-1.5 overflow-hidden" style={{ maxHeight: '4.6rem' }}>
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
