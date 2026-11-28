import { cn } from './cn';

/** The Lemon mark: a lemon with a leaf. Pure SVG, scales to any size. */
export function LemonMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path d="M38.5 9.5c5.6-1.6 11.3.3 13.6 2.4-1.9 4.8-7.4 8.4-13.4 8.1 1-3.9.7-7.4-.2-10.5Z" fill="#3fa34d" />
      <path d="M38.5 9.5c.9 3.1 1.2 6.6.2 10.5" stroke="#2c7a37" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M8.6 39.8C6 32 9.7 22.1 18.9 16.6c9.9-5.9 22.4-4.6 29.3 3.3 1.8 2 4.6 2.2 6.5 3.3-.4 2.1-.3 4.6.6 6.9 2.6 7.9-1.3 17.4-10.4 22.8-9.9 5.9-22.5 4.7-29.4-3.2-1.6-1.8-4.4-2.1-6.3-3.2.4-2.1.3-4.6-.6-6.7Z" fill="#f5d000" />
      <path d="M8.6 39.8C6 32 9.7 22.1 18.9 16.6c9.9-5.9 22.4-4.6 29.3 3.3 1.8 2 4.6 2.2 6.5 3.3-.4 2.1-.3 4.6.6 6.9" stroke="#c9a800" strokeWidth="1.4" fill="none" opacity=".55" />
      <ellipse cx="25" cy="27" rx="7.5" ry="3.6" transform="rotate(-28 25 27)" fill="#fff" opacity=".55" />
    </svg>
  );
}

/** Mark + wordmark. */
export function Logo({ className, size = 'md' }: { className?: string; size?: 'sm' | 'md' | 'lg' }) {
  const s = { sm: 'h-6 w-6 text-lg', md: 'h-8 w-8 text-[1.4rem]', lg: 'h-12 w-12 text-4xl' }[size];
  return (
    <span className={cn('inline-flex items-center gap-2 font-bold tracking-[-0.04em] text-ink', className)}>
      <span className={cn('grid place-items-center rounded-[28%] bg-white shadow-[0_1px_3px_rgb(0_0_0/0.12)]', s.split(' ').slice(0, 2).join(' '))}>
        <LemonMark className="h-[82%] w-[82%]" />
      </span>
      <span className={s.split(' ')[2]}>lemon</span>
    </span>
  );
}
