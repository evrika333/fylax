import type { ReactNode } from 'react';
import { Image, MessageCircle, Newspaper, Phone, MonitorSmartphone } from 'lucide-react';
import bocIcon from '@/assets/boc-app-icon.png';
import { LemonMark } from '../Logo';
import { cn } from '../cn';

export type AppKind = 'phone' | 'messages' | 'bank' | 'lemon' | 'photos' | 'remote' | 'news';

const STYLE: Record<AppKind, { bg: string; icon: ReactNode }> = {
  phone: { bg: 'bg-[linear-gradient(180deg,#ffe14d,#f0b400)]', icon: <Phone className="h-8 w-8 text-white" fill="white" strokeWidth={0} /> },
  messages: { bg: 'bg-[linear-gradient(180deg,#ffe14d,#f0b400)]', icon: <MessageCircle className="h-8 w-8 text-white" fill="white" strokeWidth={0} /> },
  bank: { bg: 'bg-[#00677f] overflow-hidden', icon: <img src={bocIcon} alt="" className="h-full w-full" draggable={false} /> },
  lemon: { bg: 'bg-white', icon: <LemonMark className="h-11 w-11" /> },
  photos: { bg: 'bg-white', icon: <Image className="h-8 w-8 text-[#ff9f0a]" strokeWidth={2.2} /> },
  news: { bg: 'bg-[linear-gradient(160deg,#ff5a5f,#d9263b)]', icon: <Newspaper className="h-8 w-8 text-white" strokeWidth={2.2} /> },
  remote: { bg: 'bg-[linear-gradient(160deg,#ef4444,#991b1b)]', icon: <MonitorSmartphone className="h-8 w-8 text-white" strokeWidth={2.2} /> },
};

/** An iOS-style app icon (squircle) with its label and an optional red badge. */
export function AppIcon({ kind, label, badge, badgeId, onClick, id, dataOpen }: { kind: AppKind; label: string; badge?: string | number | null; badgeId?: string; onClick?: () => void; id?: string; dataOpen?: string }) {
  const s = STYLE[kind];
  return (
    <button type="button" id={id} data-open={dataOpen} onClick={onClick} className="icon group relative flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
      <span className={cn('grid h-[62px] w-[62px] place-items-center rounded-[16px] shadow-[0_2px_8px_rgb(0_0_0/0.25)]', s.bg)}>{s.icon}</span>
      <span className="text-[12px] font-medium text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">{label}</span>
      <b id={badgeId} hidden={!badge} className="badge absolute -right-1.5 -top-1.5 grid h-[22px] min-w-[22px] place-items-center rounded-full bg-[#ff3b30] px-1.5 text-[12px] font-semibold text-white">{badge}</b>
    </button>
  );
}
