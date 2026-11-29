import { useEffect, useState } from 'react';
import { session, player, phone } from '@/stores/live';
import { useModel } from '@/stores/useModel';
import { ControlBar } from '@/features/live/ControlBar';
import { MobileLanding } from '@/features/live/MobileLanding';
import { LevelColumn } from '@/features/live/LevelColumn';
import { NeuralView } from '@/features/live/neural/NeuralView';
import { LemonView } from '@/features/live/LemonView';
import { PhoneColumn } from '@/features/live/PhoneColumn';
import { TopBar } from '@/features/live/TopBar';
import { WipeToast } from '@/features/live/WipeToast';
import { AmbientThreatGlow } from '@/ui/AmbientThreatGlow';
import { LemonBackdrop } from '@/ui/LemonBackdrop';
import { LevelFlash } from '@/ui/LevelFlash';
import { StoryEnding } from '@/features/live/StoryEnding';
import { logicFlag, neuralFlag } from '@/core/logic';
import { LogicMap } from '@/features/live/logic/LogicMap';

/** the session's level and behaviour meter as text only (screen readers, tests) */
function HiddenLevel({ session: s }: { session: typeof session }) {
  useModel(s);
  return (
    <div className="sr-only">
      <span id="lvNum" aria-live="polite">{s.level}</span>
      <span id="owner">{s.normality}% {s.normality >= 75 ? 'as usual' : s.normality >= 40 ? 'unusual behaviour' : 'not normal behaviour'}</span>
    </div>
  );
}

const isPhone = () => innerWidth <= 820 && matchMedia('(pointer: coarse)').matches;

/** The live demo: the customer's phone (left) and Lemon's live view of the session (right). */
export function LivePage() {
  useModel(session);
  useModel(logicFlag);
  useModel(neuralFlag);
  const logic = logicFlag.enabled;
  const [landing, setLanding] = useState(isPhone);

  // the whole page darkens as the threat level rises (tokens in styles/app.css)
  const level = session.level;
  useEffect(() => { document.documentElement.dataset.level = String(level); }, [level]);
  // a phone opening the site must not take the demo phone's slot
  useEffect(() => { if (!landing) phone.start(); }, [landing]);
  // L toggles the Logic map, N the neural view (not while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'l' || e.key === 'L') logicFlag.toggle();   // the Logic map in place of the live charts
      if (e.key === 'n' || e.key === 'N') neuralFlag.toggle();  // neural view ↔ the plain level line (lighter, for a weak laptop)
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
        <section id="dash" className="relative grid min-h-0 grid-rows-[minmax(0,1fr)] gap-3 compact:gap-2">
          {/* the level now lives in the vertical column on the right; the old top bar is gone, its
              level number and meter stay for screen readers (and the tests) */}
          <HiddenLevel session={session} />
          {/* the live view stays mounted under the Logic map (the tests and the trace keep running) */}
          <div className="relative grid min-h-0 grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 compact:gap-2">
            {neuralFlag.enabled ? <NeuralView session={session} player={player} /> : <LemonView session={session} player={player} />}
            <LevelColumn session={session} />
          </div>
          {logic && <div className="absolute inset-0 z-20 grid"><LogicMap session={session} /></div>}
          <StoryEnding session={session} />
        </section>
      </main>
      <ControlBar session={session} player={player} />
      <WipeToast session={session} />
      <AmbientThreatGlow />
      <LevelFlash level={session.level} />
    </div>
  );
}
