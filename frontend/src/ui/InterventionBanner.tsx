import { motion, AnimatePresence } from 'motion/react';
import { BellRing, Eye, HeartHandshake, Lock, Pause, AudioLines } from 'lucide-react';
import { cn } from './cn';

export type InterventionKind = 'badge' | 'warn' | 'hold' | 'voice' | 'guardian' | 'locked';
const ICON = { badge: Eye, warn: BellRing, hold: Pause, voice: AudioLines, guardian: HeartHandshake, locked: Lock };

/**
 * What Lemon is doing right now (badge → warning → hold → voice check → guardian / lock), in the
 * level colour. Animates when the intervention changes.
 */
export function InterventionBanner({ kind, title, note, className }: { kind: InterventionKind; title: string; note?: string; className?: string }) {
  const Icon = ICON[kind];
  const calm = kind === 'badge';
  return (
    <div className={cn('relative overflow-hidden', className)} aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={kind + title}
          initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -18, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className={cn('flex items-center gap-3 rounded-2xl px-4 py-3 compact:py-2', calm ? 'bg-surface-2' : 'bg-level text-white')}
        >
          <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', calm ? 'bg-surface text-level-ink' : 'bg-white/18')}>
            <Icon className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-bold uppercase tracking-wider opacity-80">Lemon is</span>
            <span className="block truncate text-lg font-extrabold leading-tight tracking-[-0.01em]">{title}</span>
            {note && <span className={cn('block truncate text-sm', calm ? 'text-muted' : 'text-white/85')}>{note}</span>}
          </span>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
