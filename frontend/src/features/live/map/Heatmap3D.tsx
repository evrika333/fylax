/**
 * The behaviour map as a 3D heatmap (lazy-loaded): the 7 levels across, the 8 sources (where a
 * pattern is observed) in depth. Each cell is a column that grows and heats up as its patterns fire:
 * height = the summed weight of the patterns seen there (resolved ones count half), colour = the
 * level's colour, brighter with more heat. Click a column for all of that level's patterns.
 */
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { useMemo, useRef, useState } from 'react';
import { Color, type Mesh, type MeshStandardMaterial } from 'three';
import { LEVELS, PATTERNS, SOURCES } from '@/data/levels';
import type { SourceId } from '@/data/types';
import type { SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';

const LV_HEX = ['#2f9e5c', '#7aa83a', '#c9ad00', '#e59a00', '#ec7a1f', '#e04a2a', '#c62828'];
const SRC = Object.keys(SOURCES) as SourceId[];
const GAP = 1.15;          // cell pitch
const BASE = 0.08;         // height of an empty cell
const PER_WEIGHT = 0.75;   // height per unit of weight
const MAX_H = 3.6;
const IDLE = new Color('#9aa0a8');

interface Cell { level: number; src: SourceId; heat: number; seen: string[]; next: boolean }

/** heat per (level, source) cell from what the session has seen */
function cells(session: SessionModel): Cell[] {
  const out: Cell[] = [];
  for (const l of LEVELS) for (const src of SRC) {
    const ps = PATTERNS.filter((p) => p.level === l.n && p.src === src);
    let heat = 0;
    const seen: string[] = [];
    for (const p of ps) {
      const st = session.seen.get(p.id);
      if (!st) continue;
      heat += Math.abs(p.w) * (st.live || p.level === 1 ? 1 : 0.5);
      seen.push(p.label);
    }
    out.push({ level: l.n, src, heat, seen, next: !seen.length && l.n === session.level + 1 && ps.length > 0 });
  }
  return out;
}

function Column({ c, x, z, onPick, onHover }: { c: Cell; x: number; z: number; onPick: (n: number) => void; onHover: (c: Cell | null) => void }) {
  const mesh = useRef<Mesh>(null);
  const mat = useRef<MeshStandardMaterial>(null);
  const target = Math.min(MAX_H, BASE + c.heat * PER_WEIGHT);
  const lit = c.heat > 0;
  const color = useMemo(() => (lit ? new Color(LV_HEX[c.level - 1]) : IDLE.clone()), [lit, c.level]);
  useFrame((state, dt) => {
    const m = mesh.current;
    if (!m) return;
    const h = m.scale.y + (target - m.scale.y) * Math.min(1, dt * 4);   // grow / shrink smoothly
    m.scale.y = h;
    m.position.y = h / 2;
    if (mat.current) {
      const pulse = lit && c.level >= 5 ? 0.12 * Math.sin(state.clock.elapsedTime * (c.level + 1)) : 0;
      mat.current.emissiveIntensity = lit ? 0.35 + Math.min(0.6, c.heat * 0.18) + pulse : 0;
    }
  });
  return (
    <mesh ref={mesh} position={[x, BASE / 2, z]} scale={[1, BASE, 1]}
      onClick={(e) => { e.stopPropagation(); onPick(c.level); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover(c); }} onPointerOut={() => onHover(null)}>
      <boxGeometry args={[0.92, 1, 0.92]} />
      <meshStandardMaterial ref={mat} color={color} emissive={color} emissiveIntensity={0} roughness={0.45} metalness={0.05}
        transparent opacity={lit ? 1 : c.next ? 0.55 : 0.28} />
    </mesh>
  );
}

function Scene({ session, onPick, onHover }: { session: SessionModel; onPick: (n: number) => void; onHover: (c: Cell | null) => void }) {
  useModel(session);
  const cs = cells(session);
  const x0 = -((LEVELS.length - 1) * GAP) / 2, z0 = -((SRC.length - 1) * GAP) / 2;
  return (
    <group>
      {cs.map((c) => (
        <Column key={c.level + c.src} c={c} x={x0 + (c.level - 1) * GAP} z={z0 + SRC.indexOf(c.src) * GAP} onPick={onPick} onHover={onHover} />
      ))}
      {/* axis labels: levels along the front, sources along the left */}
      {LEVELS.map((l) => (
        <Html key={'l' + l.n} position={[x0 + (l.n - 1) * GAP, 0, z0 + (SRC.length - 0.2) * GAP]} center distanceFactor={10} style={{ pointerEvents: 'none' }}>
          <span title={l.name} style={{ display: 'grid', placeItems: 'center', width: 26, height: 26, font: '800 13px Inter Variable, sans-serif', color: l.n === session.level ? '#fff' : 'var(--ink)', background: l.n === session.level ? LV_HEX[l.n - 1] : 'var(--surface)', border: `2px solid ${LV_HEX[l.n - 1]}`, borderRadius: 999 }}>{l.n}</span>
        </Html>
      ))}
      {SRC.map((s, i) => (
        <Html key={s} position={[x0 - GAP * 1.1, 0, z0 + i * GAP]} center distanceFactor={10} style={{ pointerEvents: 'none' }}>
          <span style={{ whiteSpace: 'nowrap', font: '600 13px Inter Variable, sans-serif', color: 'var(--muted)' }}>{SOURCES[s].name}</span>
        </Html>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <planeGeometry args={[LEVELS.length * GAP + 0.6, SRC.length * GAP + 0.6]} />
        <meshStandardMaterial color="#8a8f98" transparent opacity={0.12} />
      </mesh>
    </group>
  );
}

export default function Heatmap3D({ session, onPick }: { session: SessionModel; onPick: (n: number) => void }) {
  const [hover, setHover] = useState<Cell | null>(null);
  return (
    <div className="absolute inset-0">
      <Canvas camera={{ position: [0, 8.5, 12.5], fov: 40 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }}>
        <ambientLight intensity={0.75} />
        <directionalLight position={[5, 10, 6]} intensity={1.2} />
        <Scene session={session} onPick={onPick} onHover={setHover} />
        <OrbitControls enablePan={false} enableZoom={false} autoRotate autoRotateSpeed={0.35} minPolarAngle={0.35} maxPolarAngle={1.2} />
      </Canvas>
      <div className="pointer-events-none absolute left-4 top-3 rounded-xl bg-surface/90 px-3 py-2 text-sm shadow-card" hidden={!hover}>
        {hover && <>
          <b className="text-ink">{hover.level} · {LEVELS[hover.level - 1].name} · {SOURCES[hover.src].name}</b>
          <span className="block text-muted">{hover.seen.length ? hover.seen.join(' · ') : 'nothing seen here yet'}</span>
        </>}
      </div>
    </div>
  );
}
