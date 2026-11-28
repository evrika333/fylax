import { AnimatePresence, motion } from 'motion/react';
import { OWNER_LOCK } from '@/data/levels';
import { LEVEL, type SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { phone } from '@/stores/live';
import { Card } from '@/ui/Card';
import { InterventionBanner } from '@/ui/InterventionBanner';
import { ThreatLevelBar } from '@/ui/ThreatLevelBar';
import { cn } from '@/ui/cn';
import { currentIntervention } from './intervention';
import { PreventionRow } from './PreventionRow';

const TIER_NAME: Record<string, string> = { T0: 'no action', T1: 'gentle nudge', T2: 'questions + cooling-off', T3: 'payment on hold', T4: 'payment blocked' };

/** The hero: the level (big, readable from the back of the room), the 7-level bar, what Lemon is doing, owner match. */
export function LevelHero({ session }: { session: SessionModel }) {
  useModel(session);
  useModel(phone);
  const L = LEVEL[session.level];
  const iv = currentIntervention(session, phone.locked);
  const own = session.owner, oc = own >= 75 ? 'var(--color-ok)' : own >= OWNER_LOCK ? 'var(--lv4)' : 'var(--lv7)';
  return (
    <Card id="ladderBox" className="p-5 compact:p-3.5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(250px,320px)] items-center gap-6 compact:gap-4">
        <div id="lvBadge" className="relative grid h-[124px] w-[124px] place-items-center overflow-hidden rounded-[2rem] compact:h-[96px] compact:w-[96px] compact:rounded-[1.6rem] bg-level text-white shadow-[0_18px_40px_-14px_var(--lv)]">
          {/* one stable element holds the level (screen readers, tests); the animated digits are decoration */}
          <span id="lvNum" className="sr-only" aria-live="polite">{session.level}</span>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.b key={session.level} aria-hidden initial={{ y: 60, opacity: 0, scale: 0.6 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -60, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 22 }} className="text-display font-black tabular compact:text-[4.25rem]">{session.level}</motion.b>
          </AnimatePresence>
          <small className="absolute bottom-3 text-[0.68rem] font-bold uppercase tracking-[0.18em] opacity-85">of 7</small>
        </div>
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <h1 id="lvName" className="text-[2.75rem] leading-none font-black tracking-[-0.035em] text-ink compact:text-[2.1rem]">{L.name}</h1>
            <span className="text-xl font-semibold text-muted">{L.el}</span>
          </div>
          <p id="lvLine" className="mt-2 truncate text-lg leading-snug text-muted compact:mt-1 compact:text-base [@media(max-height:800px)]:hidden">{L.line}</p>
          <div className="mt-4 compact:mt-2.5"><ThreatLevelBar level={session.level} /></div>
        </div>
        <div className="flex flex-col gap-3 compact:gap-2">
          <InterventionBanner kind={iv.kind} title={iv.title} note={iv.note} />
          <div id="owner" className="rounded-2xl bg-surface-2 px-4 py-3 compact:py-2" title={`Is the person holding the phone Andreas? Typing rhythm, grip and tilt, how the apps are used, place and time. Computed on the phone; only this score leaves it. Below ${OWNER_LOCK}% Lemon locks money actions and asks the guardian.`}>
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted">owner match</span>
              <b className="text-2xl font-black tabular" style={{ color: oc }}>{own}%</b>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line">
              <motion.i className="block h-full rounded-full" animate={{ width: `${own}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} style={{ background: oc }} />
            </div>
            <span className={cn('mt-1 block text-sm font-semibold', own < OWNER_LOCK ? 'text-level-ink' : 'text-muted')}>{own >= 75 ? "it's Andreas" : own >= OWNER_LOCK ? 'not sure' : 'NOT Andreas · locked'}</span>
          </div>
          {session.risk && (
            <div id="bankRisk" className="px-1 text-sm text-muted" title="the bank's own risk model (details in the bank view)">
              <b className="text-ink tabular">bank risk {session.risk.score.toFixed(2)} · {session.risk.tier}</b> · {TIER_NAME[session.risk.tier]}
            </div>
          )}
        </div>
      </div>
      <PreventionRow session={session} />
    </Card>
  );
}
