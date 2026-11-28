import { Phone, PhoneOff } from 'lucide-react';
import type { PhoneModel } from '@/core/phone/phoneModel';
import { LemonMark } from '@/ui/Logo';
import { Wallpaper } from '@/ui/ios/StatusBar';

/** Incoming call: number, pulsing rings, decline / answer. */
export function IncomingCall({ phone }: { phone: PhoneModel }) {
  const c = phone.call, on = c.state === 'ringing';
  return (
    <section id="phRing" hidden={!on} className="ph-ring absolute inset-0 z-[45] flex flex-col items-center px-8 pt-[110px] text-white animate-[app-in_.35s_var(--ease-out)]">
      <Wallpaper />
      <div className="absolute inset-0 bg-black/35 backdrop-blur-md" />
      <div className="rg-k relative text-[15px] text-white/70">incoming call · εισερχόμενη κλήση</div>
      <div id="rgNum" className="rg-num relative mt-2 text-[40px] font-normal tabular">{c.caller_id}</div>
      <div id="rgContact" className="rg-contact relative text-[16px] text-white/70">{c.contact || 'unknown · άγνωστος'}</div>
      <div className="rg-pulse relative mt-16 grid h-40 w-40 place-items-center" aria-hidden>
        {[0, 1, 2].map((i) => <span key={i} className="absolute inset-0 rounded-full border-2 border-white/40 animate-[ring-wave_2.2s_ease-out_infinite]" style={{ animationDelay: `${i * 0.7}s` }} />)}
        <span className="grid h-20 w-20 place-items-center rounded-full bg-white/18 text-[26px] font-semibold animate-[ring-shake_1.1s_ease-in-out_infinite]">{c.contact ? 'BoC' : '?'}</span>
      </div>
      <div className="rg-fy relative mt-10 flex items-center gap-2 rounded-full bg-white/14 px-3.5 py-2 text-[13px]"><LemonMark className="h-5 w-5" /> Lemon checks with the bank when you answer</div>
      <div className="rg-btns relative mt-auto mb-24 grid w-full grid-cols-2 gap-10 px-4">
        <button type="button" id="rgDecline" onClick={() => phone.decline()} className="rb red flex flex-col items-center gap-2 text-[13px]"><span className="grid h-[74px] w-[74px] place-items-center rounded-full bg-[#ff3b30]"><PhoneOff className="h-8 w-8" /></span>decline · απόρριψη</button>
        <button type="button" id="rgAnswer" onClick={() => void phone.answer()} className="rb green flex flex-col items-center gap-2 text-[13px]"><span className="grid h-[74px] w-[74px] place-items-center rounded-full bg-[#34c759] animate-[ring-shake_1.1s_ease-in-out_infinite]"><Phone className="h-8 w-8" fill="white" strokeWidth={0} /></span>answer · απάντηση</button>
      </div>
    </section>
  );
}
