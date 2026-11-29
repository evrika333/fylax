import { AnimatePresence, motion } from 'motion/react';
import { Check, Landmark, ShieldCheck, UserRound } from 'lucide-react';
import { OWNER_LOCK } from '@/data/levels';
import { PATTERN, type SessionModel } from '@/core/session';
import { bites, tanks, type Tank } from '@/core/xray';
import { useModel } from '@/stores/useModel';
import { behaviourIcon, LV_HEX } from '@/ui/behaviourIcon';
import { Card } from '@/ui/Card';
import { ThreatLevelBar } from '@/ui/ThreatLevelBar';
import { cn } from '@/ui/cn';

/** a token's flight from the phone takes this long; a new block drops in once it lands */
export const FLIGHT_S = 0.8;

/**
 * The X-ray hero: the 7 levels, and under each one a tank that fills with the behaviours seen
 * (block height = the behaviour's weight). A level is reached when its tank crosses the line.
 * Next to it, the owner meter with a bite per behaviour that took it down.
 */
export function XrayHero({ session }: { session: SessionModel }) {
  useModel(session);
  return (
    <Card id="ladderBox" data-xray="1" className="p-4 compact:p-3">
      <span id="lvNum" className="sr-only" aria-live="polite">{session.level}</span>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(240px,300px)] items-stretch gap-5 compact:gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <ThreatLevelBar level={session.level} size="lg" />
          <div className="flex gap-1.5 px-1">
            {tanks(session).map((t) => <TankView key={t.n} t={t} current={session.level === t.n} />)}
          </div>
        </div>
        <OwnerDrain session={session} />
      </div>
    </Card>
  );
}

function TankView({ t, current }: { t: Tank; current: boolean }) {
  const c = LV_HEX[t.n - 1];
  const lit = t.filled || !!t.forced;
  const line = `${(t.threshold / t.scale) * 100}%`;
  return (
    <div data-tank={t.n} data-filled={lit ? '1' : '0'}
      className={cn('relative h-36 min-w-0 flex-1 overflow-hidden rounded-xl border-2 bg-surface-2 transition-[border-color,box-shadow] duration-500 compact:h-24',
        lit ? '' : 'border-line')}
      style={lit ? { borderColor: c, boxShadow: `0 0 0 ${current ? 4 : 0}px ${c}55, 0 0 24px ${c}66` } : undefined}>
      {/* level 1 is the calm baseline: nothing to fill */}
      {t.n === 1 ? (
        <ShieldCheck className="absolute inset-0 m-auto h-10 w-10 compact:h-8 compact:w-8" strokeWidth={2.4} style={{ color: current ? c : 'var(--line)' }} />
      ) : (
        <>
          {/* the blocks, stacked from the bottom */}
          <div className="absolute inset-0 flex flex-col-reverse">
            <AnimatePresence initial={false}>
              {t.blocks.map((b) => {
                const Icon = behaviourIcon(b.id);
                return (
                  <motion.div key={b.id} data-block={b.id}
                    initial={{ height: 0, opacity: 0 }} animate={{ height: `${(b.w / t.scale) * 100}%`, opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                    transition={{ delay: b.fresh ? FLIGHT_S : 0, type: 'spring', stiffness: 260, damping: 22 }}
                    className="grid shrink-0 place-items-center overflow-hidden border-t-2 border-white/70"
                    style={{ background: c }}>
                    <Icon className="h-6 w-6 text-white compact:h-5 compact:w-5" strokeWidth={2.6} />
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
          {/* the threshold line */}
          <div className="pointer-events-none absolute inset-x-0" style={{ bottom: line }}>
            <div className={cn('border-t-[3px]', lit ? 'border-solid' : 'border-dashed')} style={{ borderColor: lit ? 'var(--ink)' : 'var(--muted)' }} />
            {t.filled && <Check className="absolute -top-7 right-1 h-6 w-6 text-ink" strokeWidth={3.4} />}
          </div>
          {/* forced by a rule: the bank's hold/block or a stranger holding the phone */}
          {t.forced && (
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute inset-x-0 top-2 grid place-items-center">
              <span className="grid h-11 w-11 place-items-center rounded-full text-white shadow-card" style={{ background: c }}>
                {t.forced === 'bank' ? <Landmark className="h-6 w-6" strokeWidth={2.6} /> : <UserRound className="h-6 w-6" strokeWidth={2.6} />}
              </span>
            </motion.div>
          )}
        </>
      )}
    </div>
  );
}

/** the meter, 0-100: what's left in colour, each behaviour's bite in its level colour, the lock line at 40 */
function OwnerDrain({ session }: { session: SessionModel }) {
  const own = session.normality, oc = own >= 75 ? 'var(--color-ok)' : own >= OWNER_LOCK ? 'var(--lv4)' : 'var(--lv7)';
  const bs = bites(session);
  return (
    <div id="owner" className="flex flex-col justify-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 compact:py-2"
      title="How normal the behaviour looks: every unusual behaviour takes a bite. Below the line Lemon locks the phone.">
      <div className="flex items-center justify-between gap-3">
        <UserRound className="h-10 w-10 shrink-0 compact:h-8 compact:w-8" strokeWidth={2.4} style={{ color: oc }} />
        <span className="sr-only">normal behaviour</span>
        <b className="text-5xl leading-none font-black tabular compact:text-4xl" style={{ color: oc }}>{own}%</b>
      </div>
      <div className="relative h-12 compact:h-9">
        <div className="absolute inset-0 flex overflow-hidden rounded-xl bg-line">
          <motion.i className="block h-full shrink-0" animate={{ width: `${own}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} style={{ background: oc }} />
          <AnimatePresence initial={false}>
            {bs.map((b) => {
              const Icon = behaviourIcon(b.id), lv = levelOf(b.id);
              return (
                <motion.i key={b.id} data-bite={b.id} initial={{ width: 0 }} animate={{ width: `${b.size}%` }} exit={{ width: 0 }}
                  transition={{ delay: FLIGHT_S, type: 'spring', stiffness: 160, damping: 22 }}
                  className="grid h-full shrink-0 place-items-center overflow-hidden border-l-2 border-surface-2"
                  style={{ background: `repeating-linear-gradient(135deg, ${LV_HEX[lv - 1]}, ${LV_HEX[lv - 1]} 6px, ${LV_HEX[lv - 1]}bb 6px, ${LV_HEX[lv - 1]}bb 12px)` }}>
                  {b.size >= 7 && <Icon className="h-5 w-5 text-white" strokeWidth={2.6} />}
                </motion.i>
              );
            })}
          </AnimatePresence>
        </div>
        {/* the lock line */}
        <div className="absolute -inset-y-1.5 w-1 rounded bg-ink" style={{ left: `${OWNER_LOCK}%` }} />
      </div>
      <span className="sr-only">{own >= 75 ? 'as usual' : own >= OWNER_LOCK ? 'unusual behaviour' : 'not normal behaviour'}</span>
    </div>
  );
}

const levelOf = (id: string) => PATTERN[id]?.level || 1;
