import { useEffect, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import type { Motion } from '@/core/protocol';
import type { SessionModel } from '@/core/session';
import { cn } from '@/ui/cn';

const PHASE: Record<string, string> = { learn: "learning the owner's grip", armed: 'watching · waiting for a grab', snatched: 'SNATCHED', 'thief in the bank app': 'thief in the bank app' };
const N = 120;   // ~10 s at 12 samples/s

/** Live sensor numbers from a real phone on /snatch: movement + spin graph, tilt, steps. */
export function MotionStrip({ session }: { session: SessionModel }) {
  const [m, setM] = useState<Motion | null>(null);
  const pts = useRef<Array<{ a: number; r: number }>>([]);
  const cv = useRef<HTMLCanvasElement>(null);
  const last = useRef(0);
  useEffect(() => session.on('motion', (ev) => {
    pts.current.push({ a: ev.a || 0, r: ev.r || 0 });
    if (pts.current.length > N) pts.current.shift();
    last.current = Date.now();
    setM(ev);
  }), [session]);
  useEffect(() => {
    const t = setInterval(() => { if (last.current && Date.now() - last.current > 9000) { setM(null); last.current = 0; } }, 2000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const c = cv.current?.getContext('2d');
    if (!c || !cv.current) return;
    const W = cv.current.width, H = cv.current.height;
    c.clearRect(0, 0, W, H);
    const line = (key: 'a' | 'r', max: number, color: string) => {
      c.beginPath(); c.strokeStyle = color; c.lineWidth = 3; c.lineJoin = 'round';
      pts.current.forEach((p, i) => { const x = (i / (N - 1)) * W, y = H - 4 - Math.min(1, p[key] / max) * (H - 8); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.stroke();
    };
    line('r', 600, '#e59a00');
    line('a', 25, '#e04a2a');
  }, [m]);
  const bad = m && (m.phase === 'snatched' || m.phase === 'thief in the bank app');
  return (
    <div id="motion" hidden={!m} className="mx-4 mb-2 grid grid-cols-[190px_1fr_250px] items-center gap-4 rounded-2xl border border-line bg-surface px-4 py-2">
      <div>
        <b className="flex items-center gap-1.5 text-sm font-extrabold text-ink"><Activity className="h-4 w-4 text-level-ink" /> real phone sensors</b>
        <span className={cn('mo-ph text-sm font-semibold', bad ? 'text-level-ink' : 'text-muted')}>{m ? PHASE[m.phase] || m.phase : ''}</span>
      </div>
      <canvas ref={cv} width={900} height={110} className="h-12 w-full" />
      <div className="grid grid-cols-2 gap-x-4 text-sm text-muted tabular">
        <span>movement <b className="text-lv6">{(m?.a || 0).toFixed(1)}</b> m/s²</span>
        <span>spin <b className="text-lv4">{Math.round(m?.r || 0)}</b> °/s</span>
        <span>tilt <b className="text-ink">{m?.b != null ? `${Math.round(m.b)}° / ${Math.round(m.g || 0)}°` : '–'}</b></span>
        <span>steps <b className="text-ink">{(m?.steps || 0).toFixed(1)}</b>/s</span>
      </div>
    </div>
  );
}
