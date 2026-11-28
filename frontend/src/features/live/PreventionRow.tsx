import { AudioLines, BellRing, Eye, HeartHandshake, Pause, type LucideIcon } from 'lucide-react';
import { PREVENT } from '@/data/levels';
import type { PreventId } from '@/data/types';
import { firstName } from '@/core/format';
import type { SessionModel } from '@/core/session';
import { cn } from '@/ui/cn';

const ICON: Record<PreventId, LucideIcon> = { badge: Eye, warn: BellRing, hold: Pause, voice: AudioLines, guardian: HeartHandshake };

/** The prevention ladder: what Lemon does on the phone at each level, and what it did in this session. */
export function PreventionRow({ session }: { session: SessionModel }) {
  const { level, guardian, held } = session;
  return (
    <div className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 border-t border-line pt-4 compact:mt-3 compact:pt-3">
      <span className="text-xs font-bold uppercase leading-tight tracking-wider text-muted">Lemon steps in<br /><span className="font-semibold normal-case tracking-normal">on the phone</span></span>
      <ol id="prevent" className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-2" aria-label="what Lemon does on the phone at each level">
        {PREVENT.map((x) => {
          let st = session.prevent[x.id];
          let note = st?.note || x.s;
          if (x.id === 'badge') st = st || { status: 'on', note: '' };
          const g = guardian?.req;
          if (x.id === 'guardian' && g && guardian) {
            const nm = firstName(guardian.guardian.name);
            st = { status: g.status === 'pending' ? 'wait' : 'done', note: '' };
            note = g.status === 'pending' ? (g.calling ? `${nm} is calling him` : `waiting for ${nm}`) : `${nm}: ${{ approve: 'approved ✓', block: 'blocked + card frozen' }[g.status] || g.status}`;
          }
          if (x.id === 'hold' && held && st?.status !== 'wait') { st = { status: 'wait', note: '' }; note = "caller can't hear you"; }
          const cur = level >= x.from && level <= x.to;
          const past = level > x.to && !st && x.id !== 'badge';
          const lv = x.from === x.to ? `${x.from}` : `${x.from}-${x.to}`;
          const Icon = ICON[x.id];
          const mark = st?.status === 'wait' ? '● now' : st?.status === 'done' ? '✓' : st?.status === 'skip' ? 'skipped' : st?.status === 'on' && x.id !== 'badge' ? '✓' : '';
          return (
            <li key={x.id} title={`level ${lv}: ${x.s}`} style={{ ['--c' as string]: `var(--lv${x.to})` }}
              className={cn('relative flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors duration-500 compact:py-1.5', st && 's-' + st.status, cur && 'cur', past && 'past',
                st?.status === 'wait' ? 'border-[var(--c)] bg-[color-mix(in_srgb,var(--c)_16%,var(--surface))]' : cur ? 'border-[var(--c)]' : 'border-line', past && 'opacity-55')}>
              <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', st || cur ? 'bg-[var(--c)] text-white' : 'bg-surface-2 text-muted')}><Icon className="h-4 w-4" strokeWidth={2.4} /></span>
              <span className="min-w-0">
                <b className="flex items-center gap-1.5 text-sm font-bold whitespace-nowrap text-ink"><span className="pv-l text-xs text-muted tabular">{lv}</span><span className="truncate">{x.name}</span></b>
                <small className="block truncate text-xs text-muted compact:hidden">{note}</small>
              </span>
              {mark && <span className={cn('ml-auto shrink-0 text-xs font-bold', st?.status === 'wait' ? 'text-level-ink' : 'text-muted')}>{mark === '● now' ? <>●<span className="compact:hidden"> now</span></> : mark}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
