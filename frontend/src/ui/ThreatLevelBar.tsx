import { motion } from 'motion/react';
import { LEVELS } from '@/data/levels';
import { cn } from './cn';

/**
 * The 7 threat levels as one row of segments. The current one is filled in its level colour (the
 * highlight glides between segments), reached ones are tinted, the next one is outlined.
 */
export function ThreatLevelBar({ level, onSelect, size = 'md' }: { level: number; onSelect?: (n: number) => void; size?: 'md' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <ol id="ladder" className={cn('grid grid-cols-[repeat(7,minmax(0,1fr))]', lg ? 'gap-2.5' : 'gap-1.5')} aria-label="the 7 threat levels">
      {LEVELS.map((l) => {
        const state = l.n < level ? 'reached' : l.n === level ? 'current' : l.n === level + 1 ? 'next' : '';
        return (
          <li key={l.n} className={cn('relative', state)} style={{ ['--c' as string]: `var(--lv${l.n})` }}>
            <button
              type="button"
              onClick={() => onSelect?.(l.n)}
              aria-current={state === 'current' ? 'step' : undefined}
              title={`${l.n} · ${l.name} · ${l.el}`}
              className={cn(
                'relative flex w-full flex-col items-start overflow-hidden rounded-xl px-2.5 text-left transition-colors duration-300',
                lg ? 'h-28 justify-end rounded-2xl px-3 pb-3 compact:h-20 compact:pb-2' : 'h-14 justify-end pb-2 compact:h-11 compact:pb-1.5',
                state === 'reached' && 'bg-[color-mix(in_srgb,var(--c)_22%,transparent)]',
                state === 'next' && 'outline-2 -outline-offset-2 outline-dashed outline-[color-mix(in_srgb,var(--c)_60%,transparent)]',
                !state && 'bg-surface-2',
              )}
            >
              {state === 'current' && (
                <motion.span layoutId="level-current" className="absolute inset-0 rounded-[inherit] bg-[var(--c)] shadow-[0_6px_20px_-6px_var(--c)]" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />
              )}
              <span className={cn('relative font-extrabold tabular', lg ? 'text-4xl leading-none compact:text-3xl' : 'text-sm', state === 'current' ? 'text-white' : 'text-ink')}>{l.n}</span>
              <span className={cn('relative w-full truncate font-semibold', lg ? 'mt-1 text-[0.85rem] compact:text-xs' : 'text-xs', state === 'current' ? 'text-white/95' : 'text-muted')}>{l.name}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
