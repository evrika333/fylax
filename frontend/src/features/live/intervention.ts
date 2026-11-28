import { PREVENT } from '@/data/levels';
import { firstName } from '@/core/format';
import type { SessionModel } from '@/core/session';
import type { InterventionKind } from '@/ui/InterventionBanner';

/** What Lemon is doing on the phone right now, for the banner on the dashboard. */
export function currentIntervention(s: SessionModel, phoneLocked: boolean): { kind: InterventionKind; title: string; note: string } {
  const g = s.guardian;
  if (g?.req?.status === 'pending') {
    const nm = firstName(g.guardian.name);
    return { kind: 'guardian', title: g.req.calling ? `${nm} is calling Andreas` : `Waiting for ${nm} to approve`, note: 'money actions locked' };
  }
  if (phoneLocked || (s.owner < 40)) return { kind: 'locked', title: 'Money actions locked', note: s.owner < 40 ? `owner match ${s.owner}%: not Andreas` : 'until the guardian answers' };
  const step = [...PREVENT].reverse().find((x) => s.level >= x.from && s.level <= x.to) || PREVENT[0];
  const st = s.prevent[step.id];
  if (step.id === 'hold' && s.held) return { kind: 'hold', title: 'Holding the caller', note: "the caller can't hear the customer" };
  const title = { badge: 'Watching quietly', warn: 'Warning the customer', hold: 'Putting the caller on hold', voice: 'Running the voice check', guardian: 'Asking the guardian' }[step.id];
  return { kind: step.id, title, note: st?.note || step.s };
}
