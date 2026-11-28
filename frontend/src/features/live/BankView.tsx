import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, BellOff, Check, Landmark } from 'lucide-react';
import { eur, hhmm } from '@/core/format';
import type { Payment } from '@/core/protocol';
import type { SessionModel } from '@/core/session';
import type { SnatchView } from '@/core/snatch/snatchModel';
import { useModel } from '@/stores/useModel';
import { Card } from '@/ui/Card';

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
      {/* read from across the room: a bank icon, a big 0 with a silent bell, and each payment as a big amount with green checks */}
      <header className="flex items-center gap-3 px-5 pt-4 pb-3 compact:pt-3 compact:pb-2">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-surface-2 text-ink compact:h-9 compact:w-9"><Landmark className="h-6 w-6" /></span>
        <h2 className="text-3xl font-extrabold tracking-[-0.02em] text-ink compact:text-2xl">Bank</h2>
        <span className="sr-only">the bank on its own</span>
      </header>
      <div className="mx-4 mb-3 flex items-center justify-center gap-4 rounded-2xl bg-surface-2 px-4 py-4 compact:py-2.5">
        <BellOff className="h-10 w-10 text-muted compact:h-8 compact:w-8" />
        <b id="bankAlerts" className="text-7xl leading-none font-black text-ink tabular compact:text-6xl">0</b>
        <span className="sr-only">alerts: the bank's own checks see nothing unusual</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pb-4">
        <AnimatePresence initial={false}>
          {pays.slice().reverse().map((p) => (
            <motion.div key={p.id} data-pay={p.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="bank-ev rounded-2xl border border-line bg-surface p-4 shadow-card compact:p-3">
              <span className="flex items-center justify-center gap-3">
                <ArrowUpRight className="h-9 w-9 shrink-0 text-ink" strokeWidth={2.6} />
                <b className="text-5xl font-black tracking-[-0.03em] text-ink tabular compact:text-4xl">{eur(p.amount).replace(/\.00$/, '')}</b>
              </span>
              <span aria-hidden className="mt-3 flex items-center justify-center gap-2">
                {BANK_CHECKS(p).map((c) => <span key={c} className="grid h-9 w-9 place-items-center rounded-full bg-[#2f9e44] text-white compact:h-8 compact:w-8"><Check className="h-5 w-5" strokeWidth={3.2} /></span>)}
              </span>
              <div className="sr-only">
                <b>Something happened</b> transfer {eur(p.amount)} · {p.status === 'cancelled' ? 'cancelled' : 'approved · sent'} · {seenAt.get(p.id)}
                <ul>{BANK_CHECKS(p).map((c) => <li key={c}>{c}</li>)}<li>result: approved · no alert</li></ul>
                to {p.name} {p.iban}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {!pays.length && <p className="sr-only">No account activity.</p>}
      </div>
    </Card>
  );
}
