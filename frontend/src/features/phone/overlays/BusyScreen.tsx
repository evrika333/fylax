import type { PhoneModel } from '@/core/phone/phoneModel';
import { LemonMark } from '@/ui/Logo';

/** Another screen holds the customer phone (only one demo phone at a time). */
export function BusyScreen({ phone }: { phone: PhoneModel }) {
  return (
    <section id="phBusy" hidden={!phone.busy} className="ph-busy absolute inset-0 z-[49] flex flex-col items-center justify-center gap-4 bg-[#0b0d16] px-8 text-center text-white">
      <span className="grid h-20 w-20 place-items-center rounded-[22px] bg-white"><LemonMark className="h-14 w-14" /></span>
      <div id="busyText" className="bz-t text-[19px] font-semibold">{phone.busy}</div>
      <div className="bz-s text-[14px] text-white/60">Only one screen can be the demo phone at a time. The dashboard on the right still works.</div>
      <button type="button" id="busyTake" onClick={() => phone.takeSlot()} className="bk-btn pri mt-2 h-12 rounded-[14px] bg-[#f5d000] px-5 text-[16px] font-semibold text-[#1c1800]">use this screen as the phone</button>
    </section>
  );
}
