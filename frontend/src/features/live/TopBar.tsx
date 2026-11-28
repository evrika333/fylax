import type { SessionModel } from '@/core/session';
import { Logo } from '@/ui/Logo';
import { cn } from '@/ui/cn';

const CALL_LABEL: Record<string, string> = { idle: 'no call', armed: 'ready to ring', ringing: 'ringing', connected: 'on a call', ended: 'call ended' };

/** The brand. (Call and live status are kept for screen readers only.) */
export function TopBar({ session }: { session: SessionModel }) {
  const c = session.call;
  return (
    <header id="top" className="flex items-center gap-5 px-6 py-3 compact:py-2">
      <Logo />
      {/* call and connection status stay available to screen readers (and the tests), not shown */}
      <span id="callchip" className={cn('sr-only chip', c.state)}>{CALL_LABEL[c.state] || c.state}{c.caller_id && c.state !== 'idle' ? ' · ' + c.caller_id : ''}</span>
      <span id="live" className="sr-only">{session.online ? '● live' : '○ offline'}</span>
    </header>
  );
}
