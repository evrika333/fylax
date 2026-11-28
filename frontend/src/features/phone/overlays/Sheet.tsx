import { useState, type ReactNode } from 'react';
import type { PhoneModel } from '@/core/phone/phoneModel';
import { LemonMark } from '@/ui/Logo';
import { cn } from '@/ui/cn';

const btn = (tone: 'red' | 'pri' | 'ghost') => cn('bk-btn h-12 rounded-[14px] text-[16px] font-semibold', tone,
  tone === 'red' ? 'bg-[#ff3b30] text-white' : tone === 'pri' ? 'bg-[#123a9c] text-white' : 'bg-[#eef1f7] text-[#123a9c]');

/** Bottom sheets on the phone: remote-access app, screen sharing, the scam link, the guardian. */
export function Sheet({ phone }: { phone: PhoneModel }) {
  const k = phone.sheet;
  const close = () => phone.openSheet(null);
  const tag = <span className="tag-demo ml-1 rounded-md border border-black/15 px-1.5 align-middle text-[10px] font-semibold uppercase text-black/50">simulated</span>;
  let body: ReactNode = null, actions: Array<[string, 'red' | 'pri', () => void]> = [];
  if (k === 'remote') {
    body = <><h3>RemoteDesk {tag}</h3><p>A remote-access app. Whoever is connected can see and control this phone, including your bank app.</p><p className="text-black/50">Lemon treats it as a strong risk signal during a call. No bank ever asks you to install one.</p></>;
    actions = [['uninstall RemoteDesk', 'red', () => { phone.setDeviceSignal('remote_app', false); close(); }]];
  } else if (k === 'share') {
    body = <><h3>Your screen is being shared {tag}</h3><p>Someone can see everything on this phone, including codes and your bank app.</p></>;
    actions = [['stop sharing', 'red', () => { phone.setDeviceSignal('screen_share', false); close(); }]];
  } else if (k === 'link') {
    body = <><h3 className="flex items-center gap-2"><LemonMark className="h-6 w-6" /> Lemon kept this link closed</h3><p>It is not a Bank of Cyprus address. In this demo the link goes nowhere.</p><p className="text-black/50">A "bank" SMS with a link on the phone is one of Lemon's risk signals during a call (simulated: the toggle on the dashboard).</p></>;
    actions = [['delete and report the message', 'red', () => phone.deleteScam()]];
  }
  return (
    <div id="phSheet" hidden={!k} onClick={(e) => { if (e.target === e.currentTarget) close(); }} className="ph-sheet absolute inset-0 z-[48] flex items-end bg-black/40 animate-[fade-in_.2s_ease-out]">
      <div className="sh-box w-full rounded-t-[28px] bg-white px-5 pt-5 pb-9 text-[#111] animate-[sheet-up_.32s_var(--ease-out)]">
        <div id="shBody" className="flex flex-col gap-2 text-[15px] leading-relaxed [&_h3]:text-[20px] [&_h3]:font-bold">
          {k === 'guardian' ? <GuardianForm phone={phone} /> : body}
        </div>
        {k !== 'guardian' && (
          <div id="shBtns" className="sh-btns mt-4 grid gap-2">
            {actions.map(([l, t, fn]) => <button key={l} type="button" className={btn(t)} onClick={fn}>{l}</button>)}
            <button type="button" className={btn('ghost')} onClick={close}>close</button>
          </div>
        )}
      </div>
    </div>
  );
}

function GuardianForm({ phone }: { phone: PhoneModel }) {
  const g = phone.guardian?.guardian || { name: phone.guardianName(), relation: 'daughter', phone: '' };
  const [v, setV] = useState({ name: g.name, relation: g.relation, phone: g.phone || '' });
  const field = 'mt-1 block w-full rounded-[12px] border border-black/12 px-3 py-2.5 text-[16px]';
  return (<>
    <h3 className="flex items-center gap-2"><LemonMark className="h-6 w-6" /> Your guardian</h3>
    <p>Someone you trust, chosen <b>before</b> anything happens. At level 7, or if the phone isn't in your hands, Lemon asks them to approve or block. They see what Lemon noticed, never your calls or messages.</p>
    {(['name', 'relation', 'phone'] as const).map((f) => (
      <label key={f} className="sh-f text-[13px] font-semibold text-black/55">{f}<input id={'gd' + f[0].toUpperCase() + f.slice(1)} maxLength={f === 'name' ? 40 : f === 'relation' ? 30 : 20} value={v[f]} onChange={(e) => setV({ ...v, [f]: e.target.value })} className={field} /></label>
    ))}
    <div id="shBtns" className="sh-btns mt-2 grid gap-2">
      <button type="button" className={btn('pri')} onClick={() => phone.saveGuardian(v.name, v.relation, v.phone)}>save guardian</button>
      <button type="button" className={btn('ghost')} onClick={() => phone.openSheet(null)}>close</button>
    </div>
  </>);
}
