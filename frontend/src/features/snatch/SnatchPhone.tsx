import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeftRight, ChevronLeft, CreditCard, Delete, FileText, Lock, PhoneCall, PhoneOff, Settings2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { ARTICLE, type BankView, type SnatchModel, type SnatchView } from '@/core/snatch/snatchModel';
import { NewsArticle } from '@/features/news/NewsArticle';
import { hhmm } from '@/core/format';
import { LemonMark } from '@/ui/Logo';
import { AppIcon } from '@/ui/ios/AppIcon';
import { HomeIndicator, StatusBar, Wallpaper } from '@/ui/ios/StatusBar';
import { cn } from '@/ui/cn';

/**
 * The /snatch phone, drawn from a SnatchView. With a model it is the real, interactive phone; without
 * one it is a display-only mirror (the laptop's phone frame and the bank view).
 */
export function SnatchPhone({ view: v, model, taps = [], device = false }: { view: SnatchView; model?: SnatchModel; taps?: Array<{ id: number; x: number; y: number }>; device?: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const m = model;
  const light = v.screen !== 'home' && !v.lockdown && !v.calling;
    // on the real phone, iOS draws its own status bar: pad by the safe area instead of drawing a fake one
  const top = device ? 'max(env(safe-area-inset-top), 14px)' : '54px';
  return (
    <div className={cn('absolute inset-0 overflow-hidden bg-black', !m && 'pointer-events-none')} style={{ ['--top' as string]: top }}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={v.screen} className="absolute inset-0" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
          {v.screen === 'home' && <Home v={v} m={m} now={now} />}
          {v.screen === 'bank' && <Bank v={v} m={m} />}
          {v.screen === 'phone' && <Recents m={m} />}
          {v.screen === 'messages' && <Messages v={v} m={m} />}
          {v.screen === 'photos' && <Photos />}
          {v.screen === 'news' && <News v={v} m={m} />}
        </motion.div>
      </AnimatePresence>
      {!device && <StatusBar tone={light ? 'dark' : 'light'} time={hhmm(now)} />}
      {v.calling && <Calling name={v.calling} onEnd={() => m?.call(null)} />}
      {v.notice && <LemonNotice notice={v.notice} onClose={() => m?.dismissNotice()} />}
      {v.tip && !v.ibanCheck && <Tip tip={v.tip} onClose={() => m?.closeTip()} onStop={() => m?.stopAfterTip()} />}
      {v.ibanCheck && <IbanCheck check={v.ibanCheck} onAnswer={(yes) => m?.answerIban(yes)} />}
      {v.blocked && <Blocked b={v.blocked} onCall={() => m?.callGuardian()} onClose={() => m?.closeBlocked()} />}
      {v.moneyLock && !v.block && <MoneyLock ml={v.moneyLock} onOk={() => m?.dismissMoneyLock()} />}
      <AnimatePresence>{v.block && <Lockdown key="lockdown" block={v.block} onKey={(k) => m?.pinKey(k)} />}</AnimatePresence>
      {!v.block && <HomeIndicator tone={light ? 'dark' : 'light'} onClick={() => m?.goHome()} />}
      {taps.map((t) => <i key={t.id} aria-hidden className="pointer-events-none absolute z-[90] h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-lemon bg-lemon/50 animate-[tap-ripple_.7s_ease-out_forwards]" style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }} />)}
    </div>
  );
}

