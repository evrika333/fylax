import type React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { LEVELS, PATTERNS, SOURCES } from '@/data/levels';
import type { Pattern } from '@/data/types';
import { fmtRel } from '@/core/format';
import { LEVEL, type SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { LemonMark } from '@/ui/Logo';
import { cn } from '@/ui/cn';
import { curve, layoutMap, limitsFor, visibleSet, type Placed } from './layout';
import { SOURCE_ICON } from './sourceIcon';

const Threshold3D = lazy(() => import('./Threshold3D'));

const spring = { type: 'spring', stiffness: 170, damping: 24, mass: 0.9 } as const;

/**
 * The behaviour map: "you" in the middle, the 7 levels around it, and the patterns that fire
 * growing out of their level. Only what matters is drawn (seen patterns, the next level's likely
 * ones). Click a level for all its patterns. Optional 3D view (lazy-loaded).
 */
export function BehaviourMap({ session, mode }: { session: SessionModel; mode: '2d' | '3d' }) {
  useModel(session);
  const { seen, level, quotes, simulated, fromScenario } = session;
  const box = useRef<HTMLDivElement>(null);
  const nodeEls = useRef<Record<string, HTMLDivElement | null>>({});
  const [size, setSize] = useState({ W: 0, H: 0 });
  const [pos, setPos] = useState<Record<string, Placed>>({});
  const [pop, setPop] = useState(0);
  const reduce = useReducedMotion();
  // load the 3D chart after the page has settled (the phone and the sockets connect first)
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), 1500); return () => clearTimeout(t); }, []);

  const visible = visibleSet(seen, level, limitsFor(size.W, size.H));
  const hubOn = (n: number) => PATTERNS.some((p) => p.level === n && seen.has(p.id));
  const hubMini = (n: number) => !(seen.size && hubOn(n)) && n !== level && n !== level + 1;
  const visKey = visible.patterns.map((p) => p.id).join() + '|' + JSON.stringify(visible.more) + '|' + level + '|' + LEVELS.map((l) => (hubMini(l.n) ? 0 : 1)).join('');

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setSize({ W: el.clientWidth, H: el.clientHeight });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // measure the nodes, then place them (re-runs only when what's on the map or the box size changes)
  useLayoutEffect(() => {
    if (!size.W || !size.H) return;
    const sizes: Record<string, { w: number; h: number }> = {};
    for (const [id, el] of Object.entries(nodeEls.current)) if (el) sizes[id] = { w: el.offsetWidth, h: el.offsetHeight };
    setPos(layoutMap(size.W, size.H, visible, sizes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visKey, size.W, size.H]);

  useEffect(() => {
    if (!pop) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('#lvPop, .m-hub, .m-more')) setPop(0); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [pop]);

  const ref = (id: string) => (el: HTMLDivElement | null) => { nodeEls.current[id] = el; };
  const place = (id: string, from?: string) => {
    const p = pos[id], f = (from && pos[from]) || pos.you;
    const to = p ? { x: p.x - (p.w - 8) / 2, y: p.y - (p.h - 6) / 2 } : undefined;
    const start = f && p ? { x: f.x - (p.w - 8) / 2, y: f.y - (p.h - 6) / 2, opacity: 0, scale: 0.6 } : { opacity: 0 };
    return { initial: reduce ? false : start, animate: to ? { ...to, opacity: 1, scale: 1 } : { opacity: 0 }, transition: spring } as const;
  };

  const edges = useMemo(() => {
    const out: Array<{ key: string; d: string; from: string; cls: string; color: string }> = [];
    if (!pos.you) return out;
    for (const l of LEVELS) {
      const hub = pos['L' + l.n];
      if (!hub) continue;
      out.push({ key: 'e-L' + l.n, d: curve(pos.you, hub, 0.06), from: curve(pos.you, pos.you, 0), color: `var(--lv${l.n})`, cls: hubOn(l.n) ? 'on' + (l.n === level ? ' flow' : '') : l.n === level + 1 ? 'next' : 'off' });
      const kids = [...visible.patterns.filter((p) => p.level === l.n).map((p) => p.id), ...(visible.more[l.n] ? ['more' + l.n] : [])];
      for (const id of kids) {
        const n = pos[id];
        if (!n) continue;
        const st = seen.get(id);
        const cls = id.startsWith('more') ? 'on' : st ? 'on' + (st.live && l.n === level ? ' flow' : '') : 'next';
        out.push({ key: 'e-' + id, d: curve(hub, n, 0.1), from: curve(hub, hub, 0), color: `var(--lv${l.n})`, cls });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, level, session.seen.size]);

  return (
    <div id="map" ref={box} data-size={size.H && (size.H < 340 || size.W < 640) ? 'sm' : 'md'} className="group/map relative min-h-[220px] flex-1 overflow-hidden">
      {/* the 3D chart stays mounted (hidden + paused in network view): unmounting its HTML labels throws */}
      {!reduce && late && (
        <div hidden={mode !== '3d'} className="absolute inset-0">
          <Suspense fallback={<div className="grid h-full place-items-center text-sm text-muted">loading the 3D chart…</div>}>
            <Threshold3D session={session} onPick={setPop} active={mode === '3d'} />
          </Suspense>
        </div>
      )}
      {mode !== '3d' && (
        <>
          <svg id="mapEdges" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            {edges.map((e) => (
              // the CSS `d` property lets the browser glide the edge with its nodes (Chrome); the attribute is the fallback
              <path key={e.key} d={e.d} className={cn('map-edge animate-[fade-in_.6s_var(--ease-out)]', e.cls)} style={{ ['--c' as string]: e.color, d: `path("${e.d}")` } as React.CSSProperties} />
            ))}
          </svg>
          <div id="mapNodes" className="absolute inset-0">
            <motion.div ref={ref('you')} {...place('you')} className={cn('m-you absolute left-0 top-0 flex h-[86px] w-[86px] group-data-[size=sm]/map:h-[66px] group-data-[size=sm]/map:w-[66px] flex-col items-center justify-center rounded-full border-2 border-line bg-surface shadow-card', level > 1 && 'alert')}>
              <LemonMark className="h-9 w-9" />
              <b className="text-sm font-extrabold text-ink">you</b>
            </motion.div>
            {LEVELS.map((l) => {
              const n = PATTERNS.filter((p) => p.level === l.n && seen.has(p.id)).length;
              const mini = hubMini(l.n);
              return (
                <motion.div
                  key={'L' + l.n}
                  ref={ref('L' + l.n)}
                  {...place('L' + l.n)}
                  onClick={(e) => { e.stopPropagation(); setPop((p) => (p === l.n ? 0 : l.n)); }}
                  title={`level ${l.n} · ${l.name}: click for all its patterns`}
                  role="button" tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setPop((p) => (p === l.n ? 0 : l.n)); }}
                  className={cn('m-hub absolute left-0 top-0 flex cursor-pointer items-center gap-2 rounded-full border-2 bg-surface px-1.5 py-1 font-bold whitespace-nowrap',
                    mini ? 'mini border-line' : 'border-[var(--c)] pr-3', l.n === level && 'current', n > 0 && l.n !== level && 'reached', l.n === level + 1 && 'next')}
                  style={{ ['--c' as string]: `var(--lv${l.n})` }}
                >
                  <i className={cn('grid h-7 w-7 place-items-center rounded-full text-sm not-italic tabular', mini ? 'bg-surface-2 text-muted' : 'bg-[var(--c)] text-white')}>{l.n}</i>
                  <span className={mini ? 'sr-only' : 'text-sm text-ink'}>{l.name}</span>
                  {!mini && n > 0 && <em className="rounded-full bg-[var(--c)] px-1.5 text-xs not-italic text-white tabular">{n}</em>}
                </motion.div>
              );
            })}
            {LEVELS.map((l) => visible.more[l.n] ? (
              <motion.button key={'more' + l.n} ref={ref('more' + l.n) as never} {...place('more' + l.n, 'L' + l.n)}
                onClick={(e) => { e.stopPropagation(); setPop(l.n); }}
                className="m-more absolute left-0 top-0 rounded-full border-2 border-[var(--c)] bg-surface px-3 py-1 text-xs font-bold text-ink" style={{ ['--c' as string]: `var(--lv${l.n})` }}>
                +{visible.more[l.n]} more
              </motion.button>
            ) : null)}
            {visible.patterns.map((p) => {
              const st = seen.get(p.id);
              const q = (p.signals || []).map((c) => quotes[c]).find(Boolean);
              const Icon = SOURCE_ICON[p.src];
              return (
                <motion.div
                  key={p.id}
                  ref={ref(p.id)}
                  data-p={p.id}
                  {...place(p.id, 'L' + p.level)}
                  title={`level ${p.level} · ${LEVEL[p.level].name} · ${SOURCES[p.src].name}\n${p.label}: ${p.hint}\nweight ${p.w > 0 ? '+' : ''}${p.w.toFixed(1)}${p.ref ? ` · research ${p.ref}` : ''}` + (st ? `\nseen at ${fmtRel(st.rel)}${st.live ? '' : ' · no longer active'}` : '') + (q ? `\ncaller: “${q}”` : '')}
                  className={cn('m-leaf absolute left-0 top-0 max-w-[176px] rounded-2xl border px-2.5 py-1.5 text-left group-data-[size=sm]/map:max-w-[132px] group-data-[size=sm]/map:px-2 group-data-[size=sm]/map:py-1',
                    st ? 'on border-[var(--c)] bg-surface shadow-card' : 'next border-dashed border-[color-mix(in_srgb,var(--c)_55%,transparent)] bg-surface/70',
                    st && !st.live && p.level > 1 && 'resolved', simulated.has(p.id) && !fromScenario.has(p.id) && 'sim', st?.fresh && 'pop')}
                  style={{ ['--c' as string]: `var(--lv${p.level})` }}
                  onAnimationEnd={() => { if (st) st.fresh = false; }}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon className={cn('h-3.5 w-3.5 shrink-0', st ? 'text-[var(--c)]' : 'text-muted')} strokeWidth={2.4} />
                    <b className={cn('text-[0.82rem] leading-tight font-bold group-data-[size=sm]/map:text-[0.72rem]', st ? 'text-ink' : 'text-muted')}>{p.label}</b>
                  </span>
                  <span className="mq block truncate text-xs italic text-muted group-data-[size=sm]/map:hidden">{q ? `“${q}”` : ''}</span>
                </motion.div>
              );
            })}
          </div>
        </>
      )}
      <LevelPopup session={session} level={pop} at={pos['L' + pop]} W={size.W} H={size.H} onClose={() => setPop(0)} />
    </div>
  );
}

/** every pattern of one level: status, weight, research id; patterns without a live source can be simulated */
function LevelPopup({ session, level, at, W, H, onClose }: { session: SessionModel; level: number; at?: Placed; W: number; H: number; onClose: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [xy, setXy] = useState({ left: 8, top: 8 });
  const l = LEVEL[level];
  useLayoutEffect(() => {
    const pop = el.current;
    if (!pop || !level) return;
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    const hw = at ? at.w / 2 + 10 : 0;
    const x = at ? (at.x < W / 2 ? at.x + hw : at.x - pw - hw) : 8, y = at ? at.y - ph / 2 : 8;
    setXy({ left: Math.max(6, Math.min(W - pw - 6, x)), top: Math.max(6, Math.min(H - ph - 6, y)) });
  }, [level, at, W, H]);
  const ps: Pattern[] = level ? PATTERNS.filter((p) => p.level === level) : [];
  return (
    <div id="lvPop" ref={el} hidden={!level} className="lv-pop absolute z-20 max-h-[calc(100%-12px)] w-[340px] overflow-y-auto rounded-2xl border border-line bg-surface p-4 shadow-float" style={{ ...xy, ['--c' as string]: `var(--lv${level || 1})` }}>
      {l && <>
        <h4 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <i className="grid h-7 w-7 place-items-center rounded-full bg-[var(--c)] text-sm not-italic text-white">{l.n}</i>
          {l.name} <span className="font-medium text-muted">{l.el}</span>
          <button type="button" onClick={onClose} className="ml-auto rounded-full p-1 text-muted hover:bg-surface-2" aria-label="close"><X className="h-4 w-4" /></button>
        </h4>
        <p className="mt-1 mb-2 text-sm text-muted">{l.line}</p>
        {ps.map((p) => {
          const st = session.seen.get(p.id), Icon = SOURCE_ICON[p.src], sim = session.simulated.has(p.id);
          return (
            <div key={p.id} className={cn('pr grid grid-cols-[1.25rem_1fr_auto] items-center gap-x-2 border-t border-line py-2', st && 'on')}>
              <Icon className={cn('h-4 w-4', st ? 'text-[var(--c)]' : 'text-muted')} />
              <span className="min-w-0">
                <b className="block text-sm font-bold text-ink">{p.label}</b>
                <small className="block text-xs leading-snug text-muted">
                  {p.hint}
                  <span className="ml-1.5 inline-flex gap-1 align-middle">
                    <span className="rounded bg-surface-2 px-1 font-semibold text-ink tabular" title={`log-odds weight (${p.wFrom === 'model' ? 'bank risk model' : p.wFrom === 'research' ? 'research strength' : 'level default'})`}>w {p.w > 0 ? '+' : ''}{p.w.toFixed(1)}</span>
                    {p.ref && <span className="ref rounded border border-line px-1 font-semibold">{p.ref}</span>}
                  </span>
                </small>
              </span>
              {st && !sim ? <span className="text-xs font-bold text-level-ink">{st.live ? '● now' : '✓ seen'}</span>
                : p.signals ? <span className="text-xs text-muted">live signal</span>
                : <button type="button" data-sim={p.id} onClick={() => session.send({ op: 'pattern', id: p.id, on: !sim })} className="rounded-full border border-line px-2.5 py-1 text-xs font-bold text-ink hover:bg-surface-2">{sim ? 'clear' : 'simulate'}</button>}
            </div>
          );
        })}
      </>}
    </div>
  );
}
