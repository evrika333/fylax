import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Landmark, Mic, MicOff, PhoneOff, ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react';
import { mmss } from '@/core/format';
import type { PhoneModel } from '@/core/phone/phoneModel';
import { LemonMark } from '@/ui/Logo';
import { cn } from '@/ui/cn';
import { AppScreen } from './AppScreen';

export function useCallTimer(t0: number, on: boolean): string {
  const [, tick] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, [on]);
  return mmss(Date.now() - t0);
}

/** The in-call screen: caller, timer, Lemon's verdict on the call, mute / bank app / Lemon, hang up. */
export function CallScreen({ phone }: { phone: PhoneModel }) {
  const c = phone.call, b = phone.banner, inCall = phone.inCall();
  const timer = useCallTimer(phone.callT0, inCall);
  const verified = b?.kind === 'verified';
  const rb = 'rb flex flex-col items-center gap-1.5 text-[12px] text-white/85';
  const circle = 'grid h-[68px] w-[68px] place-items-center rounded-full bg-white/14 backdrop-blur';
  return (
    <AppScreen id="call" active={phone.app === 'call'} className="items-center bg-[linear-gradient(180deg,#26334f,#0d1220_70%)] px-6 text-white">
      <div className="cl-top mt-6 flex flex-col items-center gap-1">
        <div id="clAv" className="cl-av grid h-[84px] w-[84px] place-items-center rounded-full bg-white/16 text-[26px] font-semibold">{c.contact ? 'BoC' : '?'}</div>
        <div id="clNum" className="cl-num mt-2 text-[30px] font-normal tabular">{c.caller_id || ''}</div>
        <div id="clContact" className="cl-contact text-[15px] text-white/65">{c.contact || 'unknown · άγνωστος'}</div>
        <div id="clTimer" className="cl-timer text-[17px] text-white/80 tabular">{inCall ? timer : '00:00'}</div>
      </div>
      <div id="clFy" className={cn('cl-fy mt-5 flex w-full items-start gap-3 rounded-[20px] p-3.5 text-[14px] leading-snug', b ? b.kind : 'checking',
        !b ? 'bg-white/10' : verified ? 'bg-[#34c759]/22 ring-1 ring-[#34c759]/60' : 'bg-[#ff3b30]/26 ring-1 ring-[#ff3b30]/70')}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-white">
          {b ? (verified ? <ShieldCheck className="h-5 w-5 text-[#1f8f46]" /> : <ShieldAlert className="h-5 w-5 text-[#d70015]" />) : <LemonMark className="h-7 w-7 animate-pulse" />}
        </span>
        {b ? (
          <span><b className="block font-semibold">{b.el}</b><span className="block text-white/85">{b.en}</span>
            <span className="block text-[12px] text-white/60">{verified ? `agent: ${b.agent} · ` : ''}checked with the bank's own call registry, not the caller ID</span></span>
        ) : <span><b>Lemon</b> is checking this call with the bank…</span>}
      </div>
      <div id="clNudge" hidden={!phone.nudge} className="cl-nudge mt-2.5 w-full rounded-[16px] bg-[#ff9f0a]/22 p-3 text-[14px] ring-1 ring-[#ff9f0a]/60">
        {phone.nudge && <>{phone.nudge.el}<span className="block text-white/75">{phone.nudge.en}</span></>}
      </div>
      <div className="cl-meter mt-4 h-1.5 w-40 overflow-hidden rounded-full bg-white/12"><motion.i id="clLvl" className="block h-full rounded-full bg-[#34c759]" animate={{ width: `${Math.round(phone.micLevel * 100)}%` }} transition={{ duration: 0.1 }} /></div>
      <div id="clAudio" className="cl-audio mt-2 h-6 text-center text-[13px] text-white/60">
        {phone.needsAudioTap ? <button type="button" id="clResume" onClick={() => void phone.resumeAudio()} className="inline-flex items-center gap-1.5 rounded-full bg-white/16 px-3 py-1 text-white"><Volume2 className="h-4 w-4" /> tap for call audio</button> : phone.audioStatus}
      </div>
      <div className="cl-btns mt-auto mb-8 grid w-full grid-cols-3 gap-6 px-2">
        <button type="button" id="clMute" onClick={() => phone.toggleMute()} className={cn(rb, phone.muted && 'on')}><span className={cn(circle, phone.muted && 'bg-white text-[#111]')}>{phone.muted ? <MicOff className="h-7 w-7" /> : <Mic className="h-7 w-7" />}</span><span>{phone.muted ? 'unmute' : 'mute'}</span></button>
        <button type="button" data-open="bank" onClick={() => phone.open('bank')} className={rb}><span className={circle}><Landmark className="h-7 w-7" /></span><span>BoC app</span></button>
        <button type="button" data-open="lemon" onClick={() => phone.open('lemon')} className={cn(rb, 'rb-lemon')}><span className={cn(circle, 'bg-white')}><LemonMark className="h-10 w-10" /></span><span>Lemon</span></button>
      </div>
      <button type="button" id="clHang" onClick={() => phone.hangup()} aria-label="hang up" className="rb red end mb-10 grid h-[72px] w-[72px] place-items-center rounded-full bg-[#ff3b30] shadow-[0_8px_24px_rgb(255_59_48/0.45)] active:scale-95"><PhoneOff className="h-8 w-8" /></button>
      <div id="clConsent" className="cl-consent mb-4 min-h-5 text-center text-[12px] text-white/60">{phone.consent && <><LemonMark className="mr-1 inline h-4 w-4 align-[-3px]" />{phone.consent.el} · {phone.consent.en}</>}</div>
    </AppScreen>
  );
}
