import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { eur, hhmm } from '@/core/format';
import type { Payment } from '@/core/protocol';
import type { SessionModel } from '@/core/session';
import type { SnatchView } from '@/core/snatch/snatchModel';
import { useModel } from '@/stores/useModel';
import { Card, CardHeader } from '@/ui/Card';
import { cn } from '@/ui/cn';

/** what a payment looks like to the bank without Lemon: a request, then sent (no flags, no reasons) */
const plainStatus = (p: Payment) => (p.status === 'completed' ? 'sent' : p.status === 'cancelled' ? 'cancelled by the customer' : 'payment requested');

/**
 * The Bank view: the customer's account as the bank sees it if Lemon were not there. Nothing from
 * Lemon (no levels, no behaviour, no warnings): only account activity. Each payment request shows up
 * as a "Something happened" box; open it for the plain bank details.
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
      <CardHeader title="Bank view" />
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4 pt-1">
        <AnimatePresence initial={false}>
          {pays.slice().reverse().map((p) => (
            <motion.button key={p.id} type="button" data-pay={p.id} onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="bank-ev rounded-2xl border border-line bg-surface p-4 text-left shadow-card">
              <span className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink"><ArrowUpRight className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <b className="block text-base font-extrabold text-ink">Something happened</b>
                  <span className="block truncate text-sm text-muted">{plainStatus(p)} · {seenAt.get(p.id)}</span>
                </span>
                <ChevronDown className={cn('h-5 w-5 text-muted transition-transform', open === p.id && 'rotate-180')} />
              </span>
              {open === p.id && (
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-3 text-sm">
                  <dt className="text-muted">amount</dt><dd className="font-semibold text-ink tabular">{eur(p.amount)}</dd>
                  <dt className="text-muted">to</dt><dd className="truncate font-semibold text-ink">{p.name}</dd>
                  {p.iban && <><dt className="text-muted">IBAN</dt><dd className="truncate text-ink tabular">{p.iban}</dd></>}
                  <dt className="text-muted">status</dt><dd className="text-ink">{plainStatus(p)}</dd>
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