function Home({ v, m, now }: { v: SnatchView; m?: SnatchModel; now: Date }) {
  const clockTaps = useRef<number[]>([]);
  const onClock = () => {   // hidden fallback: triple-tap the clock = simulate the grab
    const t = Date.now();
    clockTaps.current = [...clockTaps.current.filter((x) => t - x < 900), t];
    if (clockTaps.current.length >= 3) m?.fakeGrab();
  };
  return (
    <section id="sHome" className="absolute inset-0 flex flex-col px-6 pt-[var(--top)] text-white">
      <Wallpaper />
      <div className="relative mt-8 text-center">
        <div id="hdate" className="text-[19px] font-medium opacity-90">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div id="hclk" onClick={onClock} className="text-[88px] font-semibold leading-none tracking-[-0.04em] tabular">{hhmm(now)}</div>
      </div>
      <button type="button" id="lemCard" onClick={() => void m?.start()}
        className={cn('lem-card relative mt-7 flex items-center gap-3 rounded-[24px] bg-white/14 p-3.5 text-left backdrop-blur-xl', v.protection.on ? 'on' : 'off ring-2 ring-lemon/70 animate-[lemon-nudge_2s_ease-in-out_infinite]', v.lockdown && 'bg-[#ff3b30]/30 ring-2 ring-[#ff3b30]')}>
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-white"><LemonMark className="h-9 w-9" /></span>
        <span className="min-w-0 text-[14px] leading-snug">
          <b id="lemT" className="font-semibold text-lemon">Lemon</b>{v.protection.on && <span className="text-[#ffe066]"> · <ShieldCheck className="inline h-3.5 w-3.5 align-[-2px]" /> protection on</span>}<br />
          <small id="lemS" className="text-[13px] opacity-90">{v.protection.sub}</small>
        </span>
      </button>
      <div className="apps relative mt-8 grid grid-cols-4 gap-y-6">
        <AppIcon kind="phone" label="Phone" id="aPhone" onClick={() => m?.openApp('phone')} />
        <AppIcon kind="messages" label="Messages" id="aMsgs" onClick={() => m?.openApp('messages')} />
        <AppIcon kind="bank" label="BoC" id="aBank" onClick={() => m?.openApp('bank')} />
        <AppIcon kind="photos" label="Photos" id="aPhotos" onClick={() => m?.openApp('photos')} />
        <AppIcon kind="news" label="News" id="aNews" onClick={() => m?.openApp('news')} />
      </div>
      {v.lockdown && <div className="ld-banner relative mt-6 rounded-[16px] bg-[#ff3b30] p-3 text-center text-[15px] font-bold animate-[ld-pulse_1.6s_ease-in-out_infinite]">🔒 Lemon lockdown · money actions locked</div>}
    </section>
  );
}

/**
 * Scroll mirroring: on the real phone, report how far this screen is scrolled; in a mirror, follow it.
 * The position is a fraction (0 top … 1 bottom), so different screen heights still line up.
 */
function useMirrorScroll(key: string, v: SnatchView, m?: SnatchModel) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !m) return;
    const onScroll = () => { const max = el.scrollHeight - el.clientHeight; m.setScroll(key, max > 0 ? el.scrollTop / max : 0); };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [key, m]);
  useEffect(() => {
    const el = ref.current;
    if (!el || m || v.scroll?.key !== key) return;
    el.scrollTo({ top: v.scroll.r * (el.scrollHeight - el.clientHeight), behavior: 'smooth' });
  }, [key, m, v.scroll?.key, v.scroll?.r]);
  return ref;
}

const nav = (title: string, onBack?: () => void, backId?: string) => (
  <header className="grid grid-cols-[60px_1fr_60px] items-center px-2 pb-2 text-[#111]">
    <button type="button" id={backId} onClick={onBack} className="flex items-center text-[#0a84ff]" aria-label="back"><ChevronLeft className="h-7 w-7" strokeWidth={2.4} /></button>
    <b className="text-center text-[17px] font-semibold">{title}</b><span />
  </header>
);

function Recents({ m }: { m?: SnatchModel }) {
  const rows: Array<[string, string, string]> = [['Eleni Michael', 'daughter · mobile', '13:12'], ['Mum', 'home', 'Yesterday'], ['Bank of Cyprus', '22 12 80 00', 'Thursday'], ['Kostas (work)', 'mobile', 'Tuesday']];
  return (
    <section id="sPhone" className="absolute inset-0 flex flex-col bg-white pt-[var(--top)]">
      {nav('Phone', () => m?.goHome())}
      <h2 className="px-4 pb-1 text-[30px] font-bold text-[#111]">Recents</h2>
      <ul className="px-4">{rows.map(([n, s, t]) => (
        <li key={n} data-call={n} onClick={() => m?.call(n)} className="grid cursor-pointer grid-cols-[1fr_auto] border-b border-black/8 py-3"><b className="text-[16px] font-semibold text-[#111]">{n}</b><span className="row-span-2 self-center text-[13px] text-black/45">{t}</span><small className="text-[13px] text-black/50">{s}</small></li>
      ))}</ul>
    </section>
  );
}

