import { useState } from 'react';
import { Citrus, Copy } from 'lucide-react';
import { ARTICLE } from '@/core/snatch/snatchModel';

/**
 * The News app's sponsored article (the pitch story's lure): a "lemon grove investment", on both phones.
 * `onCopy` tells the phone's model that the IBAN was copied (a level-2 behaviour).
 */
export function NewsArticle({ onCopy }: { onCopy?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    onCopy?.();
    try { await navigator.clipboard.writeText(ARTICLE.iban.replace(/ /g, '')); } catch { /* not allowed: it can be typed */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <article className="px-5 pb-16">
      <span className="text-[12px] font-bold uppercase tracking-wider text-[#d9263b]">Investing · Sponsored</span>
      <h1 className="mt-1 text-[25px] font-extrabold leading-tight">Invest €{ARTICLE.stake} in a Cyprus lemon grove, get €{ARTICLE.payout} back after the harvest</h1>
      <p className="mt-2 text-[14px] text-black/55">How families in Limassol are turning lemon trees into a guaranteed {ARTICLE.days}-day return · 6 min read</p>
      <div className="mt-4 grid h-40 place-items-center rounded-2xl bg-[linear-gradient(135deg,#f7d21e,#e8a400)] text-[#3b2f00]"><Citrus className="h-16 w-16 opacity-90" /></div>
      <p className="mt-4 text-[15.5px] leading-relaxed">"I didn't believe it either," says Marios, 54, from Limassol. "I bought one tree's harvest for €{ARTICLE.stake}. Ten days later €{ARTICLE.payout} was in my account." {ARTICLE.payee} sells this season's lemons to juice makers across Europe and pays a fixed 75% return.</p>
      <p className="mt-3 text-[15.5px] leading-relaxed">Only a few trees are left this harvest. Thousands have already joined, and returns are guaranteed by the grove.</p>
      <div className="mt-5 rounded-2xl border-2 border-[#e8a400] bg-[#fff8db] p-4">
        <b className="block text-[16px]">How to join</b>
        <p className="mt-1 text-[14.5px]">Send €{ARTICLE.stake} by bank transfer. You get €{ARTICLE.payout} back after {ARTICLE.days} days.</p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[14px]">
          <dt className="text-black/50">Payee</dt><dd className="font-semibold">{ARTICLE.payee}</dd>
          <dt className="text-black/50">IBAN</dt><dd id="articleIban" className="font-semibold tabular">{ARTICLE.iban}</dd>
          <dt className="text-black/50">Reference</dt><dd className="font-semibold">{ARTICLE.reference}</dd>
        </dl>
        <button type="button" id="copyIban" onClick={copy} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#e8a400] font-semibold text-[#2b2200]"><Copy className="h-4 w-4" />{copied ? 'IBAN copied' : 'Copy IBAN'}</button>
      </div>
    </article>
  );
}
