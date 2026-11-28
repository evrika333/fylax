import { motion } from 'motion/react';
import { AudioLines, Check, HeartHandshake, Pause, PhoneCall, X as XIcon } from 'lucide-react';
import type { Overlay, Rich } from '@/core/phone/overlay';
import { LemonMark } from '@/ui/Logo';
import { cn } from '@/ui/cn';

const ICON = { pause: Pause, voice: AudioLines, heart: HeartHandshake, check: Check, block: XIcon, phone: PhoneCall };

/** text with bold runs ({ b: '…' }) */
const RichText = ({ r }: { r: Rich }) => <>{r.map((x, i) => (typeof x === 'string' ? <span key={i}>{x}</span> : <b key={i} className="font-bold">{x.b}</b>))}</>;

/** The full-screen Lemon intervention on the phone (L5 hold · L6 voice check · L7 guardian · the guardian's answer). */
export function LemonOverlay({ overlay: o }: { overlay: Overlay | null }) {
  const Icon = o ? ICON[o.icon] : Pause;
  return (
    <section
      id="phLemon"
      hidden={!o}
      data-kind={o?.kind || ''}
      className={cn('ph-lemon absolute inset-0 z-[47] flex flex-col overflow-y-auto px-6 pt-[70px] pb-10 text-white', o && 'k-' + o.kind, o?.scam && 'k-scam', o?.result && 'r-' + o.result, o?.voice?.speaking && 'speaking')}
      style={{ ['--c' as string]: `var(--lv${o?.level || 7})`, background: 'radial-gradient(120% 70% at 50% 0%, color-mix(in srgb, var(--c) 55%, #000), #0b0b0e 75%)' }}
    >
      {o && (
        <motion.div key={o.kind + (o.scam ? '-scam' : '') + (o.result || '')} initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 28 }} className="flex flex-1 flex-col">
          <div className="pl-tag flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-white/75"><LemonMark className="h-5 w-5" /> lemon · level {o.level} of 7</div>
          <div className="pl-ic mt-6 grid h-16 w-16 place-items-center rounded-[20px] bg-white/14"><Icon className="h-8 w-8" strokeWidth={2.4} /></div>
          <div className="pl-t mt-4 text-[28px] font-extrabold leading-tight tracking-[-0.02em]">{o.title}</div>
          {o.el && <div className="pl-el mt-1 text-[16px] text-white/70">{o.el}</div>}
          {o.body && <div className="pl-p mt-3 text-[15.5px] leading-relaxed text-white/90"><RichText r={o.body} /></div>}
          {o.wait && (
            <div className="pl-wait mt-4 flex items-center gap-3 rounded-[16px] bg-white/10 p-3 text-[14px]">
              <i className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              <span>waiting for {o.wait.name}…{o.wait.nobody && <small className="block text-white/60">no guardian screen open: open /guardian on another phone, or answer below (demo)</small>}</span>
            </div>
          )}
          {o.voice && (
            <div className="vc mt-5 flex flex-col items-center gap-3">
              <div className={cn('vc-orb flex h-16 items-center gap-1.5', o.voice.speaking && 'on')} aria-hidden>
                {[0, 1, 2, 3, 4].map((i) => <i key={i} className="w-2 rounded-full bg-white" style={{ height: o.voice!.speaking ? undefined : 10, animation: o.voice!.speaking ? `vc-bar .9s ${i * 0.12}s ease-in-out infinite` : undefined }} />)}
              </div>
              <div id="vcCap" key={o.voice.captionKey} className="vc-cap min-h-[3.2em] text-center text-[17px] font-semibold leading-snug animate-[app-in_.35s_var(--ease-out)]">{o.voice.caption}</div>
              <div id="vcMic" className="vc-mic text-[13px] text-white/70">{o.voice.mic}</div>
              <div id="vcHeard" className="vc-heard text-[13px] italic text-white/60">{o.voice.heard}</div>
              <div id="vcLog" className="vc-log flex w-full flex-col gap-1 text-[12.5px] text-white/60">{o.voice.log.map((l, i) => <div key={i} className={l.who}><b className="mr-1 text-white/85">{l.who === 'ai' ? 'Lemon' : 'you'}</b>{l.text}</div>)}</div>
            </div>
          )}
          {o.reasons.length > 0 && (
            <ul className="pl-r mt-4 flex flex-col gap-1.5">{o.reasons.map((p) => <li key={p.id} className="rounded-[12px] bg-white/8 px-3 py-2 text-[14px]">{p.label}<span className="block text-[12.5px] text-white/60">{p.hint}</span></li>)}</ul>
          )}
          <div className="pl-btns mt-auto grid gap-2 pt-5">
            {o.buttons.map((b, i) => (
              <button key={b.label + i} type="button" id={b.id} disabled={b.disabled} onClick={b.onClick}
                className={cn('bk-btn h-12 rounded-[14px] text-[16px] font-semibold transition-[transform,opacity] active:scale-[0.98] disabled:opacity-35', b.tone,
                  b.tone === 'red' ? 'bg-[#ff3b30]' : b.tone === 'pri' ? 'bg-white text-[#111]' : b.tone === 'ghost' ? 'bg-transparent text-white/80 ring-1 ring-white/25' : 'bg-white/16')}>
                {b.label}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </section>
  );
}