function Calling({ name, onEnd }: { name: string; onEnd: () => void }) {
  return (
    <div id="calling" className="calling absolute inset-0 z-[85] flex flex-col items-center justify-center gap-2 bg-[linear-gradient(180deg,#26334f,#0d1220)] text-white">
      <small className="text-white/60">calling…</small><b id="callWho" className="text-[32px] font-normal">{name}</b>
      <button type="button" id="callEnd" onClick={onEnd} className="mt-20 grid h-[74px] w-[74px] place-items-center rounded-full bg-[#ff3b30]" aria-label="end call"><PhoneOff className="h-8 w-8" /></button>
    </div>
  );
}

function Messages({ v, m }: { v: SnatchView; m?: SnatchModel }) {
  const threadScroll = useMirrorScroll('thread-' + v.thread, v, m);
  const [text, setText] = useState('');
  const th = v.threads[v.thread];
  const send = () => { m?.sendMessage(text); setText(''); };
  return (
    <section id="sMsgs" className="absolute inset-0 flex flex-col bg-white pt-[var(--top)] text-[#111]">
      <div id="msList" hidden={!!th}>
        {nav('Messages', () => m?.goHome())}
        <ul>{v.threads.map((t, i) => {
          const last = t.msgs[t.msgs.length - 1];
          return (
            <li key={t.name} data-thread={i} onClick={() => m?.openThread(i)} className="grid cursor-pointer grid-cols-[46px_1fr] items-center gap-3 border-b border-black/8 px-4 py-3">
              <span className="grid h-[46px] w-[46px] place-items-center rounded-full bg-[linear-gradient(180deg,#a5adbb,#858c99)] text-[18px] font-semibold text-white">{t.name[0]}</span>
              <span className="min-w-0"><b className="block text-[16px] font-semibold">{t.name}</b><small className="block truncate text-[14px] text-black/50">{last?.[0]}</small></span>
            </li>
          );
        })}</ul>
      </div>
      {th && (
        <div id="msThread" className="flex min-h-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b border-black/8 px-2 pb-2"><button type="button" id="msBack" onClick={() => m?.openThread(-1)} className="text-[#0a84ff]" aria-label="back"><ChevronLeft className="h-7 w-7" /></button><b id="thName" className="text-[17px]">{th.name}</b></header>
          <div ref={threadScroll as React.RefObject<HTMLDivElement>} id="thBody" className="th-b flex flex-1 flex-col gap-1.5 overflow-y-auto px-4 py-3">
            {th.msgs.map(([t, me], i) => <p key={i} className={cn('max-w-[78%] rounded-[20px] px-3.5 py-2 text-[15.5px]', me ? 'me self-end bg-[#0a84ff] text-white' : 'self-start bg-[#e9e9eb]')}>{t}</p>)}
          </div>
          <div className="th-in flex gap-2 px-3 pb-9 pt-2">
            <input id="msIn" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} placeholder="iMessage" autoComplete="off" className="flex-1 rounded-full border border-black/15 px-4 py-2 text-[16px]" />
            <button type="button" id="msSend" onClick={send} className="grid h-10 w-10 place-items-center rounded-full bg-[#0a84ff] text-white" aria-label="send">↑</button>
          </div>
        </div>
      )}
    </section>
  );
}

