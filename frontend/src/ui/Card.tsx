import type { HTMLAttributes } from 'react';
import { cn } from './cn';

/** A surface panel. */
export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-card border border-line bg-surface shadow-card', className)} {...rest} />;
}
