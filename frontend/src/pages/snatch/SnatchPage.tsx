import { useEffect, useState } from 'react';
import { blankView, type SnatchModel, type SnatchView } from '@/core/snatch/snatchModel';
import type { DashboardEvent } from '@/core/protocol';
import { LiveSocket } from '@/core/socket';
import { useModel } from '@/stores/useModel';
import { SnatchPhone } from '@/features/snatch/SnatchPhone';

/** /snatch on a real phone: full screen, the first tap anywhere switches Lemon's protection on. */
export function SnatchPage({ model }: { model: SnatchModel }) {
  useModel(model);
  useEffect(() => {
    const first = () => void model.start();
    const tap = (e: PointerEvent) => model.tap(e.clientX / innerWidth, e.clientY / innerHeight);
    document.addEventListener('click', first, { capture: true });
    document.addEventListener('pointerdown', tap, { capture: true });
    return () => { document.removeEventListener('click', first, { capture: true }); document.removeEventListener('pointerdown', tap, { capture: true }); };
  }, [model]);
  return <div className="fixed inset-0 overscroll-none"><SnatchPhone view={model.view} model={model} device /></div>;
}

/** /snatch?mirror=1: a display-only copy that follows a real phone (used inside the bank view). */
export function SnatchMirror() {
  const [view, setView] = useState<SnatchView>(blankView);
  const [taps, setTaps] = useState<Array<{ id: number; x: number; y: number }>>([]);
  useEffect(() => {
    let id = 0;
    const s = new LiveSocket<DashboardEvent, never>(() => '/ws/dashboard', {
      onMessage: (ev) => {
        if (ev.type === 'mirror') setView(ev.state as SnatchView);
        if (ev.type === 'mirror_tap') { const t = { id: ++id, x: ev.x, y: ev.y }; setTaps((a) => [...a, t]); setTimeout(() => setTaps((a) => a.filter((z) => z.id !== t.id)), 700); }
      },
    });
    s.connect();
    return () => s.close();
  }, []);
  return <div className="fixed inset-0"><SnatchPhone view={view} taps={taps} /></div>;
}