function Photos() {
  return (
    <section id="sPhotos" className="absolute inset-0 bg-white pt-[var(--top)]">
      <h2 className="px-4 pb-2 pt-2 text-[30px] font-bold text-[#111]">Photos</h2>
      <div className="pgrid grid grid-cols-3 gap-[3px]">{[12, 35, 200, 160, 280, 45, 190, 330, 95, 20, 220, 140, 300, 60, 175].map((h) => <i key={h} className="aspect-square" style={{ background: `linear-gradient(135deg, hsl(${h} 60% 55%), hsl(${h + 40} 55% 30%))` }} />)}</div>
    </section>
  );
}

const TILES: Array<[BankView, string, typeof FileText]> = [['statement', 'Statement', FileText], ['transfer', 'Transfer', ArrowLeftRight], ['limits', 'Limits', Settings2], ['cards', 'Cards', CreditCard]];

/** a bank form's result line (ok / refused) */
const msg = (x: SnatchView['sendMsg'], id: string) => x && <p id={id} className={cn('msg rounded-[12px] p-3 text-[14px]', x.ok ? 'ok bg-[#fff6cc] text-[#6b5300]' : 'bg-[#fdecea] text-[#a3261b]')}>{x.text}</p>;

function Bank({ v, m }: { v: SnatchView; m?: SnatchModel }) {
  const bankScroll = useMirrorScroll('bank-' + v.bankView, v, m);
  const field = (id: 'tName' | 'tIban' | 'tAmt', key: 'name' | 'iban' | 'amount', label: string, extra: Record<string, string> = {}) => (
    <FormField key={id} id={id} label={label} value={v.form[key]} focused={v.focus === id} extra={extra} m={m} fieldKey={key} />
  );
  return (
    <section id="sBank" className="bank absolute inset-0 flex flex-col bg-[#f3f5fa] pt-[var(--top)] text-[#0f1a33]">
      {v.lockdown && <div className="ld-banner mx-4 mb-2 rounded-[14px] bg-[#ff3b30] p-2.5 text-center text-[14px] font-bold text-white animate-[ld-pulse_1.6s_ease-in-out_infinite]">🔒 Lemon lockdown · payments locked</div>}
      <header className="flex items-center gap-2 px-4 pb-2">
        {v.bankView !== 'home' && <button type="button" id="bkBack" onClick={() => m?.go('home')} className="text-[#123a9c]" aria-label="back"><ChevronLeft className="h-7 w-7" /></button>}
        <b className="text-[19px]">Bank of Cyprus</b><span className="tag rounded-md border border-black/15 px-1.5 text-[10px] font-semibold uppercase text-black/50">demo bank</span>
      </header>
      <div ref={bankScroll as React.RefObject<HTMLDivElement>} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-10">
        {v.bankView === 'home' && (<>
          <div className="acct rounded-[22px] bg-[linear-gradient(150deg,#123a9c,#2b5bd7)] p-5 text-white shadow-[0_14px_30px_-12px_#123a9c]">
            <small className="text-[12px] text-white/75">Current account · Andreas Michael</small>
            <div id="bal" className="mt-2 text-[36px] font-bold tracking-[-0.02em] tabular">€4,820.00</div>
            <small className="text-[12px] text-white/70 tabular">CY17 0020 0128 0000 0012 0052 7600</small>
          </div>
          <div className="grid grid-cols-2 gap-3">{TILES.map(([k, t, Icon]) => (
            <button key={k} type="button" data-go={k} onClick={() => m?.go(k)} className="flex flex-col items-center gap-2 rounded-[18px] bg-white py-5 text-[14px] font-semibold shadow-sm"><Icon className="h-7 w-7 text-[#123a9c]" />{t}</button>
          ))}</div>
        </>)}
        {v.bankView === 'statement' && (<>
          <h3 className="text-[20px] font-bold">Recent activity</h3>
          <ul className="overflow-hidden rounded-[16px] bg-white">{[['EAC electricity', '−€84.20'], ['Alphamega', '−€61.35'], ['Salary', '+€2,150.00'], ['Cyta', '−€39.00']].map(([a, b]) => (
            <li key={a} className="flex justify-between border-b border-black/6 px-4 py-3 last:border-0"><span>{a}</span><b className={cn('tabular', b.startsWith('+') && 'text-[#8a6d00]')}>{b}</b></li>
          ))}</ul>
        </>)}
        {v.bankView === 'limits' && (<>
          <h3 className="text-[20px] font-bold">Daily transfer limit</h3><p className="text-black/55">Now: €2,000</p>
          <button type="button" id="bLimit" onClick={() => m?.raiseLimit()} className="h-12 rounded-[14px] bg-[#123a9c] font-semibold text-white">Raise to €10,000</button>
          {msg(v.limitMsg, 'limMsg')}
        </>)}
        {v.bankView === 'cards' && <><h3 className="text-[20px] font-bold">Cards</h3><p className="text-black/55">Visa Debit ···· 4417 · active</p></>}
        {v.bankView === 'transfer' && (<>
          <h3 className="text-[20px] font-bold">New transfer</h3>
          {field('tName', 'name', 'Payee name', { placeholder: 'e.g. N. Petrou' })}
          {field('tIban', 'iban', 'IBAN', { placeholder: 'CY..', autoCapitalize: 'characters' })}
          {field('tAmt', 'amount', 'Amount (€)', { inputMode: 'decimal', placeholder: '0.00' })}
          {v.warnSend && <p id="warnSend" className="rounded-[12px] bg-[#fdecea] p-3 text-[14px] font-semibold text-[#a3261b]">Lemon advises you not to send this payment.</p>}
          {v.warnSend && <button type="button" id="bCancel" onClick={() => m?.cancelPayment()} className="h-12 rounded-[14px] bg-[#1f7a3d] font-semibold text-white">Cancel payment</button>}
          <button type="button" id="bSend" onClick={() => m?.sendMoney()} className={cn('h-12 rounded-[14px] font-semibold text-white', v.warnSend ? 'bg-[#c62828]' : 'bg-[#123a9c]')}>{v.warnSend ? 'Send anyway' : 'Send'}</button>
          {msg(v.sendMsg, 'sendMsg')}
        </>)}
      </div>
    </section>
  );
}

