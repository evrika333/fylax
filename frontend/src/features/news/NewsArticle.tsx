import { useState } from 'react';
import { Copy, TrendingUp } from 'lucide-react';
import { ARTICLE } from '@/core/snatch/snatchModel';

/** The News app's investment article (the pitch story's lure), on both phones. */
export function NewsArticle() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(ARTICLE.iban.replace(/ /g, '')); } catch { /* not allowed: it can be typed */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <article className="px-5 pb-16">
      <span className="text-[12px] font-bold uppercase tracking-wider text-[#d9263b]">Investing · Sponsored</span>
      <h1 className="mt-1 text-[25px] font-extrabold leading-tight">Send €{ARTICLE.stake}, get €{ARTICLE.payout} back in {ARTICLE.days} days</h1>
      <p className="mt-2 text-[14px] text-black/55">How ordinary Cypriots are growing their savings with Nordic Yield's guaranteed plan · 6 min read</p>
      <div className="mt-4 grid h-40 place-items-center rounded-2xl bg-[linear-gradient(135deg,#1f3b73,#3d6fd6)] text-white"><TrendingUp className="h-16 w-16 opacity-90" /></div>
      <p className="mt-4 text-[15.5px] leading-relaxed">"I didn't believe it either," says Marios, 54, from Limassol. "I sent €{ARTICLE.stake} as a test. Ten days later €{ARTICLE.payout} was in my account." The plan pays a fixed 75% return, backed by Nordic energy funds.</p>
      <p className="mt-3 text-[15.5px] leading-relaxed">Places are limited each week. Thousands have already joined, and returns are guaranteed by the fund.</p>
      <div className="mt-5 rounded-2xl border-2 border-[#3d6fd6] bg-[#eef3ff] p-4">
        <b className="block text-[16px]">How to join</b>
        <p className="mt-1 text-[14.5px]">Send €{ARTICLE.stake} by bank transfer. You get €{ARTICLE.payout} back after {ARTICLE.days} days.</p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[14px]">
          <dt className="text-black/50">Payee</dt><dd className="font-semibold">{ARTICLE.payee}</dd>
          <dt className="text-black/50">IBAN</dt><dd id="articleIban" className="font-semibold tabular">{ARTICLE.iban}</dd>
          <dt className="text-black/50">Reference</dt><dd className="font-semibold">{ARTICLE.reference}</dd>
        </dl>
        <button type="button" id="copyIban" onClick={copy} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#3d6fd6] font-semibold text-white"><Copy className="h-4 w-4" />{copied ? 'IBAN copied' : 'Copy IBAN'}</button>
      </div>
    </article>
  );
}
