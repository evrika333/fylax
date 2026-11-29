import { createElement } from 'react';
import { ArrowDown, ArrowUp, Check, Wind, X } from 'lucide-react';
import type { SessionModel, TrailItem } from '@/core/session';
import { behaviourIcon, LV_HEX } from '@/ui/behaviourIcon';

const SAFE = '#2f9e44', RISK = '#d9480f';

/** one step of the path, as a chip: behaviours in their level colour, answers green/red, level changes as arrows */
function Step({ t }: { t: TrailItem }) {
  const icon = t.kind === 'up' ? ArrowUp : t.kind === 'down' ? ArrowDown : t.kind === 'fade' ? Wind : t.kind === 'safe' ? Check : t.kind === 'risky' ? X : behaviourIcon(t.id || '');
  const bg = t.kind === 'safe' || t.kind === 'down' ? SAFE : t.kind === 'risky' ? RISK : t.kind === 'fade' ? 'var(--surface-2)' : LV_HEX[t.lv - 1];
  const fg = t.kind === 'fade' ? 'var(--muted)' : t.kind === 'behaviour' || t.kind === 'up' ? '#111' : '#fff';
  const level = t.kind === 'up' || t.kind === 'down';
  const behaviour = createElement(behaviourIcon(t.id || ''), { className: 'h-5 w-5' });
  return (
    <li data-trail={t.kind} title={t.text} className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-bold" style={{ background: bg, color: fg }}>
      {t.kind === 'safe' || t.kind === 'risky'
        ? <>{createElement(icon, { className: 'h-5 w-5', strokeWidth: 3 })}{behaviour}</>
        : createElement(icon, { className: 'h-5 w-5', strokeWidth: level ? 3.2 : 2.4 })}
      {level && <span className="text-xl leading-none font-black tabular">{t.lv}</span>}
      <span className="sr-only">{t.text}</span>
    </li>
  );
}

/** The path this session took through the logic, oldest left. */
export function LogicTrail({ session: s }: { session: SessionModel }) {
  const items = s.trail.slice(-18);
  return (
    <ol id="logicTrail" aria-label="the path this session took" className="flex min-h-[52px] items-center justify-end gap-2 overflow-x-hidden border-t border-line py-2.5 pl-4 pr-20 [mask-image:linear-gradient(to_right,transparent,black_60px)]">
      {items.length === 0 && <li className="text-lg font-semibold text-muted">the path appears here as it happens</li>}
      {items.map((t, i) => <Step key={`${t.at}-${i}`} t={t} />)}
    </ol>
  );
}