function MoneyLock({ ml, onOk }: { ml: NonNullable<SnatchView['moneyLock']>; onOk: () => void }) {
  return (
    <div id="lock" className="lock absolute inset-0 z-[70] grid place-items-center bg-black/65 p-6 animate-[fade-in_.25s_ease-out]">
      <div className="flex max-w-[340px] flex-col items-center gap-2.5 rounded-[24px] border-t-[6px] border-[#c62828] bg-white p-6 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-[16px] shadow-md"><LemonMark className="h-11 w-11" /></span>
        <h3 id="lkT" className="text-[21px] font-bold text-[#c62828]">{ml.title}</h3>
        <p id="lkS" className="text-[14px] text-[#3b4152]">{ml.text}</p>
        <p id="lkG" className={cn('text-[14px] font-bold', ml.approved ? 'text-[#6b5300]' : 'text-[#c62828]')}>{ml.guardian}</p>
        <button type="button" id="lkOk" onClick={onOk} className="mt-1 h-11 w-full rounded-[14px] bg-[#eef0f5] font-semibold text-[#123a9c]">ok</button>
      </div>
    </div>
  );
}

/** The lockdown: dramatic but clean. 3D shield, "Phone secured", passcode, guardian status. */
function Lockdown({ block, onKey }: { block: NonNullable<SnatchView['block']>; onKey: (k: string) => void }) {
  return (
    <motion.div id="block" className="block absolute inset-0 z-[80] flex flex-col justify-between px-7 pb-8 pt-16 text-center text-white"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.04 }} transition={{ duration: 0.35 }}
      style={{ background: 'radial-gradient(120% 70% at 50% 0%, #6b1010, #140708 72%)' }}>
      <div className="flex flex-col items-center">
        <div className="[perspective:600px]">
          <motion.div initial={{ rotateY: -160, scale: 0.4, opacity: 0 }} animate={{ rotateY: 0, scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 140, damping: 14, delay: 0.1 }}
            className="relative grid h-24 w-24 place-items-center rounded-[28px] bg-[linear-gradient(160deg,#ff5b4d,#b31212)] shadow-[0_18px_50px_-10px_#ff3b30] [transform-style:preserve-3d]">
            <Lock className="h-11 w-11" strokeWidth={2.4} />
            <span aria-hidden className="absolute inset-0 rounded-[28px] ring-2 ring-white/25 animate-[ring-wave_2.4s_ease-out_infinite]" />
          </motion.div>
        </div>
        <motion.h3 initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.35 }} className="mt-6 text-[30px] font-extrabold tracking-[-0.02em]">Phone secured</motion.h3>
        <div className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-[0.16em] text-white/65"><LemonMark className="h-4 w-4" /> Lemon lockdown</div>
        <p id="blMsg" className="mt-3 text-[15.5px] text-[#f4d6d2]">{block.msg}</p>
        <motion.div key={block.shake} id="pinDots" animate={block.shake ? { x: [0, -12, 10, -7, 4, 0] } : {}} transition={{ duration: 0.38 }} className={cn('pin-dots mt-6 flex gap-5', block.shake > 0 && 'bad')}>
          {[0, 1, 2, 3].map((i) => <i key={i} className={cn('h-3.5 w-3.5 rounded-full border-2 transition-colors', i < block.digits ? 'f border-white bg-white' : block.shake ? 'border-[#ff8a7a]' : 'border-white')} />)}
        </motion.div>
        <p id="blG" className="mt-4 min-h-[1.4em] text-[14px] font-bold text-[#ffd2cc]">{block.guardian}</p>
      </div>
      <div className="pad mx-auto grid grid-cols-3 gap-x-7 gap-y-4">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) => k === '' ? <span key="sp" /> : (
          <button key={k} type="button" data-k={k} onClick={() => onKey(k)} className={cn('grid h-[76px] w-[76px] place-items-center rounded-full text-[30px] font-normal active:bg-white/35', k === 'del' ? 'del bg-transparent' : 'bg-white/14')} aria-label={k === 'del' ? 'delete' : k}>
            {k === 'del' ? <Delete className="h-7 w-7" /> : k}
          </button>
        ))}
      </div>
    </motion.div>
  );
}

