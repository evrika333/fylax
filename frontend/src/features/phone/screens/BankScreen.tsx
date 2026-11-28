import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CreditCard, Lock, RefreshCw, Snowflake } from 'lucide-react';
import { eur, firstName } from '@/core/format';
import type { PhoneModel, PayScreen } from '@/core/phone/phoneModel';
import type { Bilingual } from '@/core/protocol';
import { cn } from '@/ui/cn';
import { AppScreen, NavBar } from './AppScreen';

const btn = 'bk-btn inline-flex h-11 items-center justify-center gap-1.5 rounded-[14px] px-4 text-[15px] font-semibold active:scale-[0.98] transition-transform disabled:opacity-45';
const BTN = { pri: `${btn} pri bg-[#123a9c] text-white`, red: `${btn} red bg-[#ff3b30] text-white`, plain: `${btn} bg-[#eef1f7] text-[#123a9c]` };

/** The Bank of Cyprus demo app (clearly labelled "demo bank"): account, payments checked by Lemon, card. */
export function BankScreen({ phone }: { phone: PhoneModel }) {
  const acct = phone.account;
  const real = acct ? acct.balance_source === 'real' || acct.balance_source.startsWith('cache') : false;
  const view = phone.bankView;
  return (
    <AppScreen id="bank" active={phone.app === 'bank'} className="bg-[#f3f5fa] text-[#0f1a33]">
      <div onPointerDown={() => phone.touchedApp()} className="flex min-h-0 flex-1 flex-col">
        <NavBar title="Bank of Cyprus" onBack={() => phone.open('home')} right={<span className="tag-demo rounded-md border border-black/15 px-1.5 text-[10px] font-semibold uppercase text-black/50">demo bank</span>} />
        <div className="bk-body min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          {/* home */}
          <div className={cn('bk-view flex-col gap-4', view === 'home' ? 'on flex' : 'hidden')} data-v="home">
            <div className="bk-hello text-[24px] font-bold">Γεια σας, <span id="bkFirst">{acct ? firstName(acct.name) : 'Andreas'}</span></div>
            <div className="bk-acct rounded-[22px] bg-[linear-gradient(150deg,#123a9c,#2b5bd7)] p-5 text-white shadow-[0_14px_30px_-12px_#123a9c]">
              <div className="bk-k text-[12px] font-medium uppercase tracking-wider text-white/70">current account · τρεχούμενος</div>
              <div id="bkIban" className="bk-iban mt-1 text-[12.5px] text-white/75 tabular">{acct?.iban}</div>
              <div id="bkBal" className="bk-bal mt-3 text-[36px] font-bold tracking-[-0.02em] tabular">{acct ? (acct.balance == null ? '—' : eur(acct.balance)) : '…'}</div>
              <div id="bkSrc" className="bk-src mt-1 flex items-center gap-1.5 text-[12px] text-white/80">
                available balance · {real ? <span className="real rounded bg-[#f5c400] px-1.5 font-bold text-white">BoC sandbox (real API)</span> : <span className="mock rounded border border-dashed border-white/70 px-1.5 font-bold">MOCK value</span>}
                {acct?.balance_source.includes('refused') && ' · BoC refused, fallback'}
              </div>
            </div>
            <div className="bk-quick grid grid-cols-3 gap-2.5">
              {[{ k: 'pay' as const, icon: <ArrowRight className="h-5 w-5" />, t: 'pay', el: 'πληρωμή' }, { k: 'card' as const, icon: <CreditCard className="h-5 w-5" />, t: 'card', el: 'κάρτα' }].map((q) => (
                <button key={q.k} type="button" data-bv={q.k} onClick={() => phone.setBankView(q.k)} className="flex flex-col items-center gap-1 rounded-[18px] bg-white py-3 text-[13px] font-semibold shadow-sm">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-[#e8eefc] text-[#123a9c]">{q.icon}</span>{q.t}<small className="font-normal text-black/45">{q.el}</small>
                </button>
              ))}
              <button type="button" id="bkRefresh" onClick={() => void phone.loadAccount(true)} className="flex flex-col items-center gap-1 rounded-[18px] bg-white py-3 text-[13px] font-semibold shadow-sm">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-[#e8eefc] text-[#123a9c]"><RefreshCw className="h-5 w-5" /></span>refresh<small className="font-normal text-black/45">ανανέωση</small>
              </button>
            </div>
            <div className="bk-h text-[13px] font-semibold uppercase tracking-wider text-black/45">recent activity · κινήσεις</div>
            <Transactions phone={phone} />
          </div>
          {/* pay */}
          <div className={cn('bk-view flex-col gap-3', view === 'pay' ? 'on flex' : 'hidden')} data-v="pay">
            <div id="bkLock" hidden={!phone.locked} className="bk-lock flex gap-2 rounded-[16px] bg-[#ffe5e3] p-3 text-[13.5px] text-[#9b1c13]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <span><b>Locked by Lemon</b> until {firstName(phone.guardianName())} answers. Payments, new payees and limit changes are paused.<span className="block text-[#9b1c13]/75">Κλειδωμένο από το Lemon.</span></span>
            </div>
            <PayArea phone={phone} />
          </div>
          {/* card */}
          <div className={cn('bk-view flex-col gap-4', view === 'card' ? 'on flex' : 'hidden')} data-v="card">
            <div id="bkCard" className={cn('bk-card relative aspect-[1.586] overflow-hidden rounded-[20px] bg-[linear-gradient(135deg,#0f1a33,#2b3f73)] p-5 text-white shadow-lg', acct?.card_frozen && 'frozen')}>
              <div className="flex justify-between text-[14px] font-semibold"><b>Bank of Cyprus</b><span className="text-white/70">debit</span></div>
              <div className="mt-6 h-9 w-12 rounded-md bg-[linear-gradient(135deg,#e7c46a,#b8902f)]" />
              <div className="mt-4 text-[19px] tracking-[0.12em] tabular">•••• •••• •••• 4921</div>
              <div className="mt-2 flex justify-between text-[13px] text-white/80"><span id="bcName">{(phone.customer.name || 'Andreas Michael').toUpperCase()}</span><span>12/29</span></div>
              {acct?.card_frozen && <div className="bc-frozen absolute inset-0 grid place-items-center bg-[#9fd4ff]/55 text-[22px] font-black tracking-wider text-[#0b3b66] backdrop-blur-[2px]"><span className="flex items-center gap-2"><Snowflake className="h-6 w-6" /> FROZEN</span></div>}
            </div>
            <div id="bkCardSt" className="bk-cardst text-[14px]">{acct?.card_frozen ? <><span className="font-semibold text-[#d70015]">❄ card frozen</span> · no card payments or withdrawals</> : <span className="font-semibold text-[#8a6d00]">● card active</span>}</div>
            <button type="button" id="bkFreeze" onClick={() => void phone.freezeCard(!acct?.card_frozen)} className={acct?.card_frozen ? BTN.plain : BTN.red}>{acct?.card_frozen ? 'unfreeze card · ξεπάγωμα' : '❄ freeze card · πάγωμα'}</button>
            <p className="bk-note text-[13px] text-black/50">Freezing is instant. Lemon offers it straight away when it blocks a scam payment.</p>
          </div>
        </div>
        <nav className="bk-tabs grid grid-cols-3 border-t border-black/8 bg-white/95 pb-6 pt-2 backdrop-blur">
          {(['home', 'pay', 'card'] as const).map((v) => (
            <button key={v} type="button" data-bv={v} onClick={() => phone.setBankView(v)} className={cn('text-[13px] font-semibold', view === v ? 'on text-[#123a9c]' : 'text-black/40')}>{v}</button>
          ))}
        </nav>
      </div>
    </AppScreen>
  );
}

function Transactions({ phone }: { phone: PhoneModel }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div id="bkTx" className="list overflow-hidden rounded-[18px] bg-white shadow-sm">
      {(phone.account?.transactions || []).map((t, i) => {
        const d = new Date(t.ts);
        return (
          <button key={i} type="button" onClick={() => setOpen(open === i ? null : i)} className={cn('tx grid w-full grid-cols-[1fr_auto] gap-x-3 border-b border-black/6 px-4 py-3 text-left last:border-0', open === i && 'open')}>
            <span className="text-[15px] font-medium">{t.label}<span className="td block text-[12.5px] text-black/45">{d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span></span>
            <span className="ta text-[15px] font-semibold tabular">−{eur(t.amount)}</span>
            {open === i && <span className="tm col-span-2 mt-1 text-[12px] text-black/50">{d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · {t.source === 'fylax' ? 'paid in the Bank of Cyprus app · checked by Lemon' : 'demo history (synthetic)'}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** the payment area: saved payees, the form, or the result of Lemon's check */
function PayArea({ phone }: { phone: PhoneModel }) {
  const p = phone.pay;
  if (p.kind === 'list') {
    return (
      <div id="bkPayHome" className="flex flex-col gap-3">
        <div className="bk-h text-[13px] font-semibold uppercase tracking-wider text-black/45">pay a saved payee · αποθηκευμένοι δικαιούχοι</div>
        <div id="bkPayees" className="list overflow-hidden rounded-[18px] bg-white shadow-sm">
          {phone.payees.map((x) => (
            <button key={x.id} type="button" data-id={x.id} onClick={() => phone.openForm(x)} className="py grid w-full grid-cols-[40px_1fr_auto] items-center gap-3 border-b border-black/6 px-4 py-3 text-left last:border-0">
              <span className="pa grid h-10 w-10 place-items-center rounded-full bg-[#e8eefc] text-[13px] font-bold text-[#123a9c]">{x.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>
              <span className="min-w-0 text-[15px] font-medium">{x.label}<span className="pn block truncate text-[12.5px] text-black/45">{x.name}</span></span>
              <span className="pi text-[12px] text-black/40 tabular">{x.iban.slice(0, 9)}…</span>
            </button>
          ))}
        </div>
        <button type="button" id="bkNew" onClick={() => phone.openForm(null)} className={BTN.plain}>+ new payee · νέος δικαιούχος</button>
      </div>
    );
  }
  if (p.kind === 'form') return <PayForm phone={phone} form={p} />;
  return <div id="bkResult" className={cn('bk-result flex flex-col gap-3 rounded-[20px] bg-white p-4 shadow-sm', p.kind === 'check' ? p.check.tier.toLowerCase() : 't0')}><PayResult phone={phone} r={p} /></div>;
}

function PayForm({ phone, form }: { phone: PhoneModel; form: Extract<PayScreen, { kind: 'form' }> }) {
  const [v, setV] = useState({ name: form.prefill.name || '', iban: form.prefill.iban || '', amount: form.prefill.amount || '', details: form.prefill.details || '' });
  const amountRef = useRef<HTMLInputElement>(null), nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { (form.focus === 'amount' ? amountRef : nameRef).current?.focus(); }, [form.focus]);
  const submit = (e: FormEvent) => { e.preventDefault(); void phone.submitPayment(v); };
  const field = 'mt-1 block w-full rounded-[12px] border border-black/12 bg-white px-3 py-2.5 text-[16px] text-[#0f1a33] outline-none focus:border-[#2b5bd7] focus:ring-2 focus:ring-[#2b5bd7]/25';
  const label = 'block text-[12.5px] font-semibold text-black/55';
  return (
    <form id="bkForm" onSubmit={submit} autoComplete="off" className="bk-form flex flex-col gap-3 rounded-[20px] bg-white p-4 shadow-sm">
      <label className={label}>name · όνομα δικαιούχου<input id="fName" ref={nameRef} required maxLength={70} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className={field} /></label>
      <label className={label}>IBAN<input id="fIban" required maxLength={42} spellCheck={false} autoCapitalize="characters" value={v.iban} onChange={(e) => setV({ ...v, iban: e.target.value })} className={cn(field, 'tabular')} /></label>
      <label className={label}>amount € · ποσό<input id="fAmount" ref={amountRef} required inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} className={cn(field, 'tabular')} /></label>
      <label className={label}>reference · αιτιολογία<input id="fRef" maxLength={60} value={v.details} onChange={(e) => setV({ ...v, details: e.target.value })} className={field} /></label>
      {phone.demo && (
        <div id="fDemo" className="bk-demo flex flex-wrap items-center gap-1.5 text-[12px] text-black/45">demo shortcuts:
          {(['safe_account', 'mule'] as const).map((k) => (
            <button key={k} type="button" data-k={k} onClick={() => { const x = phone.demo![k]; setV({ ...v, name: x.name, iban: x.iban }); amountRef.current?.focus(); }} className="rounded-full border border-black/12 px-2 py-0.5 font-semibold text-[#123a9c]">
              {k === 'safe_account' ? `"safe account" · ${phone.demo!.safe_account.name}` : `"other account" · ${phone.demo!.mule.iban.slice(0, 4)}…`}
            </button>
          ))}
        </div>
      )}
      <div className="bk-row grid grid-cols-[1fr_auto] gap-2"><button type="submit" className={BTN.pri}>send · αποστολή</button><button type="button" id="fBack" onClick={() => phone.payHome()} className={BTN.plain}>back</button></div>
      <div id="fErr" className="bk-err min-h-4 text-[13px] font-medium text-[#d70015]">{form.error}</div>
    </form>
  );
}

const Reasons = ({ rs }: { rs?: Bilingual[] }) => (
  <ul className="rs flex flex-col gap-1.5">{(rs || []).slice(0, 4).map((r, i) => <li key={i} className="rounded-[12px] bg-[#f3f5fa] px-3 py-2 text-[13.5px]">{r.el}<span className="en block text-black/50">{r.en}</span></li>)}</ul>
);

function PayResult({ phone, r }: { phone: PhoneModel; r: Exclude<PayScreen, { kind: 'list' | 'form' }> }) {
  if (r.kind === 'sca') return (<>
    {r.released && <p className="font-semibold text-[#8a6d00]">✓ A bank agent called you back and released the hold.</p>}
    <div className="rh text-[13px] text-black/50 tabular">{eur(r.amount)} → {r.name}</div>
    <h3 className="text-[20px] font-bold">Approve with the bank · Εγκρίνετε</h3>
    <p className="en text-[14px] text-black/60">The bank's approval page opened in a small window (sandbox login 999999 / 112233). This screen updates when it's done.</p>
    <div className="btns grid gap-2"><a className={BTN.pri} href={r.url} target="fylax-sca" rel="noopener">open the approval page</a><button type="button" id="rHome" onClick={() => phone.payHome()} className={BTN.plain}>back to payees</button></div>
  </>);
  if (r.kind === 'completed') return (<>
    <h3 className="text-[22px] font-bold text-[#8a6d00]">✓ Paid · Πληρώθηκε</h3>
    <p className="text-[15px] tabular">{eur(r.amount)} → {r.name}<br /><span className="en text-[13px] text-black/50">bank ref {r.ref} · status CPLT</span></p>
    <button type="button" id="rHome" onClick={() => phone.payHome()} className={BTN.plain}>done</button>
  </>);
  if (r.kind === 'cancelled') return (<>
    <h3 className="text-[20px] font-bold">Payment cancelled · Ακυρώθηκε</h3>
    <p className="text-[15px]">The money never left your account.<br /><span className="en text-[13px] text-black/50">Τα χρήματα δεν έφυγαν από τον λογαριασμό σας.</span></p>
    <button type="button" id="rHome" onClick={() => phone.payHome()} className={BTN.plain}>done</button>
  </>);
  if (r.kind === 'error') return <><p className="font-semibold text-[#d70015]">{r.text}</p><button type="button" id="rHome" onClick={() => phone.payHome()} className={BTN.plain}>back</button></>;

  const d = r.check, m = d.msg || { el: '', en: '' }, pay = d.payment;
  const tierBg = { T0: 'bg-[#f5c400]', T1: 'bg-[#a3c94a]', T2: 'bg-[#ff9f0a]', T3: 'bg-[#ff6b2c]', T4: 'bg-[#ff3b30]' }[d.tier];
  const title = { proceed: 'OK', nudge: 'Careful · Προσοχή', questions: d.cooling?.en || '', hold: 'Payment on hold · Σε αναμονή', block: 'Blocked · Μπλοκαρίστηκε' }[d.action] || '';
  const cancel = <button type="button" id="rCancel" onClick={() => void phone.cancelPayment()} className={BTN.plain}>cancel · ακύρωση</button>;
  const head = (<>
    <div className="rh text-[13px] text-black/50 tabular">{eur(pay.amount)} → {pay.name} · {pay.iban}</div>
    <h3 className="flex items-center gap-2 text-[20px] font-bold"><span className={cn('tierb rounded-md px-1.5 text-[13px] font-black text-white', tierBg)}>{d.tier}</span>{title}</h3>
    {d.not_calling && <div className="bnr rounded-[12px] bg-[#ff3b30] px-3 py-2 text-[13.5px] text-white"><b className="block">Η Τράπεζα Κύπρου ΔΕΝ σας καλεί αυτή τη στιγμή</b>Bank of Cyprus is NOT calling you right now</div>}
    {pay.vop && <div className="rh text-[13px] text-black/55">name check · έλεγχος ονόματος: <b className={pay.vop.result === 'MATCH' ? 'text-[#8a6d00]' : 'text-[#c46a00]'}>{pay.vop.result}</b> {pay.vop.description}</div>}
  </>);
  const msg = <p className={cn('text-[15px]', d.action === 'block' && 'font-semibold')}>{m.el}<br /><span className="en text-[13.5px] font-normal text-black/55">{m.en}</span></p>;

  if (d.action === 'proceed' || d.action === 'nudge') return (<>{head}{msg}{d.action === 'nudge' && <Reasons rs={d.reasons} />}
    <div className="btns grid gap-2"><button type="button" id="rGo" onClick={() => void phone.confirmPayment()} className={BTN.pri}>continue to bank approval</button>{cancel}</div>
    {r.error && <p className="text-[13px] text-[#d70015]">{r.error}</p>}</>);
  if (d.action === 'questions') {
    const answered = Object.keys(r.answers).length >= (d.questions || []).length;
    return (<>{head}{msg}<Reasons rs={d.reasons} />
      {(d.questions || []).map((q) => (
        <div key={q.id} className="q rounded-[14px] bg-[#f3f5fa] p-3 text-[14px]" data-q={q.id}>{q.el}<div className="en text-black/55">{q.en}</div>
          <div className="yn mt-2 grid grid-cols-2 gap-2">{[true, false].map((yes) => (
            <button key={String(yes)} type="button" data-v={yes ? '1' : '0'} onClick={() => phone.answerQuestion(q.id, yes)} className={cn('rounded-[10px] py-2 font-semibold', yes && 'yes', r.answers[q.id] === yes ? 'sel bg-[#123a9c] text-white' : 'bg-white text-[#123a9c]')}>{yes ? 'yes · ναι' : 'no · όχι'}</button>
          ))}</div>
        </div>
      ))}
      <div className="count text-center text-[40px] font-black tabular" id="count">{r.coolLeft > 0 ? r.coolLeft : '✓'}</div>
      <div className="count-l -mt-2 text-center text-[13px] text-black/50">{d.cooling?.el}</div>
      <div className="btns grid gap-2"><button type="button" id="rGo" disabled={r.coolLeft > 0 || !answered} onClick={() => void phone.confirmPayment()} className={BTN.pri}>continue</button>{cancel}</div>
      {r.error && <p className="text-[13px] text-[#d70015]">{r.error}</p>}</>);
  }
  if (d.action === 'hold') return (<>{head}{msg}<Reasons rs={d.reasons} />
    <p className="en text-[13.5px] text-black/55">The bank has the payment but will not send it until an agent calls you back inside the app.</p>
    <div className="btns grid gap-2">
      <button type="button" id="rCb" disabled={r.callbackRequested} onClick={() => phone.requestPaymentCallback()} className={BTN.pri}>{r.callbackRequested ? 'call-back requested ✓' : '☏ in-app call-back from the bank'}</button>
      <button type="button" id="rCancel" onClick={() => void phone.cancelPayment()} className={BTN.red}>cancel payment</button>
    </div></>);
  if (d.action === 'block') return (<>{head}{msg}<Reasons rs={d.reasons} />
    <div className="btns grid gap-2">
      <button type="button" id="rFreeze" disabled={!!r.frozen} onClick={() => void phone.freezeFromResult()} className={BTN.red}>❄ freeze my card · πάγωμα κάρτας</button>
      <button type="button" id="rHang" onClick={() => phone.hangup()} className={BTN.plain}>hang up · κλείστε</button>
    </div>
    <div id="frz" className="rh text-[13.5px]">{r.frozen && <span className="font-semibold text-[#8a6d00]">✓ card {r.frozen} frozen · η κάρτα πάγωσε</span>}</div></>);
  return <><p className="font-semibold text-[#d70015]">{m.en || 'error'}</p><button type="button" id="rHome" onClick={() => phone.payHome()} className={BTN.plain}>back</button></>;
}
