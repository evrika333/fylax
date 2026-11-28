import type { ReactNode } from 'react';
import { cn } from '../cn';

/** iOS status bar: time (or a slot that replaces it, e.g. the green call pill) left, signal + battery right. */
export function StatusBar({ time, left, right, tone = 'light', online = true }: { time: ReactNode; left?: ReactNode; right?: ReactNode; tone?: 'light' | 'dark'; online?: boolean }) {
  const c = tone === 'light' ? 'text-white' : 'text-[#111]';
  return (
    <div className={cn('ph-status absolute inset-x-0 top-0 z-[50] flex h-[54px] items-center justify-between px-8 pt-1.5 text-[16px] font-semibold', c)}>
      <span className="flex min-w-[96px] items-center gap-1.5">{left ?? <span className="tabular">{time}</span>}</span>
      <span className="flex min-w-[96px] items-center justify-end gap-1.5">
        {right}
        <span id="sbNet" className={cn('sb-net flex items-end gap-[2px]', !online && 'off opacity-35')} title="connection to the Lemon server" aria-label={online ? 'online' : 'offline'}>
          {[5, 7, 9, 11].map((h) => <i key={h} className="block w-[3px] rounded-sm bg-current" style={{ height: h }} />)}
        </span>
        <span className="relative ml-0.5 h-[12px] w-[25px] rounded-[4px] border-[1.5px] border-current opacity-90" aria-hidden><i className="absolute inset-[1.5px] right-[5px] rounded-[2px] bg-current" /><i className="absolute -right-[3.5px] top-[3px] h-[4px] w-[2px] rounded-r bg-current" /></span>
      </span>
    </div>
  );
}

/** the home indicator bar; as a button it goes back to the home screen */
export function HomeIndicator({ onClick, tone = 'light', id }: { onClick?: () => void; tone?: 'light' | 'dark'; id?: string }) {
  return (
    <button type="button" id={id} onClick={onClick} aria-label="home" className="absolute bottom-0 left-1/2 z-[52] h-[30px] w-[180px] -translate-x-1/2">
      <span className={cn('mx-auto block h-[5px] w-[134px] rounded-full', tone === 'light' ? 'bg-white/85' : 'bg-black/80')} />
    </button>
  );
}

/** the home-screen wallpaper (abstract, dark) */
export function Wallpaper() {
  return <div aria-hidden className="absolute inset-0 bg-[radial-gradient(120%_70%_at_20%_0%,#3b4a8a_0%,transparent_60%),radial-gradient(90%_60%_at_100%_100%,#7a2e6b_0%,transparent_55%),linear-gradient(180deg,#141a33,#0b0d16)]" />;
}
