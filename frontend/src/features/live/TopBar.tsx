import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { hhmm } from '@/core/format';
import type { SessionModel } from '@/core/session';
import { Badge } from '@/ui/Badge';
import { Logo } from '@/ui/Logo';
import { cn } from '@/ui/cn';

const CALL_LABEL: Record<string, string> = { idle: 'no call', armed: 'ready to ring', ringing: 'ringing', connected: 'on a call', ended: 'call ended' };

/** Brand, the one-line pitch, call status, data source (real BoC sandbox vs mock), live status. */
export function TopBar({ session }: { session: SessionModel }) {
  const [now, setNow] = useState(hhmm());
  useEffect(() => { const t = setInterval(() => setNow(hhmm()), 1000); return () => clearInterval(t); }, []);
  const c = session.call, real = session.boc.mode === 'real';
  return (
    <header id="top" className="flex items-center gap-5 px-6 py-3 compact:py-2">
      <Logo />
      <p className="hidden truncate text-[0.95rem] text-muted lg:block" title="Scammers and security teams are stuck in an endless race: every new trick gets a new defence. Lemon ends the race: whatever the scam is, it leaves an anomaly in behaviour, and Lemon steps in level by level.">
        Every scam leaves a behaviour anomaly. <span className="font-semibold text-ink">Lemon steps in, level by level.</span>
      </p>
      <span id="callchip" className={cn('chip ml-auto rounded-full px-3 py-1 text-sm font-bold', c.state, c.state === 'connected' ? 'bg-level text-white' : 'bg-surface-2 text-muted', session.risk && session.risk.score < 0.3 && 'safe')}>
        {c.state === 'connected' ? '●' : '○'} {CALL_LABEL[c.state] || c.state}{c.caller_id && c.state !== 'idle' ? ' · ' + c.caller_id : ''}
      </span>
      <span id="bocStat" className="flex items-center gap-2 text-sm text-muted" onClick={(e) => { if ((e.target as HTMLElement).tagName !== 'A') session.send({ op: 'boc_probe' }); }}>
        Bank of Cyprus API {real ? <Badge tone="real">real sandbox</Badge> : <Badge tone="mock">mock data</Badge>}
        {session.boc.mode === 'real-pending' && <a href="/boc/connect" target="_blank" rel="noopener" className="font-semibold text-ink underline">connect</a>}
        {real && <a href="/boc/connect" target="_blank" rel="noopener" className="text-xs underline" title="new sandbox subscription: resets its request cap (login 999999 / 112233)">renew</a>}
      </span>
      <span id="live" className={cn('text-sm font-bold', session.online ? 'on text-ok' : 'bad text-danger')}>{session.online ? '● live' : '○ offline'}</span>
      <span className="text-sm text-muted tabular">{now}</span>
      <a href="/dashboard" target="_blank" rel="noopener" className="flex items-center gap-1 rounded-full border border-line px-3 py-1 text-sm font-semibold text-ink hover:bg-surface-2" title="the bank's view: every check, the risk model, API calls, transcript">bank view <ExternalLink className="h-3.5 w-3.5" /></a>
    </header>
  );
}
