import { AppWindow, Euro, Keyboard, LogIn, MessageSquare, Phone, Settings2, Smartphone, type LucideIcon } from 'lucide-react';
import type { SourceId } from '@/data/types';

/** the icon for where a behaviour pattern is observed */
export const SOURCE_ICON: Record<SourceId, LucideIcon> = {
  call: Phone, msg: MessageSquare, app: AppWindow, device: Smartphone, typing: Keyboard, login: LogIn, account: Settings2, payment: Euro,
};
