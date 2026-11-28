import { useEffect, useRef, useState } from 'react';
import type { SnatchView } from '@/core/snatch/snatchModel';
import { phone, ladder, session } from '@/stores/live';
import { useModel } from '@/stores/useModel';
import { PhoneScreen } from '@/features/phone/PhoneSimulator';
import { SnatchPhone } from '@/features/snatch/SnatchPhone';
import { FitPhone, PhoneFrame } from '@/ui/PhoneFrame';

const MIRROR_TIMEOUT_MS = 8000;   // the snatch phone sends a heartbeat every 2 s

/** The left column: the simulated customer phone, or the /snatch phone's live mirror while one is connected. */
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
  useEffect(() => { phone.mirroring = !!mirror; }, [mirror]);   // the hidden simulated phone stays quiet while a real phone is shown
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
    <section id="phoneCol" className="relative flex min-h-0 flex-col items-center gap-3 py-2">
      {/* a real phone is mirrored: a red live dot beside the frame, never over the screen */}
      {mirror && <span className="mir-tag absolute right-2 top-2 z-10 flex items-center gap-2 rounded-full bg-[#c62828] px-3 py-1.5 text-sm font-bold text-white"><i className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" />LIVE</span>}
      {/* the phone is the hero on the board: as big as the column allows, no tilt */}
      <FitPhone className="relative min-h-0 w-full flex-1" maxScale={1.35}>
        <PhoneFrame id="phone" data-tier={phone.frameTier()} level={session.level} shakeKey={shake} tilt={false}>
          {mirror ? (
            <div className="mir-in absolute inset-0">
              <SnatchPhone view={mirror} taps={taps} />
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
