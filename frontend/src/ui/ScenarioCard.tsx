import { Play } from 'lucide-react';
import { cn } from './cn';

/** A playable scam scenario: target level, name, one-line description, step count, play. */
export function ScenarioCard({ id, name, blurb, steps, topLevel, onPlay }: {
  id: string; name: string; blurb: string; steps: number; topLevel: number; onPlay: () => void;
}) {
  return (
    <button
      type="button"
      data-scn={id}
      onClick={onPlay}
      className="scn-item group grid grid-cols-[3rem_1fr_auto] items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-card"
      style={{ ['--c' as string]: `var(--lv${topLevel})`, ['--fg' as string]: `var(--lv${topLevel}-fg)` }}
    >
      <span className="flex h-12 w-12 flex-col items-center justify-center rounded-xl bg-[var(--c)] text-[var(--fg)]">
        <span className="text-[0.6rem] font-bold uppercase leading-none opacity-85">to</span>
        <span className="text-xl font-extrabold leading-none tabular">{topLevel}</span>
      </span>
      <span className="min-w-0">
        <b className="block truncate text-[0.95rem] font-bold text-ink">{name}</b>
        <span className="line-clamp-2 text-sm leading-snug text-muted">{blurb}</span>
      </span>
      <span className="flex flex-col items-center gap-1">
        <span className={cn('grid h-10 w-10 place-items-center rounded-full bg-lemon text-lemon-ink transition-transform duration-200 group-hover:scale-110')}>
          <Play className="h-4 w-4 translate-x-px" fill="currentColor" />
        </span>
        <span className="text-[0.7rem] font-semibold text-muted tabular">{steps} steps</span>
      </span>
    </button>
  );
}
