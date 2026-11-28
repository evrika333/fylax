import { cn } from './cn';

/**
 * The ambient threat glow: an edge vignette in the current level's colour whose strength and
 * pulse rate follow the level (none at Calm, a fast red pulse at Loss). Reads the theme tokens
 * set on <html data-level>, or on the nearest element with data-level (phone frames).
 */
export function AmbientThreatGlow({ scope = 'page', className }: { scope?: 'page' | 'local'; className?: string }) {
  return <div aria-hidden className={cn('threat-glow z-40', scope === 'page' ? 'fixed inset-0' : 'absolute inset-0 rounded-[inherit]', className)} />;
}
