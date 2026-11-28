import { motion } from 'motion/react';
import { LEVELS } from '@/data/levels';
import { cn } from './cn';

const TIP = 18;   // px: how far each arrow's point reaches into the next one

/** an arrow (chevron) shape: notched on the left (except the first), pointed on the right (except the last) */
const arrow = (first: boolean, last: boolean) =>
  `polygon(0 0, ${last ? '100% 0, 100% 100%' : `calc(100% - ${TIP}px) 0, 100% 50%, calc(100% - ${TIP}px) 100%`}, 0 100%${first ? '' : `, ${TIP}px 50%`})`;

/**
 * The 7 threat levels as connected arrows, left to right. The current one is filled in its level
 * colour (the fill glides between arrows), reached ones are tinted, the next one is a lighter tint.
 */
export function ThreatLevelBar({ level, onSelect, size = 'md' }: { level: number; onSelect?: (n: number) => void; size?: 'md' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <ol id="ladder" className="flex" aria-label="the 7 threat levels">
      {LEVELS.map((l, i) => {
        const first = i === 0, last = i === LEVELS.length - 1;
        const state = l.n < level ? 'reached' : l.n === level ? 'current' : l.n === level + 1 ? 'next' : '';
        return (
          // arrows overlap by TIP - 4 px, so a thin gap shows the chevron between them
          <li key={l.n} className={cn('relative min-w-0 flex-1', state)} style={{ ['--c' as string]: `var(--lv${l.n})`, ['--fg' as string]: `var(--lv${l.n}-fg)`, marginLeft: first ? 0 : -(TIP - 4) }}>
            <button
              type="button"
              onClick={() => onSelect?.(l.n)}
              aria-current={state === 'current' ? 'step' : undefined}
              title={`${l.n} · ${l.name} · ${l.el}`}
              style={{ clipPath: arrow(first, last), paddingLeft: first ? 14 : TIP + 10, paddingRight: last ? 12 : TIP + 4 }}
              className={cn(
                'relative flex w-full flex-col items-center justify-center overflow-hidden text-center transition-colors duration-300',
                first && 'rounded-l-2xl', last && 'rounded-r-2xl',
                lg ? 'h-28 compact:h-20' : 'h-14 compact:h-11',
                state === 'reached' && 'bg-[color-mix(in_srgb,var(--c)_24%,var(--surface-2))]',
                state === 'next' && 'bg-[color-mix(in_srgb,var(--c)_12%,var(--surface-2))]',
                !state && 'bg-surface-2',
              )}
            >
              {state === 'current' && (
                <motion.span layoutId="level-current" className="absolute inset-0 bg-[var(--c)]" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />
              )}
              {/* the new level's number pops when it's reached (a cue that reads from far away) */}
              <motion.span key={state === 'current' ? `cur-${level}` : 'n'} initial={state === 'current' ? { scale: 1.7 } : false} animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 12 }}
                className={cn('relative font-extrabold tabular', lg ? 'text-6xl leading-none compact:text-5xl' : 'text-sm', state === 'current' ? 'text-[var(--fg)]' : 'text-ink')}>{l.n}</motion.span>
              <span className="sr-only">{l.name}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
