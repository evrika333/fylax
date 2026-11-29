import { motion } from 'motion/react';
import { ArrowDown } from 'lucide-react';
import { LEVELS } from '@/data/levels';
import type { SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { Card } from '@/ui/Card';
import { cn } from '@/ui/cn';

const TIP = 22;   // px: how far each arrow's point reaches into the one above

/** an upward arrow: pointed at the top (except level 7), notched at the bottom (except level 1) */
const arrow = (bottom: boolean, top: boolean) =>
  `polygon(${top ? '0 0, 100% 0' : `0 ${TIP}px, 50% 0, 100% ${TIP}px`}, ${bottom ? '100% 100%, 0 100%' : `100% 100%, 50% calc(100% - ${TIP}px), 0 100%`})`;

/**
 * The 7 levels as a column of upward arrows, 1 at the bottom, 7 on top: escalation climbs.
 * The current level is filled in its colour (the fill glides between arrows), reached ones are
 * tinted; while the session is calming down, the level it's falling to gets a dashed green ring
 * and an arrow. (No CSS colour transitions here: those crashed headless Chrome with the theme tokens.)
 */
export function LevelColumn({ session }: { session: SessionModel }) {
  useModel(session);
  const level = session.level, target = session.target;
  const rows = [...LEVELS].reverse();
  return (
    <Card id="levelColumn" className="flex min-h-0 flex-col p-3 compact:p-2">
      <ol aria-label="the 7 threat levels, bottom to top" className="flex min-h-0 flex-1 flex-col">
        {rows.map((l, i) => {
          const top = i === 0, bottom = i === rows.length - 1;
          const state = l.n < level ? 'reached' : l.n === level ? 'current' : '';
          const falling = target < level && l.n === target;
          return (
            <li key={l.n} data-vlevel={l.n} data-state={state || 'none'} className="relative flex min-h-0 flex-1"
              style={{ ['--c' as string]: `var(--lv${l.n})`, ['--fg' as string]: `var(--lv${l.n}-fg)`, marginTop: top ? 0 : -(TIP - 5) }}>
              <div style={{ clipPath: arrow(bottom, top), paddingTop: top ? 6 : TIP + 2, paddingBottom: bottom ? 6 : TIP - 6 }}
                className={cn('relative flex w-full items-center justify-center gap-4 overflow-hidden',
                  top && 'rounded-t-2xl', bottom && 'rounded-b-2xl',
                  state === 'reached' ? 'bg-[color-mix(in_srgb,var(--c)_26%,var(--surface-2))]' : 'bg-surface-2')}>
                {state === 'current' && (
                  <motion.span layoutId="vlevel-current" className="absolute inset-0 bg-[var(--c)]" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />
                )}
                <motion.b key={state === 'current' ? `cur-${level}` : 'n'} initial={state === 'current' ? { scale: 1.6 } : false} animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 12 }}
                  className={cn('relative font-black leading-none tabular', state === 'current' ? 'text-6xl text-[var(--fg)] compact:text-5xl' : 'text-4xl text-ink compact:text-3xl')}>{l.n}</motion.b>
                <span className={cn('relative text-lg font-extrabold compact:text-base', state === 'current' ? 'text-[var(--fg)]' : 'text-muted')}>{l.name}</span>
              </div>
              {falling && (
                <span data-falling className="pointer-events-none absolute inset-x-2 inset-y-1 grid place-items-end rounded-2xl border-[3px] border-dashed border-[#2f9e44] pr-3">
                  <ArrowDown className="h-8 w-8 self-center text-[#2f9e44]" strokeWidth={3.2} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <span className="sr-only" aria-live="polite">level {level}{target < level ? `, calming down to ${target}` : ''}</span>
    </Card>
  );
}
