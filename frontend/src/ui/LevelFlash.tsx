import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LV_HEX } from './behaviourIcon';

/**
 * A full-screen flash in the new level's colour whenever the level goes UP: the one cue that reads
 * from the back of the room. Stronger as the level rises; level 7 flashes twice.
 */
export function LevelFlash({ level }: { level: number }) {
  const reduce = useReducedMotion();
  const prev = useRef(level);
  const [flash, setFlash] = useState<{ id: number; lv: number } | null>(null);
  useEffect(() => {
    if (level > prev.current && !reduce) setFlash({ id: Date.now(), lv: level });
    prev.current = level;
  }, [level, reduce]);
  const peak = flash ? 0.18 + flash.lv * 0.05 : 0;
  return (
    <AnimatePresence>
      {flash && (
        <motion.div key={flash.id} aria-hidden data-flash={flash.lv} className="pointer-events-none fixed inset-0 z-[45]"
          style={{ background: `radial-gradient(circle at 50% 50%, transparent 25%, ${LV_HEX[flash.lv - 1]} 100%)` }}
          initial={{ opacity: 0 }}
          animate={{ opacity: flash.lv >= 7 ? [0, peak, 0.1, peak, 0] : [0, peak, 0] }}
          transition={{ duration: flash.lv >= 7 ? 1.6 : 0.9, ease: 'easeOut' }}
          onAnimationComplete={() => setFlash(null)} />
      )}
    </AnimatePresence>
  );
}