/** The News app: an investment article (the demo's lure). */
function News({ v, m }: { v: SnatchView; m?: SnatchModel }) {
  const ref = useMirrorScroll('news', v, m);
  return (
    <section ref={ref as React.RefObject<HTMLElement>} id="sNews" className="absolute inset-0 flex flex-col overflow-y-auto bg-white pt-[var(--top)] text-[#111]">
      {nav('Cyprus Money Daily', () => m?.goHome())}
      <NewsArticle onCopy={() => m?.onCopy()} />
    </section>
  );
}

/** A Lemon notification banner at the top of the phone. */
const NOTICE_RING = { info: 'ring-[#f5c400]', warn: 'ring-[#f08c00] ring-[3px]', stop: 'ring-[#e03131] ring-[3px]' };
function LemonNotice({ notice, onClose }: { notice: NonNullable<SnatchView['notice']>; onClose: () => void }) {
  const tone = notice.tone || 'warn';
  return (
    <motion.button type="button" id="lemonNotice" data-tone={tone} onClick={onClose} initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      className={cn('absolute inset-x-2.5 top-[calc(var(--top)+4px)] z-[75] grid grid-cols-[38px_1fr] gap-x-2.5 rounded-[22px] bg-[rgb(245_245_247/0.95)] p-3 text-left text-[#111] shadow-[0_8px_30px_rgb(0_0_0/0.3)] ring-2 backdrop-blur-xl', NOTICE_RING[tone])}>
      <span className="row-span-2 grid h-[38px] w-[38px] place-items-center rounded-[10px] bg-white"><LemonMark className="h-8 w-8" /></span>
      <b className="text-[14px]">{notice.title}</b>
      <span className="text-[13.5px] leading-snug">{notice.body}</span>
    </motion.button>
  );
}

