import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '../cn';

/** An iOS notification banner. */
export function NotificationBanner({ icon, title, body, sub, tone = '', onClick }: { icon: ReactNode; title: string; body: string; sub?: string; tone?: '' | 'ok' | 'warn' | 'bad'; onClick?: () => void }) {
  return (
    <motion.button
      layout type="button" onClick={onClick}
      initial={{ y: -40, opacity: 0, scale: 0.96 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -30, opacity: 0, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      className={cn('note grid w-full grid-cols-[38px_1fr] gap-x-2.5 rounded-[22px] bg-[rgb(245_245_247/0.88)] p-3 text-left text-[#111] shadow-[0_8px_30px_rgb(0_0_0/0.3)] backdrop-blur-xl', tone,
        tone === 'bad' && 'ring-2 ring-[#ff3b30]/70', tone === 'warn' && 'ring-2 ring-[#ff9f0a]/70', tone === 'ok' && 'ring-2 ring-[#34c759]/60')}
    >
      <span className="row-span-3 grid h-[38px] w-[38px] place-items-center overflow-hidden rounded-[10px]">{icon}</span>
      <span className="flex items-baseline justify-between text-[14px] font-semibold">{title}<span className="text-[12px] font-normal text-black/45">now</span></span>
      <span className="text-[14px] leading-snug">{body}</span>
      {sub && <span className="text-[12.5px] leading-snug text-black/55">{sub}</span>}
    </motion.button>
  );
}
