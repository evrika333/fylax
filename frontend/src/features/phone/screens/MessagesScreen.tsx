import { ShieldAlert } from 'lucide-react';
import type { PhoneModel } from '@/core/phone/phoneModel';
import { cn } from '@/ui/cn';
import { AppScreen, NavBar } from './AppScreen';

/** Messages: a few threads; the "bank" SMS with a link appears when the dashboard toggles it. */
export function MessagesScreen({ phone }: { phone: PhoneModel }) {
  const t = phone.allThreads().find((x) => x.id === phone.threadOpen);
  return (
    <AppScreen id="messages" active={phone.app === 'messages'} className="bg-white text-[#111]">
      <NavBar title={<span id="msgTitle">{t ? t.from : 'Messages'}</span>} backId="msgBack" onBack={() => (t ? phone.openThread(null) : phone.open('home'))} />
      <div id="msgList" hidden={!!t} className="list flex-1 overflow-y-auto">
        {phone.allThreads().map((x) => {
          const last = x.msgs[x.msgs.length - 1];
          return (
            <button key={x.id} type="button" data-t={x.id} onClick={() => phone.openThread(x.id)} className={cn('mt grid w-full grid-cols-[46px_1fr_auto] items-center gap-x-3 border-b border-black/8 px-4 py-3 text-left', x.scam && 'scam', x.unread && 'unread')}>
              <span className={cn('ma grid h-[46px] w-[46px] place-items-center rounded-full text-[18px] font-semibold text-white', x.scam ? 'bg-[#ff3b30]' : 'bg-[linear-gradient(180deg,#a5adbb,#858c99)]')}>{x.av}</span>
              <span className="min-w-0"><b className="mn block text-[16px] font-semibold">{x.unread && <i className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#0a84ff] align-middle" />}{x.from}</b><span className="mp line-clamp-2 text-[14px] text-black/50">{last.text}{last.link || ''}</span></span>
              <span className="mtm self-start pt-1 text-[13px] text-black/40">{last.t || 'now'}</span>
            </button>
          );
        })}
      </div>
      <div id="msgThread" hidden={!t} className="msg-thread flex flex-1 flex-col gap-2 overflow-y-auto px-4 pb-6">
        {t?.scam && (
          <div className="fy-warn flex gap-2 rounded-[16px] bg-[#fff4d6] p-3 text-[13.5px]">
            <ShieldAlert className="h-5 w-5 shrink-0 text-[#c46a00]" />
            <span><b>Lemon</b>: Η Τράπεζα Κύπρου δεν στέλνει ποτέ SMS με συνδέσμους.<span className="en block text-black/55">Bank of Cyprus never sends SMS messages with links. Don't tap it.</span></span>
          </div>
        )}
        {t?.msgs.map((m, i) => (
          <div key={i} className={cn('flex flex-col', m.in ? 'items-start' : 'items-end')}>
            {m.t && <div className="bub-t mb-1 self-center text-[12px] text-black/40">{m.t}</div>}
            <div className={cn('bub max-w-[78%] rounded-[20px] px-3.5 py-2 text-[15.5px] leading-snug', m.in ? 'in bg-[#e9e9eb]' : 'out bg-[#0a84ff] text-white')}>
              {m.text}{m.link && <button type="button" onClick={() => phone.openSheet('link')} className="lnk text-[#0a84ff] underline">{m.link}</button>}
            </div>
          </div>
        ))}
        {t?.scam && <button type="button" id="scamDel" onClick={() => phone.deleteScam()} className="bk-btn red mt-2 h-11 rounded-[14px] bg-[#ff3b30] font-semibold text-white">delete and report · διαγραφή</button>}
      </div>
    </AppScreen>
  );
}
