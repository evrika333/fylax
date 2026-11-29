import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Landmark, ShieldCheck, X } from 'lucide-react';
import { PATTERNS } from '@/data/levels';
import type { SessionModel } from '@/core/session';
import type { SnatchView } from '@/core/snatch/snatchModel';
import { useModel } from '@/stores/useModel';
import { LemonMark } from '@/ui/Logo';
import { LV_HEX, behaviourIcon, isMarked } from '@/ui/behaviourIcon';

/**
 * The payoff frame, shown once the story is over (level 7 and the guardian has answered). No
 * sentences, it runs on a big board: the bank on its own loses the money (−€200), Lemon keeps it
 * (€200 + shield), and below, every behaviour Lemon saw lights up in order in its level's colour.
 * A click or a reset closes it.
 */
export function StoryEnding({ session }: { session: SessionModel }) {
  useModel(session);
  const [mirrorDone, setMirrorDone] = useState<{ amount: number } | null>(null);
  const [closed, setClosed] = useState(false);
  /** once shown, the frame stays until a click or a reset (a guardian approve lets the level calm down right after) */
  const [latched, setLatched] = useState(false);
  useEffect(() => session.on('mirror', (st) => {
    const b = (st as SnatchView).blocked;
    setMirrorDone(b && b.stage !== 'blocked' ? { amount: b.amount } : null);
    if (b && b.stage !== 'blocked' && session.level >= 7) setLatched(true);
  }), [session]);
  useEffect(() => session.on('reset', () => { setMirrorDone(null); setClosed(false); setLatched(false); }), [session]);
  // latch from the session's own events (not from render): level 7 + the guardian's answer, or the phone's blocked screen done
  useEffect(() => session.on('change', () => {
    const st = String(session.guardian?.req?.status || '');
    if (session.level >= 7 && (st === 'block' || st === 'approve')) setLatched(true);
  }), [session]);

  const answered = ['block', 'approve'].includes(String(session.guardian?.req?.status || ''));
  const ready = session.level >= 7 && (answered || !!mirrorDone);
  const show = !closed && (ready || latched);
  const amount = mirrorDone?.amount ?? session.guardian?.req?.amount ?? session.lastAmount() ?? 200;
  const steps = PATTERNS.filter((p) => session.seen.has(p.id) && isMarked(p.id)).sort((a, b) => session.seen.get(a.id)!.rel - session.seen.get(b.id)!.rel);
  const money = '€' + Math.round(amount).toLocaleString('en-GB');

  return (
    <AnimatePresence>
      {show && (
        <motion.button type="button" id="ending" onClick={() => setClosed(true)} aria-label="story summary, click to close"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-[5vh] rounded-card bg-[rgb(8_8_10/0.9)] p-8 text-white backdrop-blur-md">
          <div className="grid w-full max-w-[1100px] grid-cols-2 gap-6">
            {/* the bank on its own: the money is gone */}
            <motion.div initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.2 }}
              className="flex flex-col items-center gap-4 rounded-[28px] bg-white/6 p-8 ring-2 ring-white/10">
              <span className="relative grid h-24 w-24 place-items-center rounded-3xl bg-white/10 compact:h-18 compact:w-18">
                <Landmark className="h-14 w-14 compact:h-10 compact:w-10" />
              </span>
              <b className="flex items-center gap-3 text-8xl font-black tracking-[-0.04em] text-[#ff6b6b] tabular compact:text-6xl">−{money}</b>
              <X className="h-14 w-14 text-[#ff6b6b]" strokeWidth={3} />
              <span className="sr-only">without Lemon: sent, lost</span>
            </motion.div>
            {/* with Lemon: kept */}
            <motion.div initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.45 }}
              className="flex flex-col items-center gap-4 rounded-[28px] bg-[#f5d000]/12 p-8 ring-4 ring-[#f5d000]">
              <span className="grid h-24 w-24 place-items-center rounded-3xl bg-white compact:h-18 compact:w-18"><LemonMark className="h-20 w-20 compact:h-14 compact:w-14" /></span>
              <b className="text-8xl font-black tracking-[-0.04em] text-[#ffe066] tabular compact:text-6xl">{money}</b>
              <ShieldCheck className="h-14 w-14 text-[#ffe066]" strokeWidth={2.6} />
              <span className="sr-only">with Lemon: kept</span>
            </motion.div>
          </div>
          {/* what Lemon saw, in order */}
          <ol className="flex flex-wrap items-center justify-center gap-3">
            {steps.map((p, i) => {
              const Icon = behaviourIcon(p.id);
              return (
                <motion.li key={p.id} data-step={p.id} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.9 + i * 0.22, type: 'spring', stiffness: 380, damping: 16 }}
                  className="grid h-16 w-16 place-items-center rounded-full text-white shadow-lg compact:h-12 compact:w-12" style={{ background: LV_HEX[p.level - 1] }}>
                  <Icon className="h-8 w-8 compact:h-6 compact:w-6" strokeWidth={2.4} /><span className="sr-only">{p.label}</span>
                </motion.li>
              );
            })}
          </ol>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
