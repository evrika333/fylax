import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { hhmm } from '@/core/format';
import { LEVEL } from '@/core/session';
import type { PhoneModel } from '@/core/phone/phoneModel';
import { AppIcon } from '@/ui/ios/AppIcon';
import { Wallpaper } from '@/ui/ios/StatusBar';
import { LemonMark } from '@/ui/Logo';
import { cn } from '@/ui/cn';
import { AppScreen } from './AppScreen';

export function useClock(): Date {
  const [d, setD] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setD(new Date()), 5000); return () => clearInterval(t); }, []);
  return d;
}

/** Home screen: clock, the Lemon widget (protection status), app icons. */
export function HomeScreen({ phone }: { phone: PhoneModel }) {
  const d = useClock();
  const inCall = phone.inCall(), b = phone.banner, c = phone.call;
  let txt = 'no call · nothing to check', tone: '' | 'ok' | 'bad' = '';
  if (c.state === 'ringing') txt = `incoming call from ${c.caller_id}…`;
  if (inCall) { txt = b ? `on a call · ${b.en}` : 'on a call · checking…'; if (b) tone = b.kind === 'verified' ? 'ok' : 'bad'; }
  if (phone.level > 1 || phone.locked) { txt = `level ${phone.level} of 7 · ${LEVEL[phone.level]?.name || ''}${phone.locked ? ' · money locked' : ''}`; tone = 'bad'; }
  const unread = phone.unreadThreads();
  return (
    <AppScreen id="home" active={phone.app === 'home'} className="px-6">
      <Wallpaper />
      <div className="hm-clock relative mt-6 text-center text-white">
        <div id="hmDate" className="text-[19px] font-medium opacity-90">{d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div id="hmTime" className="text-[88px] font-semibold leading-none tracking-[-0.04em] tabular">{hhmm(d)}</div>
      </div>
      <button type="button" data-open="lemon" onClick={() => phone.open('lemon')}
        className={cn('hm-widget relative mt-7 flex items-center gap-3 rounded-[24px] bg-white/14 p-3.5 text-left text-white backdrop-blur-xl transition-colors', tone === 'bad' && 'bg-[#ff3b30]/30 ring-2 ring-[#ff3b30]/70', tone === 'ok' && 'ring-2 ring-[#34c759]/60')}>
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-white"><LemonMark className="h-9 w-9" /></span>
        <span className="min-w-0 text-[14px] leading-snug">
          <b className="font-semibold">Lemon</b> <span className="text-[#5ee089]"><ShieldCheck className="inline h-3.5 w-3.5 align-[-2px]" /> protection on</span><br />
          <span id="hmFy" className="opacity-90">{txt}</span>
        </span>
      </button>
      <div className="hm-grid relative mt-8 grid grid-cols-4 gap-y-6">
        <AppIcon kind="phone" label="Phone" dataOpen="phone" badgeId="phBadge" badge={phone.missed || null} onClick={() => phone.open('phone')} />
        <AppIcon kind="messages" label="Messages" dataOpen="messages" badgeId="msgBadge" badge={unread || null} onClick={() => phone.open('messages')} />
        <AppIcon kind="bank" label="BoC" dataOpen="bank" onClick={() => phone.open('bank')} />
        <AppIcon kind="lemon" label="Lemon" dataOpen="lemon" badgeId="fyBadge" badge={phone.unseenAlerts ? (phone.unseenAlerts > 9 ? '9+' : phone.unseenAlerts) : null} onClick={() => phone.open('lemon')} />
        {phone.device.remote_app && <AppIcon kind="remote" label="RemoteDesk" id="icRemote" onClick={() => phone.openSheet('remote')} />}
      </div>
      <p className="hm-hint relative mt-auto mb-12 text-center text-[13px] leading-snug text-white/70">to call this phone, open<br /><b id="hmUrl" className="text-white">{location.host}/call</b><br />on another phone</p>
    </AppScreen>
  );
}
