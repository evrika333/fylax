/** Small clock hooks shared by the simulated phone's screens (status bar, home screen, call screen). */
import { useEffect, useState } from 'react';
import { mmss } from '@/core/format';

/** The current time, refreshed every 5 s (enough for an hh:mm clock). */
export function useClock(): Date {
  const [d, setD] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setD(new Date()), 5000); return () => clearInterval(t); }, []);
  return d;
}

/** mm:ss since `t0`, re-rendering twice a second while `on`. */
export function useCallTimer(t0: number, on: boolean): string {
  const [, tick] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, [on]);
  // reading the clock during render is the point: the interval above re-renders, this shows the time
  // oxlint-disable-next-line react/purity
  return mmss(Date.now() - t0);
}
