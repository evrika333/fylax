import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/ui/cn';

/** One app's screen inside the simulated phone. Only the active one is shown (it slides in). */
export function AppScreen({ id, active, className, children }: { id: string; active: boolean; className?: string; children: ReactNode }) {
  return (
    <section data-app={id} className={cn('app absolute inset-0 flex flex-col overflow-hidden', id, active ? 'on animate-[app-in_.32s_var(--ease-out)]' : 'hidden')}>
      <div className={cn('flex min-h-0 flex-1 flex-col pt-[54px]', className)}>{children}</div>
    </section>
  );
}

/** iOS navigation bar: back chevron, centred title, optional right slot. */
export function NavBar({ title, onBack, right, backId, tone = 'light' }: { title: ReactNode; onBack: () => void; right?: ReactNode; backId?: string; tone?: 'light' | 'dark' }) {
  return (
    <header className={cn('ah grid grid-cols-[72px_1fr_72px] items-center px-2 pb-2', tone === 'dark' ? 'text-white' : 'text-[#111]')}>
      <button type="button" id={backId} onClick={onBack} className="back flex items-center text-[17px] text-[#0a84ff]" aria-label="back"><ChevronLeft className="h-7 w-7" strokeWidth={2.4} /></button>
      <b className="truncate text-center text-[17px] font-semibold">{title}</b>
      <span className="flex justify-end pr-2">{right}</span>
    </header>
  );
}