/** Level 4: a transfer to a new recipient right after the article. A tip that stays up until it has been read. */
function Tip({ tip: t, onClose, onStop }: { tip: NonNullable<SnatchView['tip']>; onClose: () => void; onStop: () => void }) {
  const locked = t.left > 0;
  return (
    <motion.div id="lemonTip" initial={{ y: '100%' }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}
      className="absolute inset-x-0 bottom-0 z-[78] rounded-t-[28px] bg-white px-6 pb-10 pt-5 text-[#111] shadow-[0_-12px_40px_rgb(0_0_0/0.3)]">
      <span className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-black/50"><LemonMark className="h-5 w-5" /> Lemon · a tip</span>
      <h3 className="mt-3 text-[22px] font-extrabold leading-tight">Paying someone new, right after an article?</h3>
      <ul className="mt-4 grid gap-2 rounded-2xl bg-[#fff1d6] p-4 text-[14.5px] leading-relaxed">
        <li>• Real investments don't ask you to wire money to an IBAN printed in an article.</li>
        <li>• Nobody can guarantee €{ARTICLE.stake} → €{ARTICLE.payout} in {ARTICLE.days} days, lemons or not.</li>
        <li>• "Only a few left" is there to rush you. Take your time.</li>
      </ul>
      {/* a decision point: the safe answer calms Lemon down, carrying on keeps the level */}
      <button type="button" id="tipStop" disabled={locked} onClick={onStop} className="mt-5 h-12 w-full rounded-[14px] bg-[#1f7a3d] text-[16px] font-bold text-white disabled:opacity-35">{locked ? `read this · ${t.left} s` : "Stop, don't pay"}</button>
      <button type="button" id="tipOk" disabled={locked} onClick={onClose} className="mt-2 h-11 w-full rounded-[14px] bg-[#eef0f5] text-[15px] font-semibold text-[#111] disabled:opacity-35">I understand, continue</button>
    </motion.div>
  );
}

/** After the article's IBAN is pasted: where is it from? The answers unlock only after the facts have been read. */
function IbanCheck({ check: c, onAnswer }: { check: NonNullable<SnatchView['ibanCheck']>; onAnswer: (fromArticle: boolean) => void }) {
  const locked = c.left > 0;
  return (
    <motion.div id="ibanCheck" initial={{ y: '100%' }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}
      className="absolute inset-x-0 bottom-0 z-[78] rounded-t-[28px] bg-white px-6 pb-10 pt-5 text-[#111] shadow-[0_-12px_40px_rgb(0_0_0/0.3)]">
      <span className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-black/50"><LemonMark className="h-5 w-5" /> Lemon</span>
      <h3 className="mt-3 text-[22px] font-extrabold leading-tight">Is this IBAN from the article you just read?</h3>
      <div className="mt-4 rounded-2xl bg-[#fff6cc] p-4 text-[14.5px] leading-relaxed">
        <b className="block">Read this first</b>
        €{ARTICLE.stake} → €{ARTICLE.payout} in {ARTICLE.days} days is a <b>75% return</b>. No real investment can promise that.
        Sponsored articles with "guaranteed" returns and a bank account to pay into are how investment scams work.
      </div>
      <div className="mt-5 grid gap-2.5">
        <button type="button" id="ibanYes" disabled={locked} onClick={() => onAnswer(true)} className="h-12 rounded-[14px] bg-[#111] text-[16px] font-bold text-white disabled:opacity-35">Yes, it's from the article</button>
        <button type="button" id="ibanNo" disabled={locked} onClick={() => onAnswer(false)} className="h-12 rounded-[14px] bg-[#eef0f5] text-[16px] font-bold disabled:opacity-35">No, I know this payee</button>
        <span id="ibanLock" className="text-center text-[13px] text-black/50">{locked ? `you can answer in ${c.left} s` : ' '}</span>
      </div>
    </motion.div>
  );
}

