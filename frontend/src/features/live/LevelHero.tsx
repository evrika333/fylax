import { motion } from 'motion/react';
import { OWNER_LOCK } from '@/data/levels';
import type { SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { Card } from '@/ui/Card';
import { ThreatLevelBar } from '@/ui/ThreatLevelBar';
import { cn } from '@/ui/cn';

const TIER_NAME: Record<string, string> = { T0: 'no action', T1: 'gentle nudge', T2: 'questions + cooling-off', T3: 'payment on hold', T4: 'payment blocked' };

/** The hero: the 7 threat levels as large boxes (the current one highlighted), plus the owner match. */
export function LevelHero({ session }: { session: SessionModel }) {
  useModel(session);
  const own = session.owner, oc = own >= 75 ? 'var(--color-ok)' : own >= OWNER_LOCK ? 'var(--lv4)' : 'var(--lv7)';
  return (
    <Card id="ladderBox" className="p-5 compact:p-3.5">
      {/* one stable element holds the level (screen readers, tests) */}
      <span id="lvNum" className="sr-only" aria-live="polite">{session.level}</span>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(240px,300px)] items-center gap-5 compact:gap-3">
        <ThreatLevelBar level={session.level} size="lg" />
        <div className="flex flex-col gap-2">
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
    </Card>
  );
}
