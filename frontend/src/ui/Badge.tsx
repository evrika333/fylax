import type { HTMLAttributes } from 'react';
import { cn } from './cn';

type Tone = 'neutral' | 'ok' | 'warn' | 'danger' | 'mock' | 'real' | 'level' | 'lemon';
const TONE: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted',
  ok: 'bg-ok/14 text-[color-mix(in_srgb,var(--color-ok)_80%,var(--ink))]',
  warn: 'bg-lv4/18 text-[color-mix(in_srgb,var(--lv4)_55%,var(--ink))]',
  danger: 'bg-danger/14 text-[color-mix(in_srgb,var(--color-danger)_75%,var(--ink))]',
  mock: 'border border-dashed border-lv4 text-[color-mix(in_srgb,var(--lv4)_55%,var(--ink))]',
  real: 'bg-ok text-lemon-ink',
  level: 'bg-level text-level-fg',
  lemon: 'bg-lemon text-lemon-ink',
};

/** A small status label. `mock` / `real` mark where data comes from (BoC sandbox vs mock). */
export function Badge({ tone = 'neutral', className, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide whitespace-nowrap', TONE[tone], className)} {...rest} />;
}
