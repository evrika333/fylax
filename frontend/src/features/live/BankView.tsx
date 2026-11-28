import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Check, ChevronDown } from 'lucide-react';
import { eur, hhmm } from '@/core/format';
import type { Payment } from '@/core/protocol';
import type { SessionModel } from '@/core/session';
import type { SnatchView } from '@/core/snatch/snatchModel';
import { useModel } from '@/stores/useModel';
import { Card, CardHeader } from '@/ui/Card';
import { cn } from '@/ui/cn';

/** the bank's own, normal checks on a transfer: without Lemon they all pass for a small scam payment */
const BANK_CHECKS = (p: Payment) => [
  `amount within the daily limit (${eur(p.amount)} of €2,000)`,
  'valid IBAN format',
  'account in good standing',
  "payee not on the bank's own blocklist",
];

/**
 * The Bank view: the customer's account as the bank sees it if Lemon were not there. Nothing from
 * Lemon: only account activity and the bank's own checks. For the story's €200 transfer every check
 * passes: 0 alerts, approved, sent.
 */
export function BankView({ session }: { session: SessionModel }) {
  useModel(session);
  const [open, setOpen] = useState<string | null>(null);
  const [seenAt] = useState(() => new Map<string, string>());
  // payments made on a real phone (/snatch) reach the bank too: it sees them as plain transfers, sent
  const [phonePays, setPhonePays] = useState<Payment[]>([]);
  useEffect(() => session.on('mirror', (st) => {
    const ps = (st as SnatchView).payments || [];
    setPhonePays((cur) => (cur.length === ps.length ? cur : ps.map((p) => ({ ...p, tier: 'T0', status: 'completed', score: 0 }))));
  }), [session]);
  useEffect(() => session.on('reset', () => setPhonePays([])), [session]);
  const pays = [...Object.values(session.payments), ...phonePays];
  for (const p of pays) if (!seenAt.has(p.id)) seenAt.set(p.id, hhmm());
  return (
    <Card id="bankView" className="flex min-h-0 flex-col">
      <CardHeader title="Bank view" note="the bank on its own" />
      <div className="mx-4 mb-3 flex items-center gap-4 rounded-2xl bg-surface-2 px-4 py-3">
        <b id="bankAlerts" className="text-5xl font-black text-ink tabular">0</b>
        <span className="text-sm leading-snug text-muted"><b className="block text-base text-ink">alerts</b>the bank's own checks see nothing unusual</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pb-4">
        <AnimatePresence initial={false}>
          {pays.slice().reverse().map((p) => (
            <motion.button key={p.id} type="button" data-pay={p.id} onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="bank-ev rounded-2xl border border-line bg-surface p-4 text-left shadow-card">
              <span className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink"><ArrowUpRight className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <b className="block text-base font-extrabold text-ink">Something happened</b>
                  <span className="block truncate text-sm text-muted">transfer {eur(p.amount)} · {p.status === 'cancelled' ? 'cancelled' : 'approved · sent'} · {seenAt.get(p.id)}</span>
                </span>
                <ChevronDown className={cn('h-5 w-5 text-muted transition-transform', open === p.id && 'rotate-180')} />
              </span>
              <ul className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-sm">
                {BANK_CHECKS(p).map((c) => <li key={c} className="flex items-center gap-2 text-ink"><Check className="h-4 w-4 shrink-0 text-ok" strokeWidth={3} />{c}</li>)}
                <li className="mt-1 font-bold text-ink">result: approved · no alert</li>
              </ul>
              {open === p.id && (
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-3 text-sm">
                  <dt className="text-muted">to</dt><dd className="truncate font-semibold text-ink">{p.name}</dd>
                  {p.iban && <><dt className="text-muted">IBAN</dt><dd className="truncate text-ink tabular">{p.iban}</dd></>}
                </dl>
              )}
            </motion.button>
          ))}
        </AnimatePresence>
        {!pays.length && <p className="m-auto text-center text-sm text-muted">No account activity.</p>}
      </div>
    </Card>
  );
}
