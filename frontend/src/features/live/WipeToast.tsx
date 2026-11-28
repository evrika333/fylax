import { useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { SessionModel } from '@/core/session';

const kb = (b: number) => b.toLocaleString('en-GB') + ' B';

/** After a call: proof that the audio and transcript were wiped from memory. */
export function WipeToast({ session }: { session: SessionModel }) {
  const w = session.wipe;
  useEffect(() => {
    if (!w) return;
    const t = setTimeout(() => { session.wipe = null; session.emit('change', undefined); }, 12000);
    return () => clearTimeout(t);
  }, [w, session]);
  return (
    <div id="wipe" hidden={!w} className="fixed bottom-24 right-6 z-50 w-[380px] rounded-2xl border border-line bg-surface p-4 shadow-float">
      {w && <>
        <button type="button" className="absolute right-3 top-3 rounded-full p-1 text-muted hover:bg-surface-2" aria-label="close" onClick={() => { session.wipe = null; session.emit('change', undefined); }}><X className="h-4 w-4" /></button>
        <h3 className="flex items-center gap-2 text-base font-extrabold text-ink"><ShieldCheck className="h-5 w-5 text-ok" /> Call audio and transcript wiped</h3>
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm text-muted tabular">
          <dt>audio buffers zeroed</dt><dd className="font-semibold text-ink">{kb(w.ring_bytes)}</dd>
          <dt>transcript dropped ({w.segments} lines)</dt><dd className="font-semibold text-ink">{kb(w.transcript_bytes)}</dd>
          <dt>caller quotes dropped</dt><dd className="font-semibold text-ink">{kb(w.cue_evidence_bytes + w.llm_bytes)}</dd>
          <dt>kept: levels, reason codes, times</dt><dd className="font-semibold text-ink">no words</dd>
        </dl>
      </>}
    </div>
  );
}
