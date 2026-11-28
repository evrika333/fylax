import { useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Lock, MessageCircle, Phone as PhoneIcon } from 'lucide-react';
import bocIcon from '@/assets/boc-app-icon.png';
import { hhmm } from '@/core/format';
import { LEVEL } from '@/core/session';
import type { PhoneModel, Tone } from '@/core/phone/phoneModel';
import type { PreventionLadder } from '@/core/phone/guard';
import { useModel } from '@/stores/useModel';
import { LemonMark } from '@/ui/Logo';
import { NotificationBanner } from '@/ui/ios/Notification';
import { HomeIndicator, StatusBar } from '@/ui/ios/StatusBar';
import { cn } from '@/ui/cn';
import { BusyScreen } from './overlays/BusyScreen';
import { IncomingCall } from './overlays/IncomingCall';
import { Interstitial } from './overlays/Interstitial';
import { LemonOverlay } from './overlays/LemonOverlay';
import { Sheet } from './overlays/Sheet';
import { BankScreen } from './screens/BankScreen';
import { CallScreen } from './screens/CallScreen';
import { HomeScreen } from './screens/HomeScreen';
import { useCallTimer, useClock } from './hooks';
import { LemonApp } from './screens/LemonApp';
import { MessagesScreen } from './screens/MessagesScreen';
import { NewsScreen } from './screens/NewsScreen';
import { RecentsScreen } from './screens/RecentsScreen';

const NOTE_ICON = {
  lemon: <span className="grid h-full w-full place-items-center bg-white"><LemonMark className="h-8 w-8" /></span>,
  bank: <img src={bocIcon} alt="" className="h-full w-full" />,
  call: <span className="grid h-full w-full place-items-center bg-[#f5c400]"><PhoneIcon className="h-5 w-5 text-white" fill="white" strokeWidth={0} /></span>,
  msg: <span className="grid h-full w-full place-items-center bg-[#f5c400]"><MessageCircle className="h-5 w-5 text-white" fill="white" strokeWidth={0} /></span>,
};

/** The content of the simulated customer phone (goes inside a PhoneFrame). */
export function PhoneScreen({ phone, ladder }: { phone: PhoneModel; ladder: PreventionLadder }) {
  useModel(phone);
  const clock = useClock();
  const inCall = phone.inCall();
  const timer = useCallTimer(phone.callT0, inCall);
  const [flash, setFlash] = useState<{ kind: Exclude<Tone, ''>; n: number } | null>(null);
  useEffect(() => phone.on('ping', (kind) => setFlash((f) => ({ kind, n: (f?.n || 0) + 1 }))), [phone]);
  const L = LEVEL[phone.level];
  const lightApps = ['bank', 'lemon', 'messages', 'phone', 'news'].includes(phone.app) && !phone.overlay && !phone.interstitial && phone.call.state !== 'ringing';
  const tone = lightApps ? 'dark' : 'light';

  return (
    <div className="absolute inset-0" data-tier={phone.frameTier()}>
      <HomeScreen phone={phone} />
      <RecentsScreen phone={phone} />
      <CallScreen phone={phone} />
      <BankScreen phone={phone} />
      <LemonApp phone={phone} ladder={ladder} />
      <MessagesScreen phone={phone} />
      <NewsScreen phone={phone} />

      <StatusBar
        tone={tone}
        online={phone.online}
        time={<span id="sbTime">{hhmm(clock)}</span>}
        left={
          <span className="sb-left flex items-center gap-1.5">
            {inCall && phone.app !== 'call'
              ? <button type="button" id="phPill" onClick={() => phone.open('call')} className="sb-pill flex items-center gap-1 rounded-full bg-[#f5c400] px-2.5 py-0.5 text-[14px] text-white"><PhoneIcon className="h-3.5 w-3.5" fill="white" strokeWidth={0} /><span id="phPillT" className="tabular">{timer}</span></button>
              : <span id="sbTime" className="tabular">{hhmm(clock)}</span>}
            <button type="button" id="lemBadge" onClick={() => phone.open('lemon')} title={`Lemon · level ${phone.level} of 7 · ${L.name}${phone.locked ? ' · money actions locked' : ''}`}
              className={cn('lem-badge flex items-center gap-1 rounded-full py-0.5 pl-0.5 pr-1.5 text-[12px] font-bold transition-colors', (phone.level >= 4 || phone.locked) && 'hot')}
              style={{ background: phone.locked ? 'var(--lv7)' : `var(--lv${phone.level})`, color: phone.locked ? '#fff' : `var(--lv${phone.level}-fg)` }}>
              <span className="grid h-5 w-5 place-items-center rounded-full bg-white"><LemonMark className="h-4 w-4" /></span>
              <b className="tabular">{phone.locked ? <Lock className="h-3 w-3" strokeWidth={3} /> : phone.level}</b>
              <span className="sr-only">{phone.locked ? 'locked' : phone.level === 1 ? 'watching' : L.name}</span>
            </button>
          </span>
        }
        right={phone.device.screen_share ? <button type="button" id="sbShare" onClick={() => phone.openSheet('share')} className="sb-share rounded-full bg-[#ff3b30] px-2 py-0.5 text-[12px] font-bold text-white">● sharing</button> : null}
      />

      <div id="phNotes" className="ph-notes absolute inset-x-2.5 top-[52px] z-[51] flex flex-col gap-2">
        <AnimatePresence initial={false}>
          {phone.notes.map((n) => <NotificationBanner key={n.id} icon={NOTE_ICON[n.icon]} title={n.title} body={n.body} sub={n.sub} tone={n.kind} onClick={() => phone.dismissNote(n.id, true)} />)}
        </AnimatePresence>
      </div>

      <IncomingCall phone={phone} />
      <Interstitial phone={phone} />
      <LemonOverlay overlay={phone.overlay} />
      <Sheet phone={phone} />
      <BusyScreen phone={phone} />
      <HomeIndicator id="phHome" tone={tone} onClick={() => phone.goHome()} />

      {flash && <span key={flash.n} aria-hidden className={cn('pointer-events-none absolute inset-0 z-[54] rounded-[inherit] animate-[ping-ring_1s_ease-out_forwards]', `ping-${flash.kind}`)} />}
    </div>
  );
}
