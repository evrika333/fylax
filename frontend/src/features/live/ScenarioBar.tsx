import { Pause, Play, SkipForward, Square, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { ScenarioPlayer } from '@/core/scenarioPlayer';
import type { SessionModel } from '@/core/session';
import { cn } from '@/ui/cn';

/** The narration line of a playing scenario, on every open screen (controls on the screen that plays it). */
export function ScenarioBar({ session, player }: { session: SessionModel; player: ScenarioPlayer }) {
  const n = session.narration;
  const pct = n?.of ? Math.round((n.step / n.of) * 100) : 0;
  const mine = player.active;
  const icon = 'grid h-8 w-8 place-items-center rounded-full hover:bg-black/8 text-ink';
  return (
    <div id="scnBar" hidden={!n} className="scn-bar relative mx-4 mb-2 overflow-hidden rounded-2xl border border-[color-mix(in_srgb,var(--c)_45%,transparent)] bg-[color-mix(in_srgb,var(--c)_12%,var(--surface))] px-4 py-2.5 compact:mb-1 compact:py-1.5" style={{ ['--c' as string]: `var(--lv${n?.lv || 1})` }}>
      {n && (
        <div className="flex items-center gap-3">
          <span className="shrink-0 text-sm font-extrabold text-ink">{n.done ? '✓' : '▶'} {n.scenario}</span>
          <span className="sb-s shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs font-bold text-muted tabular">{n.step ? `step ${n.step}/${n.of}` : 'starting'}</span>
          <span className="min-w-0 flex-1 truncate text-[0.95rem] text-ink">{n.note}{player.waiting && <em className="ml-1 text-muted"> · waiting for the phone (Lemon is asking the customer)</em>}</span>
          {mine ? (
            <span className="flex shrink-0 items-center gap-0.5">
              <button type="button" data-p className={icon} onClick={() => player.togglePause()} aria-label={player.paused ? 'play' : 'pause'}>{player.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}</button>
              <button type="button" data-n className={icon} onClick={() => player.next()} aria-label="next step"><SkipForward className="h-4 w-4" /></button>
              <button type="button" data-s className={icon} onClick={() => { player.stop(); session.narration = null; session.emit('change', undefined); }} aria-label="stop"><Square className="h-4 w-4" /></button>
            </span>
          ) : (
            <button type="button" data-x className={cn(icon, 'shrink-0')} onClick={() => { session.narration = null; session.emit('change', undefined); }} aria-label="hide"><X className="h-4 w-4" /></button>
          )}
        </div>
      )}
      <motion.i className="sb-bar absolute bottom-0 left-0 h-[3px] bg-[var(--c)]" animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 90, damping: 20 }} />
    </div>
  );
}
