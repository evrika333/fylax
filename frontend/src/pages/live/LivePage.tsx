import { useEffect, useState } from 'react';
import { Box, Network } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { session, player, phone } from '@/stores/live';
import { useModel } from '@/stores/useModel';
import { CallerSaid } from '@/features/live/CallerSaid';
import { ControlBar } from '@/features/live/ControlBar';
import { LevelHero } from '@/features/live/LevelHero';
import { MobileLanding } from '@/features/live/MobileLanding';
import { MotionStrip } from '@/features/live/MotionStrip';
import { PhoneColumn } from '@/features/live/PhoneColumn';
import { ScenarioBar } from '@/features/live/ScenarioBar';
import { TopBar } from '@/features/live/TopBar';
import { WipeToast } from '@/features/live/WipeToast';
import { BehaviourMap } from '@/features/live/map/BehaviourMap';
import { AmbientThreatGlow } from '@/ui/AmbientThreatGlow';
import { Card, CardHeader } from '@/ui/Card';
import { cn } from '@/ui/cn';

const isPhone = () => innerWidth <= 820 && matchMedia('(pointer: coarse)').matches;

/** The live demo: the customer's phone (left) and Lemon's live view of the session (right). */
export function LivePage() {
  useModel(session);
  const [landing, setLanding] = useState(isPhone);
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<'2d' | '3d'>('3d');   // the 3D threshold chart by default; the network map on request

  // the whole page darkens as the threat level rises (tokens in styles/app.css)
  useEffect(() => { document.documentElement.dataset.level = String(session.level); }, [session.level]);
  // a phone opening the site must not take the demo phone's slot
  useEffect(() => { if (!landing) phone.start(); }, [landing]);

  if (landing) return <MobileLanding onAnyway={() => setLanding(false)} />;
  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden px-4 pb-3 compact:gap-2 compact:pb-2">
      <TopBar session={session} />
      <main id="stage" className="grid min-h-0 grid-cols-[minmax(340px,31%)_minmax(0,1fr)] gap-5">
        <PhoneColumn />
        <section id="dash" className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 compact:gap-2">
          <LevelHero session={session} />
          <div className="grid min-h-0">
            <Card id="mapBox" className="flex min-h-0 flex-col">
              <CardHeader
                title="Behaviour map"
                note={mode === '3d' && !reduce ? 'each behaviour adds its weight to its level · a level is reached when its stack passes the ring · tiles = all 135 variables' : 'grows as things happen · dashed = likely next · click a level for all its patterns'}
                right={!reduce && (
                  <span className="flex rounded-full bg-surface-2 p-0.5" role="group" aria-label="map view">
                    {(['3d', '2d'] as const).map((m) => (
                      <button key={m} type="button" data-mode={m} onClick={() => setMode(m)} aria-pressed={mode === m}
                        className={cn('flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold uppercase', mode === m ? 'bg-surface text-ink shadow-sm' : 'text-muted')}>
                        {m === '2d' ? <Network className="h-3.5 w-3.5" /> : <Box className="h-3.5 w-3.5" />}{m === '3d' ? '3D chart' : 'network'}
                      </button>
                    ))}
                  </span>
                )}
              />
              <ScenarioBar session={session} player={player} />
              <MotionStrip session={session} />
              <BehaviourMap session={session} mode={reduce ? '2d' : mode} />
              <CallerSaid session={session} />
            </Card>
          </div>
        </section>
      </main>
      <ControlBar session={session} player={player} />
      <WipeToast session={session} />
      <AmbientThreatGlow />
    </div>
  );
}
