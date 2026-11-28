import { useEffect, useRef, useState } from 'react';
import type { SnatchView } from '@/core/snatch/snatchModel';
import { phone, ladder, session } from '@/stores/live';
import { useModel } from '@/stores/useModel';
import { PhoneScreen } from '@/features/phone/PhoneSimulator';
import { SnatchPhone } from '@/features/snatch/SnatchPhone';
import { FitPhone, PhoneFrame } from '@/ui/PhoneFrame';
import { Badge } from '@/ui/Badge';
import { DecoLemon } from '@/ui/DecoLemon';

const MIRROR_TIMEOUT_MS = 8000;   // the snatch phone sends a heartbeat every 2 s

/** decorative lemons behind the phone: [left %, top %, width px, rotation deg, float delay s, variant, depth 0 front … 2 far] */
const LEMONS: Array<[number, number, number, number, number, 'whole' | 'slice', number]> = [
  [-4, 4, 170, -22, 0, 'whole', 0], [62, 2, 120, 24, 1.1, 'slice', 1], [74, 18, 150, -10, 0.4, 'whole', 0],
  [18, 20, 70, 40, 2.2, 'slice', 2], [-8, 34, 110, 16, 1.6, 'slice', 1], [80, 38, 90, 30, 2.8, 'whole', 2],
  [70, 54, 180, -28, 0.8, 'whole', 0], [2, 52, 140, 8, 1.9, 'whole', 0], [40, 46, 60, -15, 3.1, 'whole', 2],
  [-6, 72, 120, 34, 0.3, 'slice', 1], [58, 76, 130, -6, 2.5, 'slice', 0], [22, 86, 160, 20, 1.3, 'whole', 0],
  [84, 82, 80, -36, 3.4, 'whole', 2], [36, 6, 54, 12, 2.0, 'slice', 2],
];
const DEPTH = ['', 'opacity-80 blur-[1px]', 'opacity-55 blur-[2.5px]'];

/** lemons floating behind the phone; clipped to the phone column so they never cover the dashboard */
function Lemons() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {LEMONS.map(([x, y, w, rot, delay, variant, depth], i) => (
        <span key={i} className={`absolute animate-[lemon-float_8s_ease-in-out_infinite] ${DEPTH[depth]}`}
          style={{ left: `${x}%`, top: `${y}%`, width: w, animationDelay: `${delay}s`, animationDuration: `${7 + depth * 2}s`, ['--r' as string]: `${rot}deg`, zIndex: 2 - depth }}>
          <DecoLemon variant={variant} className="h-auto w-full drop-shadow-[0_14px_16px_rgb(120_90_0/0.22)]" />
        </span>
      ))}
    </div>
  );
}

export function PhoneColumn() {
  useModel(phone);
  useModel(session);
  const [mirror, setMirror] = useState<SnatchView | null>(null);
  const [taps, setTaps] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const [shake, setShake] = useState(0);
  const last = useRef(0), wasLocked = useRef(false), tapId = useRef(0);

  useEffect(() => session.on('mirror', (state) => { last.current = Date.now(); setMirror(state as SnatchView); }), []);
  useEffect(() => session.on('mirrorTap', ({ x, y }) => {
    const id = ++tapId.current;
    setTaps((t) => [...t, { id, x, y }]);
    setTimeout(() => setTaps((t) => t.filter((z) => z.id !== id)), 700);
  }), []);
  useEffect(() => session.on('reset', () => setMirror(null)), []);
  useEffect(() => {
    const t = setInterval(() => { if (last.current && Date.now() - last.current > MIRROR_TIMEOUT_MS) { last.current = 0; setMirror(null); } }, 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {   // recoil the frame the moment the real phone goes into lockdown
    const locked = !!mirror?.lockdown;
    if (locked && !wasLocked.current) setShake((s) => s + 1);
    wasLocked.current = locked;
  }, [mirror?.lockdown]);

  return (
    <section id="phoneCol" className="relative isolate flex min-h-0 flex-col items-center gap-3 overflow-hidden rounded-[2rem] py-2">
      <Lemons />
      <FitPhone className="relative z-10 min-h-0 w-full flex-1">
        <PhoneFrame id="phone" data-tier={phone.frameTier()} level={session.level} shakeKey={shake}>
          {mirror ? (
            <div className="mir-in absolute inset-0">
              <SnatchPhone view={mirror} taps={taps} />
              <span className="mir-tag absolute left-1/2 top-[54px] z-[70] -translate-x-1/2 animate-pulse"><Badge tone="danger" className="bg-[#c62828] text-white">● live · your real phone</Badge></span>
            </div>
          ) : <PhoneScreen phone={phone} ladder={ladder} />}
        </PhoneFrame>
      </FitPhone>
      <p id="phCap" className="sr-only">
        {mirror ? <>mirroring the real phone on <b className="text-ink">{location.host}/snatch</b></> : <>
          the customer's phone · <b className="text-ink">{phone.customer.name || 'Andreas Michael'}</b> · {phone.online ? <span className="font-semibold text-ok">● online</span> : <span className="text-danger">○ offline</span>} · click anything
        </>}
      </p>
    </section>
  );
}
