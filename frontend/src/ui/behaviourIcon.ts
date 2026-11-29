import {
  ArrowLeftRight, Banknote, CircleCheck, ClipboardPaste, Copy, Cpu, Hand, Hourglass, Keyboard, Landmark, LogIn,
  MessageSquare, Newspaper, Phone, Send, ShieldAlert, Smartphone, Undo2, User, UserPlus, type LucideIcon,
  ArrowRight, Ban, CircleX, KeyRound, PhoneCall, PhoneOff, ShieldCheck, ThumbsUp, UserCheck,
} from 'lucide-react';
import { PATTERNS } from '@/data/levels';
import type { Pattern } from '@/data/types';

/**
 * One icon per behaviour, so a behaviour reads from across the room without any text (the demo runs
 * on a big board). Story behaviours have their own icon; everything else falls back to its source.
 */
export const BY_ID: Record<string, LucideIcon> = {
  investment_lure: Newspaper, iban_copied: Copy, bank_after_news: Landmark, lure_to_payment: ArrowLeftRight,
  iban_from_article: ClipboardPaste, hesitates_after_article: Hourglass, rechecks_article: Undo2,
  confirms_article: CircleCheck, new_payee: UserPlus, ignores_warning: Send, mule: ShieldAlert, stopped: Hand, snatch: Hand,
  // the customer's answers at Lemon's decision points
  heeds_tip: ShieldCheck, continues_after_tip: ArrowRight, hangs_up: PhoneOff, resumes_call: PhoneCall, denies_article: CircleX,
  cancels_payment: Ban, voice_ok: ThumbsUp, continues_anyway: ArrowRight, guardian_ok: UserCheck, owner_back: KeyRound,
};
const BY_SRC: Record<string, LucideIcon> = {
  call: Phone, msg: MessageSquare, app: Smartphone, device: Cpu, typing: Keyboard, login: LogIn, account: User, payment: Banknote,
};
const P: Record<string, Pattern> = Object.fromEntries(PATTERNS.map((p) => [p.id, p]));

/** the icon for a behaviour: its own, else its source's (call, msg, app…), else a phone */
export function behaviourIcon(id: string): LucideIcon {
  return BY_ID[id] || BY_SRC[P[id]?.src || 'app'] || Smartphone;
}

/** the behaviours worth a marker: anything suspicious, plus the article that starts the story */
export const isMarked = (id: string) => (P[id]?.level || 1) > 1 || id === 'investment_lure';

/** level colours, as hex (canvas + inline styles) */
export const LV_HEX = ['#f5d000', '#f2b705', '#ee9f0a', '#e8820f', '#ec6a1f', '#e04a2a', '#c62828'];
