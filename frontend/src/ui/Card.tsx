import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

/** A surface panel. */
export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-card border border-line bg-surface shadow-card', className)} {...rest} />;
}

/** A card's title row: a bold title, an optional quiet note, an optional right-side slot. */
export function CardHeader({ title, note, right, className }: { title: ReactNode; note?: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <header className={cn('flex items-baseline gap-3 px-5 pt-4 pb-2', className)}>
      <h2 className="shrink-0 text-[0.95rem] font-bold tracking-[-0.01em] whitespace-nowrap text-ink">{title}</h2>
      {note && <span className="truncate text-sm text-muted">{note}</span>}
      {right && <span className="ml-auto flex items-center gap-2">{right}</span>}
    </header>
  );
}