/** Send anyway: blocked through the banks' shared scam-account API; only a guardian call can release it. */
function Blocked({ b, onCall, onClose }: { b: NonNullable<SnatchView['blocked']>; onCall: () => void; onClose: () => void }) {
  const done = b.stage !== 'blocked';
  return (
    <motion.div id="blocked" data-stage={b.stage} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 z-[80] flex flex-col px-7 pb-10 pt-16 text-white"
      style={{ background: b.stage === 'approved' ? 'radial-gradient(120% 70% at 50% 0%, #5a4a00, #120f02 72%)' : 'radial-gradient(120% 70% at 50% 0%, #6b1010, #140708 72%)' }}>
      <span className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.16em] text-white/70"><LemonMark className="h-5 w-5" /> Lemon</span>
      <span className="mt-6 grid h-16 w-16 place-items-center rounded-[20px] bg-white/14"><ShieldAlert className="h-8 w-8" /></span>
      <h3 className="mt-5 text-[27px] font-extrabold leading-tight">{b.stage === 'approved' ? 'Eleni approved it' : b.stage === 'refused' ? 'Eleni blocked it' : 'Payment blocked'}</h3>
      <p className="mt-3 text-[15.5px] leading-relaxed text-white/85">
        {b.stage === 'blocked' && <>Paying an IBAN from a "guaranteed return" article, after Lemon's warnings, is how investment scams work. Lemon stopped it. Your €{b.amount} did not leave.</>}
        {b.stage === 'approved' && <>After talking to you, Eleni approved this payment.</>}
        {b.stage === 'refused' && <>After talking to you, Eleni blocked this payment. Your €{b.amount} is safe.</>}
      </p>
      {b.stage === 'blocked' && b.reports > 0 && <p id="confirmReg" className="mt-3 text-[13.5px] text-white/65">Confirmed by the banks' shared register: reported {b.reports} times by {b.banks} banks ({b.kind}).</p>}
      {!done && <p className="mt-4 rounded-2xl bg-white/10 p-4 text-[15px]">To release it, <b>call your guardian</b>. She sees what Lemon noticed and decides with you.</p>}
      <div className="mt-auto grid gap-2.5">
        {!done && <button type="button" id="callGuardian" onClick={onCall} className="flex h-13 items-center justify-center gap-2 rounded-[14px] bg-white py-3.5 text-[17px] font-bold text-[#111]"><PhoneCall className="h-5 w-5" /> Call Eleni</button>}
        <button type="button" id="blockedClose" onClick={onClose} className="h-13 rounded-[14px] bg-white/16 py-3.5 text-[17px] font-bold">{done ? 'OK' : "Don't send"}</button>
      </div>
    </motion.div>
  );
}

/**
 * A transfer-form field. It keeps its own value while typing (every keystroke counts, no lag) and
 * reports it to the model; a display-only mirror just shows the model's value.
 */
function FormField({ id, label, value, focused, extra, m, fieldKey }: {
  id: 'tName' | 'tIban' | 'tAmt'; label: string; value: string; focused: boolean; extra: Record<string, string>; m?: SnatchModel; fieldKey: 'name' | 'iban' | 'amount';
}) {
  const [local, setLocal] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== ref.current) setLocal(value); }, [value]);   // outside changes (a reset)
  return (
    <label className="block text-[12.5px] font-semibold text-black/55">{label}
      <input ref={ref} id={id} value={m ? local : value} autoComplete="off" autoCorrect="off" spellCheck={false} {...extra}
        onChange={(e) => { setLocal(e.target.value); m?.setField(fieldKey, e.target.value); }} onFocus={() => m?.setFocus(id)}
        onPaste={() => m?.onPaste(id)}
        onInput={(e) => { const ne = e.nativeEvent as InputEvent; m?.onKey(id, ne.inputType, ne.data); }}
        className={cn('mt-1 block w-full rounded-[12px] border bg-white px-3 py-3 text-[17px] text-[#0f1a33]', focused ? 'border-[#2b5bd7] ring-2 ring-[#2b5bd7]/25' : 'border-black/12')} />
    </label>
  );
}
