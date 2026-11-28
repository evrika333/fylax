import { ExternalLink } from 'lucide-react';
import type { SessionModel } from '@/core/session';
import { Logo } from '@/ui/Logo';
import { cn } from '@/ui/cn';

const CALL_LABEL: Record<string, string> = { idle: 'no call', armed: 'ready to ring', ringing: 'ringing', connected: 'on a call', ended: 'call ended' };

/** Brand, call status, live status, link to the bank view. */
export function TopBar({ session }: { session: SessionModel }) {
  const c = session.call;
  return (
    <header id="top" className="flex items-center gap-5 px-6 py-3 compact:py-2">
      <Logo />
      <span id="callchip" className={cn('chip ml-auto rounded-full px-3 py-1 text-sm font-bold', c.state, c.state === 'connected' ? 'bg-level text-level-fg' : 'bg-surface-2 text-muted', session.risk && session.risk.score < 0.3 && 'safe')}>
        {c.state === 'connected' ? '●' : '○'} {CALL_LABEL[c.state] || c.state}{c.caller_id && c.state !== 'idle' ? ' · ' + c.caller_id : ''}
      </span>
      <span id="live" className={cn('text-sm font-bold', session.online ? 'on text-ok' : 'bad text-danger')}>{session.online ? '● live' : '○ offline'}</span>
      <a href="/dashboard" target="_blank" rel="noopener" className="flex items-center gap-1 rounded-full border border-line px-3 py-1 text-sm font-semibold text-ink hover:bg-surface-2" title="the bank's view: every check, the risk model, API calls, transcript">bank view <ExternalLink className="h-3.5 w-3.5" /></a>
    </header>
  );
}
