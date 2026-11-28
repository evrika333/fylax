import { ShieldAlert } from 'lucide-react';
import type { PhoneModel } from '@/core/phone/phoneModel';

/** The bank's in-call warning (tier T2+): title, nudge, reasons, hang up / I understand. */
export function Interstitial({ phone }: { phone: PhoneModel }) {
  const m = phone.interstitial;
  return (
    <section id="phInter" hidden={!m} className="ph-inter absolute inset-0 z-[46] flex flex-col gap-3 overflow-y-auto bg-[#1a0d0d]/92 px-6 pt-[80px] pb-10 text-white backdrop-blur-lg animate-[app-in_.3s_var(--ease-out)]">
      {m && <>
        <div className="in-tag flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-[#ff9b8f]"><ShieldAlert className="h-5 w-5" /> lemon · {m.tier}</div>
        <div className="in-el text-[26px] font-bold leading-tight">{m.title.el}</div><div className="in-en -mt-2 text-[16px] text-white/70">{m.title.en}</div>
        <div id="inNudge" className="in-nudge rounded-[16px] bg-[#ff3b30]/25 p-3 text-[15px] ring-1 ring-[#ff3b30]/60">{m.nudge.el}<span className="en block text-white/75">{m.nudge.en}</span></div>
        <ul id="inReasons" className="in-reasons flex flex-col gap-1.5">{m.reasons.map((r, i) => <li key={i} className="rounded-[12px] bg-white/8 px-3 py-2 text-[14px]">{r.el}<span className="en block text-white/60">{r.en}</span></li>)}</ul>
        <div className="in-btns mt-auto grid gap-2">
          <button type="button" id="inHang" onClick={() => phone.closeInterstitial(true)} className="bk-btn red h-12 rounded-[14px] bg-[#ff3b30] text-[16px] font-semibold">hang up · κλείστε</button>
          <button type="button" id="inOk" onClick={() => phone.closeInterstitial(false)} className="bk-btn h-12 rounded-[14px] bg-white/14 text-[16px] font-semibold">I understand · κατάλαβα</button>
        </div>
      </>}
    </section>
  );
}
