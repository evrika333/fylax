import { useState } from 'react';
import { PhoneCall, ShieldCheck, Snowflake } from 'lucide-react';
import { LEVELS, OWNER_LOCK, PREVENT } from '@/data/levels';
import { firstName } from '@/core/format';
import { LEVEL } from '@/core/session';
import type { PhoneModel } from '@/core/phone/phoneModel';
import type { PreventionLadder } from '@/core/phone/guard';
import { LemonMark } from '@/ui/Logo';
import { cn } from '@/ui/cn';
import { AppScreen, NavBar } from './AppScreen';

const card = 'rounded-[20px] bg-white p-4 shadow-sm';
const h = 'fy-h mt-1 text-[13px] font-semibold uppercase tracking-wider text-black/45';

/** The Lemon app on the phone: what's happening now, how Lemon protects you, ask the bank, alerts, guardian. */
export function LemonApp({ phone, ladder }: { phone: PhoneModel; ladder: PreventionLadder }) {
  const [openAlert, setOpenAlert] = useState<number | null>(null);
  const c = phone.call, b = phone.banner, L = LEVEL[phone.level];
  const levelBar = (
    <div className="mt-3">
      <div className="lvl flex gap-1">{LEVELS.map((l) => <i key={l.n} className="h-1.5 flex-1 rounded-full" style={{ background: l.n <= phone.level ? `var(--lv${l.n})` : '#e3e6ee' }} />)}</div>
      <div className="fen mt-1.5 text-[13px] text-black/55">Lemon level now: <b style={{ color: `var(--lv${phone.level}-on-light)` }}>{phone.level} of 7 · {L.name}</b> · {L.el}</div>
    </div>
  );
  const own = phone.owner, oc = own >= 75 ? '#8a6d00' : own >= OWNER_LOCK ? '#c46a00' : '#d70015';
  const g = phone.guardian?.guardian || (phone.customer.trusted ? { name: phone.customer.trusted.name, relation: phone.customer.trusted.relation } : null);
  const ask = phone.registryAnswer;
  return (
    <AppScreen id="lemon" active={phone.app === 'lemon'} className="bg-[#f6f5ef] text-[#111]">
      <NavBar title={<span className="inline-flex items-center gap-1.5"><LemonMark className="h-6 w-6" /> Lemon</span>} onBack={() => phone.open('home')} right={<span className="text-[12px] font-semibold text-[#8a6d00]">● on</span>} />
      <div className="fy-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-8">
        <div id="fyNow" className={cn('fy-now', card, b?.kind === 'not_calling' && 'ring-2 ring-[#ff3b30]', b?.kind === 'verified' && 'ring-2 ring-[#f5c400]')}>
          {phone.inCall() ? (<>
            <div className="fk text-[12px] font-semibold uppercase tracking-wider text-black/45">on a call now · σε κλήση</div>
            <div className="fn mt-1 text-[20px] font-bold tabular">{c.caller_id} <span className="text-[14px] font-medium text-black/50">{c.contact || 'unknown'}</span></div>
            {b ? <><div className="fv mt-1 text-[15px] font-semibold">{b.el}</div><div className="fen text-[13.5px] text-black/55">{b.en}</div></> : <div className="fv mt-1">checking with the bank…</div>}
            {levelBar}
          </>) : c.state === 'ringing' ? (<>
            <div className="fk text-[12px] font-semibold uppercase tracking-wider text-black/45">incoming call</div>
            <div className="fn mt-1 text-[20px] font-bold tabular">{c.caller_id} <span className="text-[14px] font-medium text-black/50">{c.contact || ''}</span></div>
            <div className="fen text-[13.5px] text-black/55">Answer: Lemon checks with the bank whether it is really calling.</div>
          </>) : (<>
            <div className="fk text-[12px] font-semibold uppercase tracking-wider text-black/45">{phone.level > 1 ? 'Lemon noticed something · προσοχή' : 'no call right now · καμία κλήση'}</div>
            <div className="fen mt-1 text-[14px] text-black/60">Lemon checks every call that claims to be the bank, and every payment you make during a call.</div>
            {phone.level > 1 && levelBar}
          </>)}
        </div>

        <div id="fyLadder" className={cn('fy-ladder', card)}>
          <div className="fl-h text-[15px] font-bold">How Lemon protects you <span className="font-normal text-black/45">· πώς σας προστατεύει</span></div>
          <div className="fl-goal mb-2 mt-0.5 text-[13px] text-black/55">Every scam changes how things normally go. Lemon watches for that, whatever the trick, and steps in level by level.</div>
          {PREVENT.map((x) => {
            const st = x.id === 'guardian' && phone.guardian?.req ? { status: phone.guardian.req.status === 'pending' ? 'wait' : 'done', note: '' } : ladder.status[x.id];
            const cur = phone.level >= x.from && phone.level <= x.to;
            return (
              <div key={x.id} className={cn('fl grid grid-cols-[34px_1fr_auto] items-center gap-2 border-t border-black/6 py-2', cur && 'cur', st && 's-' + st.status)} style={{ ['--c' as string]: `var(--lv${x.to})`, ['--fg' as string]: `var(--lv${x.to}-fg)` }}>
                <span className={cn('fl-l grid h-7 w-8 place-items-center rounded-lg text-[12px] font-bold tabular', cur || st ? 'bg-[var(--c)] text-[var(--fg)]' : 'bg-[#eef0f4] text-black/50')}>{x.from === x.to ? x.from : `${x.from}-${x.to}`}</span>
                <span className="min-w-0"><b className="block text-[14px] font-semibold">{x.name}</b><small className="block truncate text-[12.5px] text-black/50">{st?.note || x.s}</small></span>
                <span className="fl-s text-[12px] font-bold text-black/55">{st?.status === 'wait' ? '● now' : st?.status === 'skip' ? 'skipped' : st && x.id !== 'badge' ? '✓' : cur ? '●' : ''}</span>
              </div>
            );
          })}
        </div>

        <div id="fyOwner" className={cn('fy-owner', card)}>
          <div className="fo-h flex items-baseline justify-between text-[14px] font-semibold"><span>is it you? · owner match</span><b className="text-[22px] font-black tabular" style={{ color: oc }}>{own}%</b></div>
          <div className="fo-bar mt-1.5 h-2 overflow-hidden rounded-full bg-[#eceef3]"><i className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${own}%`, background: oc }} /></div>
          <div className="fo-s mt-1.5 text-[13px] text-black/60">{own >= 75 ? 'Typing rhythm, grip, app use and place look like you.' : own >= OWNER_LOCK ? "Some of how this phone is used doesn't look like you." : 'This is not how you use your phone. Money actions are locked.'} <span className="text-black/40">Computed on the phone; only the score leaves it.</span></div>
        </div>

        <button type="button" id="fyAsk" onClick={() => phone.askRegistry()} className="fy-ask flex flex-col items-start rounded-[20px] bg-[#123a9c] p-4 text-left text-white shadow-[0_10px_24px_-12px_#123a9c] active:scale-[0.99]">
          <span className="flex items-center gap-2 text-[16px] font-semibold"><ShieldCheck className="h-5 w-5" /> Is Bank of Cyprus calling me right now?</span>
          <span className="text-[13px] text-white/75">Με καλεί τώρα η Τράπεζα Κύπρου;</span>
        </button>
        <div id="fyAskRes" hidden={!ask} className={cn('fy-askres rounded-[16px] p-3 text-[14px]', ask && !ask.pending && (ask.yes ? 'yes bg-[#fff6cc] text-[#6b5300]' : 'no bg-[#ffe5e3] text-[#9b1c13]'), ask?.pending && 'bg-white')}>
          {ask?.pending ? 'asking the bank…' : ask && (ask.yes
            ? <><b className="block">✓ {ask.text.el}</b><span className="en">{ask.text.en} · agent {ask.agent}</span></>
            : <><b className="block">✗ {ask.text.el}</b><span className="en">{ask.text.en}. If someone says they are the bank, hang up and use the call-back below.</span></>)}
        </div>

        <div className={h}>alerts · ειδοποιήσεις</div>
        <div id="fyAlerts" className="list overflow-hidden rounded-[18px] bg-white shadow-sm">
          {phone.alerts.length ? phone.alerts.map((a, i) => (
            <button key={i} type="button" onClick={() => setOpenAlert(openAlert === i ? null : i)} className={cn('al grid w-full grid-cols-[10px_1fr_auto] items-center gap-x-2.5 border-b border-black/6 px-4 py-2.5 text-left text-[14px] last:border-0', a.kind)}>
              <span className={cn('ad h-2.5 w-2.5 rounded-full', a.kind === 'ok' ? 'bg-[#f5c400]' : a.kind === 'warn' ? 'bg-[#ff9f0a]' : 'bg-[#ff3b30]')} />
              <span className="truncate font-medium">{a.title}</span><span className="at text-[12px] text-black/40 tabular">{a.t}</span>
              {openAlert === i && <span className="ax col-start-2 col-span-2 text-[12.5px] text-black/55">{a.sub}</span>}
            </button>
          )) : <div className="empty p-4 text-[13.5px] text-black/45">No alerts. Lemon stays quiet unless something looks wrong.</div>}
        </div>

        <div className={h}>if something feels wrong · αν κάτι δεν πάει καλά</div>
        <div className="fy-actions grid grid-cols-2 gap-2.5">
          <button type="button" id="fyCb" onClick={() => phone.requestCallback()} className={cn('flex flex-col items-start gap-1 rounded-[18px] bg-white p-3 text-left text-[14px] font-semibold shadow-sm', phone.callbackRequested && 'done text-[#8a6d00]')}>
            <PhoneCall className="h-5 w-5" />{phone.callbackRequested ? '✓ call-back requested' : 'call-back from the bank'}<small className="font-normal text-black/45">{phone.callbackRequested ? 'the bank calls you inside the app' : 'inside the app · μέσα από την εφαρμογή'}</small>
          </button>
          <button type="button" id="fyFreeze" onClick={() => void phone.freezeCard(true)} className="flex flex-col items-start gap-1 rounded-[18px] bg-white p-3 text-left text-[14px] font-semibold text-[#0b5cad] shadow-sm">
            <Snowflake className="h-5 w-5" />freeze my card<small className="font-normal text-black/45">πάγωμα κάρτας</small>
          </button>
        </div>

        <div className={h}>your guardian · ο κηδεμόνας σας</div>
        <div id="fyGuard" className={cn('fy-guard flex items-center gap-3', card)}>
          {g && <>
            <span className="gd-av grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#fde9ef] text-[17px] font-bold text-[#c2185b]">{firstName(g.name)[0] || '?'}</span>
            <span className="min-w-0 text-[14px]"><b>{g.name}</b> · {g.relation}
              <small className="block text-[12.5px] text-black/50">At level 7, or if the phone isn't in your hands, Lemon asks {firstName(g.name)} to approve or block. {phone.guardian?.online ? <span className="text-[#8a6d00]">● her phone is connected</span> : null}</small></span>
            <button type="button" id="gdEdit" onClick={() => phone.openSheet('guardian')} className="ml-auto rounded-full bg-[#eef1f7] px-3 py-1 text-[13px] font-semibold text-[#123a9c]">change</button>
          </>}
        </div>

        <details className="fy-priv rounded-[18px] bg-white p-4 text-[13.5px] shadow-sm">
          <summary className="cursor-pointer font-semibold">what Lemon checks · τι ελέγχει</summary>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-black/60">
            <li>Is the bank really calling? Lemon asks the bank's own call registry, not the caller ID (caller ID can be faked).</li>
            <li>What the <b>caller</b> asks for: codes, a "safe account", remote-access apps, secrecy. Your own words are shown, not scored.</li>
            <li>Every payment you make during a call: new payee, amount, name check, shared mule list.</li>
            <li>No emotion or voice analysis. Audio stays in memory and is wiped when the call ends. Nothing is written to disk.</li>
          </ul>
        </details>
      </div>
    </AppScreen>
  );
}
