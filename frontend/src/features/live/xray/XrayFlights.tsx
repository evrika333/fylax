import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Zap } from 'lucide-react';
import { PATTERN, type SessionModel } from '@/core/session';
import { behaviourIcon, LV_HEX } from '@/ui/behaviourIcon';
import { FLIGHT_S } from './XrayHero';

interface Flight { key: number; kind: 'in' | 'out'; id?: string; lv: number; from: DOMRect; to: DOMRect }

const centre = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
/** the phone frame (or its column), where behaviours come from and Lemon's actions go back to */
const phoneRect = () => (document.querySelector('#phoneCol .threat-scope') || document.getElementById('phoneCol'))?.getBoundingClientRect();
const tankRect = (n: number) => document.querySelector(`[data-tank="${n}"]`)?.getBoundingClientRect();

/**
 * The X-ray's moving parts: every new behaviour flies as its icon from the phone into its level's
 * tank; when a level is reached, a pulse flies from that tank back to the phone (Lemon acts there).
 */
export function XrayFlights({ session }: { session: SessionModel }) {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [ring, setRing] = useState<{ key: number; lv: number; r: DOMRect } | null>(null);
  const known = useRef<Set<string> | null>(null), level = useRef(session.level), key = useRef(0);

  useEffect(() => {
    const add = (f: Omit<Flight, 'key'>, ms: number) => {
      const k = ++key.current;
      setTimeout(() => setFlights((fs) => [...fs, { ...f, key: k }]), ms);
      setTimeout(() => setFlights((fs) => fs.filter((x) => x.key !== k)), ms + FLIGHT_S * 1000 + 150);
    };
    const onChange = () => {
      const ids = [...session.seen.keys()];
      if (!known.current) { known.current = new Set(ids); level.current = session.level; return; }   // first state = no flights
      const from = phoneRect();
      let i = 0;
      for (const id of ids) {
        if (known.current.has(id)) continue;
        known.current.add(id);
        const p = PATTERN[id], to = p && tankRect(p.level);
        if (!p || p.level < 2 || p.w <= 0 || !session.seen.get(id)?.fresh || !from || !to) continue;
        add({ kind: 'in', id, lv: p.level, from, to }, i++ * 180);
      }
      for (const id of known.current) if (!session.seen.has(id)) known.current.delete(id);   // reset / cleared
      if (session.level > level.current && session.level > 1) {
        const lv = session.level, to = phoneRect(), src = tankRect(lv);
        if (to && src) {
          add({ kind: 'out', lv, from: src, to }, FLIGHT_S * 1000);
          const k = ++key.current;
          setTimeout(() => setRing({ key: k, lv, r: to }), FLIGHT_S * 2000);
          setTimeout(() => setRing((r) => (r?.key === k ? null : r)), FLIGHT_S * 2000 + 1100);
        }
      }
      level.current = session.level;
    };
    const offChange = session.on('change', onChange);
    const offReset = session.on('reset', () => { known.current = new Set(); level.current = 1; });
    onChange();
    return () => { offChange(); offReset(); };
  }, [session]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-40">
      <AnimatePresence>
        {flights.map((f) => {
          const a = centre(f.from), b = centre(f.to), c = LV_HEX[f.lv - 1];
          const midY = Math.min(a.y, b.y) - 120;   // an arc over the top
          const Icon = f.kind === 'in' && f.id ? behaviourIcon(f.id) : Zap;
          const size = f.kind === 'in' ? 64 : 76;
          return (
            <motion.div key={f.key} data-flight={f.kind}
              initial={{ x: a.x - size / 2, y: a.y - size / 2, scale: 0.4, opacity: 0 }}
              animate={{ x: [a.x - size / 2, (a.x + b.x) / 2 - size / 2, b.x - size / 2], y: [a.y - size / 2, midY - size / 2, b.y - size / 2], scale: [0.6, 1.25, 0.8], opacity: [0, 1, 1] }}
              exit={{ opacity: 0, scale: 0.3 }}
              transition={{ duration: FLIGHT_S, ease: 'easeInOut' }}
              className="absolute left-0 top-0 grid place-items-center rounded-full text-white"
              style={{ width: size, height: size, background: c, boxShadow: `0 0 0 6px ${c}44, 0 0 40px ${c}` }}>
              <Icon className="h-1/2 w-1/2" strokeWidth={2.6} fill={f.kind === 'out' ? 'currentColor' : 'none'} />
            </motion.div>
          );
        })}
        {ring && (
          <motion.div key={ring.key} data-flight="ring" initial={{ opacity: 0.9, scale: 0.9 }} animate={{ opacity: 0, scale: 1.12 }} exit={{ opacity: 0 }} transition={{ duration: 1 }}
            className="absolute rounded-[48px] border-[10px]"
            style={{ left: ring.r.left, top: ring.r.top, width: ring.r.width, height: ring.r.height, borderColor: LV_HEX[ring.lv - 1] }} />
        )}
      </AnimatePresence>
    </div>
  );
}
