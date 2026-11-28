import { useState } from 'react';
import { PhoneIncoming, PhoneMissed, PhoneOff } from 'lucide-react';
import { mmss } from '@/core/format';
import { TIER_LABEL, type PhoneModel } from '@/core/phone/phoneModel';
import { cn } from '@/ui/cn';
import { AppScreen, NavBar } from './AppScreen';

/** Phone app: recent calls, each with Lemon's verdict (tap to expand). */
export function RecentsScreen({ phone }: { phone: PhoneModel }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <AppScreen id="phone" active={phone.app === 'phone'} className="bg-white">
      <NavBar title="Phone" onBack={() => phone.open('home')} />
      <div className="px-4 pb-1 text-[30px] font-bold text-[#111]">Recents</div>
      <div id="recents" className="list flex-1 overflow-y-auto px-4">
        {phone.recents.length ? phone.recents.map((r, i) => {
          const Icon = r.missed ? PhoneMissed : r.declined ? PhoneOff : PhoneIncoming;
          return (
            <button key={i} type="button" onClick={() => setOpen(open === i ? null : i)} className={cn('rc grid w-full grid-cols-[28px_1fr_auto] items-center gap-x-3 border-b border-black/8 py-3 text-left', r.missed && 'missed', open === i && 'open')}>
              <Icon className={cn('h-5 w-5', r.missed ? 'text-[#ff3b30]' : 'text-black/40')} />
              <span className="min-w-0">
                <b className={cn('block text-[16px] font-semibold tabular', r.missed && 'text-[#ff3b30]')}>{r.num}</b>
                <span className="block truncate text-[13px] text-black/50">
                  {r.contact || 'unknown'}
                  {!r.missed && !r.declined && r.verdict === 'verified' && <span className="text-[#1f8f46]"> · ✓ Lemon: the bank was calling</span>}
                  {!r.missed && !r.declined && r.verdict === 'not_calling' && <span className="text-[#d70015]"> · ⚠ Lemon: NOT the bank (caller ID faked)</span>}
                </span>
              </span>
              <span className="text-right text-[13px] text-black/45 tabular">{r.t}<br />{r.missed ? 'missed' : r.declined ? 'declined' : mmss(r.dur)}</span>
              {open === i && (
                <span className={cn('col-span-3 mt-2 rounded-xl p-2.5 text-[13px]', r.verdict === 'not_calling' ? 'bg-[#ffe5e3] text-[#9b1c13]' : 'bg-[#e8f6ec] text-[#1f6b39]')}>
                  {r.missed || r.declined ? 'Not answered. If it was "the bank", Lemon can tell you whether the bank really called: ask in the Lemon app.'
                    : `Highest warning on this call: ${r.tier} (${TIER_LABEL[r.tier].en}). Audio and transcript were wiped at hang-up.`}
                </span>
              )}
            </button>
          );
        }) : <div className="empty py-16 text-center text-[15px] text-black/45">No calls yet.<br />Open <b className="text-black/70">{location.host}/call</b> on another phone and call this one.</div>}
      </div>
    </AppScreen>
  );
}
