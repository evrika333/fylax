import { Fragment } from 'react';
import { cn } from './cn';

/**
 * One transcript line with the detected scam phrases highlighted inline. `phrases` are the caller's
 * words that triggered a cue; any of their words (3+ letters) in the line is marked.
 */
export function TranscriptLine({ who, text, phrases = [], className }: { who: string; text: string; phrases?: string[]; className?: string }) {
  const words = phrases.flatMap((q) => q.split(/\s+/)).filter((w) => w.length > 2).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = words.length ? text.split(new RegExp(`(${words.join('|')})`, 'gu')) : [text];
  return (
    <p className={cn('text-base leading-relaxed text-ink', className)}>
      <b className="mr-2 text-xs font-extrabold uppercase tracking-wider text-muted">{who}</b>
      {parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded-md bg-level/25 px-1 font-semibold text-ink">{p}</mark> : <Fragment key={i}>{p}</Fragment>))}
    </p>
  );
}
