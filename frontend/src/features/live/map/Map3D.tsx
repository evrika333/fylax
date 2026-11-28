/**
 * The behaviour map in 3D (lazy-loaded, optional): level hubs on a ring, the patterns that fired
 * spawn in depth around their level, slow auto-orbit. Same data as the 2D map.
 */
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import type { Group, Mesh } from 'three';
import { LEVELS } from '@/data/levels';
import { PATTERN, type SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { hubAngle, visibleSet } from './layout';

const LV_HEX = ['#2f9e5c', '#7aa83a', '#c9ad00', '#e59a00', '#ec7a1f', '#e04a2a', '#c62828'];
type V3 = [number, number, number];

function Node({ at, color, size, active, label, pulse, onClick }: { at: V3; color: string; size: number; active: boolean; label: string; pulse?: boolean; onClick?: () => void }) {
  const m = useRef<Mesh>(null);
  const born = useRef(performance.now());
  useFrame(() => {
    if (!m.current) return;
    const t = Math.min(1, (performance.now() - born.current) / 600);
    const grow = 1 - Math.pow(1 - t, 3);   // ease-out spawn
    const beat = pulse ? 1 + Math.sin(performance.now() / 260) * 0.08 : 1;
    m.current.scale.setScalar(grow * beat);
  });
  return (
    <group position={at}>
      <mesh ref={m} onClick={onClick}>
        <sphereGeometry args={[size, 32, 32]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 0.55 : 0.08} transparent opacity={active ? 1 : 0.35} roughness={0.35} />
      </mesh>
      <Html center distanceFactor={9} position={[0, size + 0.32, 0]} style={{ pointerEvents: 'none' }}>
        <span style={{ whiteSpace: 'nowrap', font: '700 13px Inter Variable, sans-serif', color: 'var(--ink)', background: 'var(--surface)', padding: '2px 8px', borderRadius: 999, border: `1.5px solid ${color}`, opacity: active ? 1 : 0.6 }}>{label}</span>
      </Html>
    </group>
  );
}

function Scene({ session, onPick }: { session: SessionModel; onPick: (n: number) => void }) {
  useModel(session);
  const g = useRef<Group>(null);
  useFrame((_, dt) => { if (g.current) g.current.rotation.y += dt * 0.08; });
  const { seen, level } = session;
  const vis = visibleSet(seen, level);
  const hubs = useMemo(() => LEVELS.map((l) => { const a = hubAngle(l.n); return [Math.cos(a) * 3.2, Math.sin(a) * 0.6, Math.sin(a) * 3.2] as V3; }), []);
  const leaves = vis.patterns.map((p, i) => {
    const h = hubs[p.level - 1], k = vis.patterns.filter((x) => x.level === p.level).indexOf(p);
    const a = hubAngle(p.level) + (k - 1) * 0.42;
    return { p, at: [Math.cos(a) * 5.2, h[1] + (k % 2 ? 0.9 : -0.6) + (i % 3) * 0.1, Math.sin(a) * 5.2] as V3 };
  });
  return (
    <group ref={g}>
      <Node at={[0, 0, 0]} color="#f5d000" size={0.62} active label="you" pulse={level > 1} />
      {LEVELS.map((l, i) => {
        const on = [...seen.keys()].some((id) => PATTERN[id].level === l.n);
        return (
          <group key={l.n}>
            <Line points={[[0, 0, 0], hubs[i]]} color={LV_HEX[i]} lineWidth={on ? 2.4 : 1} transparent opacity={on ? 0.9 : 0.25} />
            <Node at={hubs[i]} color={LV_HEX[i]} size={l.n === level ? 0.42 : 0.3} active={on || l.n === level} label={`${l.n} · ${l.name}`} pulse={l.n === level && level > 1} onClick={() => onPick(l.n)} />
          </group>
        );
      })}
      {leaves.map(({ p, at }) => (
        <group key={p.id}>
          <Line points={[hubs[p.level - 1], at]} color={LV_HEX[p.level - 1]} lineWidth={seen.has(p.id) ? 1.8 : 0.8} transparent opacity={seen.has(p.id) ? 0.85 : 0.3} dashed={!seen.has(p.id)} />
          <Node at={at} color={LV_HEX[p.level - 1]} size={0.2} active={seen.has(p.id)} label={p.label} />
        </group>
      ))}
    </group>
  );
}

export default function Map3D({ session, onPick }: { session: SessionModel; onPick: (n: number) => void }) {
  return (
    <Canvas camera={{ position: [0, 4.2, 10.5], fov: 45 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }} className="absolute inset-0">
      <ambientLight intensity={0.7} />
      <directionalLight position={[4, 8, 6]} intensity={1.1} />
      <Scene session={session} onPick={onPick} />
      <OrbitControls enablePan={false} enableZoom={false} />
    </Canvas>
  );
}
