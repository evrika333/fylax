import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

type Variant = 'primary' | 'solid' | 'danger' | 'outline' | 'ghost' | 'level';
type Size = 'xs' | 'sm' | 'md' | 'lg';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-lemon text-lemon-ink hover:brightness-95 shadow-[0_1px_0_rgb(0_0_0/0.08)]',
  solid: 'bg-ink text-canvas hover:opacity-90',
  danger: 'bg-danger text-white hover:brightness-110',
  outline: 'border border-line bg-surface text-ink hover:bg-surface-2',
  ghost: 'text-muted hover:text-ink hover:bg-surface-2',
  level: 'bg-level text-level-fg hover:brightness-110',
};
const SIZE: Record<Size, string> = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  sm: 'h-9 px-3.5 text-sm gap-1.5',
  md: 'h-11 px-5 text-[0.95rem] gap-2',
  lg: 'h-14 px-7 text-lg gap-2.5',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** shown as pressed (aria-pressed) */
  selected?: boolean;
}

/** The one button of the design system. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'outline', size = 'md', selected, className, type = 'button', ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={selected}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap select-none',
        'transition-[transform,background-color,opacity,filter] duration-150 active:scale-[0.97] disabled:opacity-45 disabled:active:scale-100',
        VARIANT[variant], SIZE[size], selected && 'ring-2 ring-lemon ring-offset-2 ring-offset-canvas', className,
      )}
      {...rest}
    />
  );
});
