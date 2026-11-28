import { animate, motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AmbientThreatGlow } from './AmbientThreatGlow';
import { cn } from './cn';

/** The screen inside the frame is a 390 × 844 pt iPhone screen; the frame adds a 20 px bezel. */
export const SCREEN = { w: 390, h: 844 };
const FRAME = { w: SCREEN.w + 40, h: SCREEN.h + 40 };

/**
 * A realistic iPhone frame (titanium edge, side buttons, Dynamic Island) around a 390 × 844 screen.
 *   level     the threat level: drives the frame's own ambient glow
 *   tilt      subtle cursor-follow 3D tilt (off with prefers-reduced-motion)
 *   shakeKey  change it to play a recoil shake (a snatch)
 *   overlay   things drawn above the screen content but inside the glass (status bar, home bar)
 */
export function PhoneFrame({ children, level = 1, tilt = true, shakeKey = 0, overlay, className, id, ...data }: {
  children: ReactNode; level?: number; tilt?: boolean; shakeKey?: number; overlay?: ReactNode; className?: string; id?: string;
} & Record<`data-${string}`, string>) {
  const reduce = useReducedMotion();
  const rx = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 });
  const ry = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 });
  const x = useMotionValue(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tilt || reduce) return;
    const move = (e: PointerEvent) => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      // over the phone: hold still (it is being used)
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) { rx.set(0); ry.set(0); return; }
      const dx = (e.clientX - (r.left + r.width / 2)) / innerWidth, dy = (e.clientY - (r.top + r.height / 2)) / innerHeight;
      ry.set(Math.max(-1, Math.min(1, dx * 1.6)) * 6);
      rx.set(Math.max(-1, Math.min(1, -dy * 1.6)) * 4);
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, [tilt, reduce, rx, ry]);

  useEffect(() => {
    if (!shakeKey || reduce) return;
    void animate(x, [0, -16, 14, -11, 8, -4, 0], { duration: 0.55, ease: 'easeOut' });
  }, [shakeKey, reduce, x]);

  return (
    <motion.div
      ref={ref}
      id={id}
      {...data}
      className={cn('relative select-none', className)}
      style={{ width: FRAME.w, height: FRAME.h, rotateX: rx, rotateY: ry, x, transformPerspective: 1800 }}
    >
      {/* side buttons */}
      <span aria-hidden className="absolute -left-[3px] top-[178px] h-[34px] w-[4px] rounded-l bg-[#8d8f94]" />
      <span aria-hidden className="absolute -left-[3px] top-[236px] h-[62px] w-[4px] rounded-l bg-[#8d8f94]" />
      <span aria-hidden className="absolute -left-[3px] top-[310px] h-[62px] w-[4px] rounded-l bg-[#8d8f94]" />
      <span aria-hidden className="absolute -right-[3px] top-[262px] h-[96px] w-[4px] rounded-r bg-[#8d8f94]" />
      {/* titanium edge + black border */}
      <div className="absolute inset-0 rounded-[66px] bg-[linear-gradient(145deg,#d9dadd,#8e9095_38%,#b7b9bd_62%,#77797e)] p-[3px] shadow-[0_40px_90px_-30px_rgb(0_0_0/0.55),0_12px_30px_-12px_rgb(0_0_0/0.35)]">
        <div className="h-full w-full rounded-[63px] bg-[#0a0a0b] p-[17px]">
          <div data-level={String(level)} className="threat-scope relative h-full w-full overflow-hidden rounded-[48px] bg-black [contain:paint]" style={{ width: SCREEN.w, height: SCREEN.h }}>
            {children}
            {overlay}
            {/* Dynamic Island */}
            <span aria-hidden className="pointer-events-none absolute left-1/2 top-[11px] z-[60] h-[36px] w-[124px] -translate-x-1/2 rounded-full bg-black" />
            <AmbientThreatGlow scope="local" className="z-[55]" />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

/** Scales a PhoneFrame down to fit its container (never up). */
export function FitPhone({ children, maxScale = 1, className }: { children: ReactNode; maxScale?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [s, setS] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setS(Math.max(0.4, Math.min(maxScale, el.clientWidth / FRAME.w, el.clientHeight / FRAME.h)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxScale]);
  return (
    <div ref={box} className={cn('relative grid min-h-0 place-items-center', className)}>
      <div style={{ width: FRAME.w * s, height: FRAME.h * s }}>
        <div style={{ transform: `scale(${s})`, transformOrigin: '0 0', width: FRAME.w, height: FRAME.h }}>{children}</div>
      </div>
    </div>
  );
}
