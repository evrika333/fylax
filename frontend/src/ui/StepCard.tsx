import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn';

/** A numbered "do this now" step with an optional action. */
export function StepCard({ n, title, sub, action, done, top, index = 0 }: {
  n: number; title: string; sub?: string; action?: ReactNode; done?: boolean; top?: boolean; index?: number;
}) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 30, delay: index * 0.07 }}
      className={cn('act grid grid-cols-[2.25rem_1fr_auto] items-center gap-x-3 gap-y-0.5 rounded-2xl p-3', top ? 'top bg-surface-2' : '', done && 'done opacity-70')}
    >
      <span className={cn('grid h-9 w-9 place-items-center rounded-full text-base font-extrabold tabular', done ? 'bg-ok text-white' : top ? 'bg-level text-white' : 'bg-surface-2 text-ink')}>
        {done ? <Check className="h-5 w-5" strokeWidth={3} /> : n}
      </span>
      <b className="text-[1.02rem] leading-snug font-bold text-ink">{title}</b>
      <span className="row-span-2 self-center">{action}</span>
      {sub && <span className="col-start-2 text-sm leading-snug text-muted">{sub}</span>}
    </motion.div>
  );
}
