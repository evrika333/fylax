import { useEffect, useState } from 'react';
import { session, player, phone } from '@/stores/live';
import { useModel } from '@/stores/useModel';
import { ControlBar } from '@/features/live/ControlBar';
import { LevelHero } from '@/features/live/LevelHero';
import { MobileLanding } from '@/features/live/MobileLanding';
import { BankView } from '@/features/live/BankView';
import { LemonView } from '@/features/live/LemonView';
import { PhoneColumn } from '@/features/live/PhoneColumn';
import { TopBar } from '@/features/live/TopBar';
import { WipeToast } from '@/features/live/WipeToast';
import { AmbientThreatGlow } from '@/ui/AmbientThreatGlow';
import { LemonBackdrop } from '@/ui/LemonBackdrop';
import { LevelFlash } from '@/ui/LevelFlash';
import { StoryEnding } from '@/features/live/StoryEnding';
import { XrayFlights } from '@/features/live/xray/XrayFlights';
import { XrayHero } from '@/features/live/xray/XrayHero';
import { xrayFlag } from '@/core/xray';

const isPhone = () => innerWidth <= 820 && matchMedia('(pointer: coarse)').matches;

/** The live demo: the customer's phone (left) and Lemon's live view of the session (right). */
export function LivePage() {
  useModel(session);
  useModel(xrayFlag);
  const xray = xrayFlag.enabled;
  const [landing, setLanding] = useState(isPhone);

  // the whole page darkens as the threat level rises (tokens in styles/app.css)
  const level = session.level;
  useEffect(() => { document.documentElement.dataset.level = String(level); }, [level]);
  // a phone opening the site must not take the demo phone's slot
  useEffect(() => { if (!landing) phone.start(); }, [landing]);
  // X toggles the X-ray (the tanks + flights) and the plain level bar (not while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if ((e.key === 'x' || e.key === 'X') && !e.metaKey && !e.ctrlKey && !e.altKey && !t?.closest('input, textarea, select, [contenteditable]')) xrayFlag.toggle();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  if (landing) return <MobileLanding onAnyway={() => setLanding(false)} />;
  return (
    <div className="relative isolate grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden px-4 pb-3 compact:gap-2 compact:pb-2">
      <LemonBackdrop />
      <TopBar session={session} />
      <main id="stage" className="grid min-h-0 grid-cols-[minmax(360px,38%)_minmax(0,1fr)] gap-5 compact:gap-3">
        <PhoneColumn />
        <section id="dash" className="relative grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 compact:gap-2">
          {xray ? <XrayHero session={session} /> : <LevelHero session={session} />}
          <div className="grid min-h-0 grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-3 compact:gap-2">
            <LemonView session={session} player={player} />
            <BankView session={session} />
          </div>
          <StoryEnding session={session} />
        </section>
      </main>
      <ControlBar session={session} player={player} />
      <WipeToast session={session} />
      <AmbientThreatGlow />
      <LevelFlash level={session.level} />
      {xray && <XrayFlights session={session} />}
    </div>
  );
}
