import { Activity, Network } from 'lucide-react';
import { logicFlag } from '@/core/logic';
import type { SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { Logo } from '@/ui/Logo';
import { cn } from '@/ui/cn';

function Tab({ on, id, label, icon: Icon, onClick }: { on: boolean; id: string; label: string; icon: typeof Activity; onClick: () => void }) {
  return (
    <button type="button" id={id} aria-pressed={on} onClick={onClick} title={`${label} (key L)`}
      className={cn('flex items-center gap-2 rounded-full px-5 py-2 text-lg font-bold compact:px-4 compact:py-1.5 compact:text-base',
        on ? 'bg-[#111] text-white' : 'text-muted')}>
      <Icon className="h-5 w-5" strokeWidth={2.6} />{label}
    </button>
  );
}

const CALL_LABEL: Record<string, string> = { idle: 'no call', armed: 'ready to ring', ringing: 'ringing', connected: 'on a call', ended: 'call ended' };

// no colour transitions on these: transitioning colours tied to the level's theme tokens crashed headless Chrome's renderer
/** The brand, and the switch between the live view and the Logic map. (Call and live status are kept for screen readers only.) */
export function TopBar({ session }: { session: SessionModel }) {
  useModel(logicFlag);
  const c = session.call;
  return (
    <header id="top" className="flex items-center gap-5 px-6 py-3 compact:py-2">
      <Logo />
      {/* call and connection status stay available to screen readers (and the tests), not shown */}
      <span id="callchip" className={cn('sr-only chip', c.state)}>{CALL_LABEL[c.state] || c.state}{c.caller_id && c.state !== 'idle' ? ' · ' + c.caller_id : ''}</span>
      <span id="live" className="sr-only">{session.online ? '● live' : '○ offline'}</span>
      <nav aria-label="view" className="ml-auto flex items-center gap-1 rounded-full bg-[rgb(127_127_127/0.16)] p-1">
        <Tab on={!logicFlag.enabled} id="tabLive" label="Live" icon={Activity} onClick={() => logicFlag.set(false)} />
        <Tab on={logicFlag.enabled} id="tabLogic" label="Logic" icon={Network} onClick={() => logicFlag.set(true)} />
      </nav>
    </header>
  );
}
