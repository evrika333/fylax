import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { ACTIONS } from '@/data/levels';
import type { PhoneAction } from '@/data/types';
import { fmtRel } from '@/core/format';
import { LEVEL, type SessionModel } from '@/core/session';
import { phone } from '@/stores/live';
import { useModel } from '@/stores/useModel';
import { Button } from '@/ui/Button';
import { Card, CardHeader } from '@/ui/Card';
import { StepCard } from '@/ui/StepCard';
import { cn } from '@/ui/cn';

/** What the "do this now" buttons do on the demo phone. */
const PHONE_ACTION: Record<PhoneAction, (s: SessionModel) => void> = {
  ask: () => { phone.open('lemon'); phone.askRegistry(); },
  hangup: () => phone.hangup(),
  callback: () => { phone.open('lemon'); phone.requestCallback(); },
  freeze: () => { phone.open('lemon'); void phone.freezeCard(true); },
  uninstall: (s) => s.send({ op: 'device', key: 'remote_app', on: false }),
  stopshare: (s) => s.send({ op: 'device', key: 'screen_share', on: false }),
  deletesms: (s) => s.send({ op: 'device', key: 'boc_sms_link', on: false }),
};

/** "Do this now" for the current level (top two steps, more on request) and the session's feed. */
export function ActionsCard({ session }: { session: SessionModel }) {
  useModel(session);
  const [all, setAll] = useState<{ level: number; on: boolean }>({ level: 0, on: false });
  const { level } = session;
  const showAll = all.level === level && all.on;
  const live = session.liveSignals();
  const list = (ACTIONS[level] || []).filter((a) => !a.when || live.has(a.when) || (a.do && session.done.has(a.do)));
  const shown = showAll ? list : list.slice(0, 2);
  const next = LEVEL[level + 1], nextStep = next && (ACTIONS[level + 1] || [])[0];
  const run = (k: PhoneAction, label: string) => {
    PHONE_ACTION[k](session);
    session.done.add(k);
    session.addFeed({ rel: session.relNow(), lv: level, text: `you: ${label}`, ok: true });
    session.emit('change', undefined);
  };
  return (
    <Card id="actBox" className="flex min-h-0 flex-col">
      <CardHeader title="Do this now" note={<span id="actFor">level {level} · {LEVEL[level].name}</span>} />
      <div id="actions" className="flex flex-col gap-1.5 px-3">
        <AnimatePresence mode="popLayout" initial={false}>
          {shown.map((a, i) => {
            const isDone = !!a.do && session.done.has(a.do);
            return (
              <StepCard key={level + a.t} index={i} n={i + 1} title={a.t} sub={a.s || undefined} top={i === 0} done={isDone}
                action={a.do ? (
                  <Button size="sm" variant={i === 0 ? 'level' : 'outline'} data-do={a.do} disabled={isDone} onClick={() => run(a.do!, a.btn || a.do!)}>{isDone ? 'done ✓' : a.btn}</Button>
                ) : null} />
            );
          })}
        </AnimatePresence>
        {list.length > 2 && (
          <button type="button" data-more onClick={() => setAll({ level, on: !showAll })} className="flex items-center gap-1 self-start rounded-full px-3 py-1 text-sm font-semibold text-muted hover:text-ink">
            <ChevronDown className={cn('h-4 w-4 transition-transform', showAll && 'rotate-180')} />{showAll ? 'fewer steps' : `${list.length - 2} more step${list.length - 2 > 1 ? 's' : ''}`}
          </button>
        )}
        {nextStep && <p className="act-next px-3 pt-1 text-sm text-muted">If it reaches <b className="text-ink">{next.n} · {next.name}</b>: {nextStep.t.toLowerCase()}</p>}
      </div>
      <CardHeader title="What happened" note={<span id="feedN">{session.feed.length ? `${session.feed.length} event${session.feed.length > 1 ? 's' : ''}` : ''}</span>} className="mt-2 border-t border-line" />
      <div id="feed" className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
        {session.feed.length ? (
          <ul className="flex flex-col">
            <AnimatePresence initial={false}>
              {session.feed.slice().reverse().map((f, i) => (
                <motion.li key={session.feed.length - i} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
                  className="f grid grid-cols-[3rem_1.5rem_1fr] items-center gap-2 py-1 text-sm" style={{ ['--c' as string]: `var(--lv${f.lv})` }}>
                  <span className="text-muted tabular">{fmtRel(f.rel)}</span>
                  <span className={cn('grid h-5 w-5 place-items-center rounded-full text-[0.65rem] font-bold text-white tabular', f.ok ? 'bg-ok' : 'bg-[var(--c)]')}>{f.ok ? '✓' : f.lv}</span>
                  <span className={cn('text-ink', f.up && 'font-bold')}>{f.text}</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        ) : <p className="py-2 text-sm text-muted">Quiet so far. Call the phone or play a scenario, and watch the map grow.</p>}
      </div>
    </Card>
  );
}
