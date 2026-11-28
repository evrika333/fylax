/**
 * The behaviour model as a 3D threshold chart (lazy-loaded).
 *   - one glass column per level; a glowing ring at the level's threshold (LEVEL_THRESHOLD)
 *   - every pattern that fires drops in as a block (height = its weight) onto its level's column;
 *     when the stack passes the ring, the ring lights up and the session reaches that level
 *   - in front of each column, a tile for every one of that level's patterns: all 135 variables,
 *     lit while active (a live signal, a scenario, or "simulate")
 * Click a column for all of that level's patterns; hover a tile for its name and weight.
 */
import { Canvas, useFrame } from '@react-three/fiber';
import { Edges, Html } from '@react-three/drei';
import { useMemo, useRef, useState } from 'react';
import type { Group, Mesh, MeshStandardMaterial } from 'three';
import { LEVEL_THRESHOLD, LEVELS, PATTERNS, SOURCES } from '@/data/levels';
import type { Pattern } from '@/data/types';
import type { SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';

const LV_HEX = ['#2f9e5c', '#7aa83a', '#c9ad00', '#e59a00', '#ec7a1f', '#e04a2a', '#c62828'];
const PITCH = 1.9;        // distance between columns
const UNIT = 1.35;        // scene units per unit of weight
const H_MAX = 4.4;        // glass column height
const TILE = 0.25, TILE_GAP = 0.07, TILES_PER_ROW = 4;
const colX = (n: number) => (n - 4) * PITCH;

/** one pattern block in a column's stack: drops in from above, then settles */
function Block({ y0, h, color }: { y0: number; h: number; color: string }) {
  const m = useRef<Mesh>(null);
  useFrame((_, dt) => {
    const mesh = m.current;
    if (!mesh) return;
    const target = y0 + h / 2;
    mesh.position.y += (target - mesh.position.y) * Math.min(1, dt * 6);
    const s = mesh.scale.y + (h - mesh.scale.y) * Math.min(1, dt * 6);
    mesh.scale.y = Math.max(0.001, s);
  });
  return (
    <mesh ref={m} position={[0, y0 + h / 2 + 2.2, 0]} scale={[1, 0.001, 1]}>
      <boxGeometry args={[0.86, 1, 0.86]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.45} roughness={0.35} />
      <Edges color="#ffffff" threshold={15} />
    </mesh>
  );
}

/** the threshold ring: flashes when the stack passes it */
function Ring({ y, passed, color }: { y: number; passed: boolean; color: string }) {
  const mat = useRef<MeshStandardMaterial>(null);
  const flash = useRef(0);
  const was = useRef(passed);
  useFrame((state, dt) => {
    if (passed && !was.current) flash.current = 1;
    was.current = passed;
    flash.current = Math.max(0, flash.current - dt * 0.9);
    if (mat.current) mat.current.emissiveIntensity = passed ? 0.9 + flash.current * 2.5 + 0.15 * Math.sin(state.clock.elapsedTime * 3) : 0.12;
  });
  return (
    <group position={[0, y, 0]}>
      {[[0, 0.62, 1.32, 0.06], [0, -0.62, 1.32, 0.06], [0.62, 0, 0.06, 1.32], [-0.62, 0, 0.06, 1.32]].map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0, z]}>
          <boxGeometry args={[w, 0.06, d]} />
          <meshStandardMaterial ref={i === 0 ? mat : undefined} color={passed ? color : '#9aa0a8'} emissive={color} emissiveIntensity={0.12} />
        </mesh>
      ))}
    </group>
  );
}

function Tile({ p, x, z, on, color, onHover }: { p: Pattern; x: number; z: number; on: boolean; color: string; onHover: (p: Pattern | null) => void }) {
  const m = useRef<Mesh>(null);
  useFrame((_, dt) => {
    if (!m.current) return;
    const target = on ? 0.14 : 0.03;
    m.current.scale.y += (target - m.current.scale.y) * Math.min(1, dt * 5);
    m.current.position.y = m.current.scale.y / 2;
  });
  return (
    <mesh ref={m} position={[x, 0.015, z]} scale={[1, 0.03, 1]}
      onPointerOver={(e) => { e.stopPropagation(); onHover(p); }} onPointerOut={() => onHover(null)}>
      <boxGeometry args={[TILE, 1, TILE]} />
      <meshStandardMaterial color={on ? color : '#8d939c'} emissive={color} emissiveIntensity={on ? 0.8 : 0} transparent opacity={on ? 1 : 0.4} />
    </mesh>
  );
}

function Column({ n, session, onPick, onHover }: { n: number; session: SessionModel; onPick: (n: number) => void; onHover: (p: Pattern | null) => void }) {
  const color = LV_HEX[n - 1];
  const level = LEVELS[n - 1];
  const all = useMemo(() => PATTERNS.filter((p) => p.level === n), [n]);
  const seen = all.filter((p) => session.seen.has(p.id)).sort((a, b) => session.seen.get(a.id)!.rel - session.seen.get(b.id)!.rel);
  const ev = session.evidence[n] || 0, th = LEVEL_THRESHOLD[n];
  const passed = n === 1 || ev >= th - 1e-9;
  const current = session.level === n;
  // stack blocks; shrink everything if the stack would overflow the glass
  const total = seen.reduce((s, p) => s + Math.abs(p.w), 0) * UNIT;
  const k = total > H_MAX ? H_MAX / total : 1;
  let y = 0;
  const blocks = seen.map((p) => { const h = Math.max(0.06, Math.abs(p.w) * UNIT * k); const b = { p, y0: y, h }; y += h; return b; });
  return (
    <group position={[colX(n), 0, 0]}>
      {/* the glass column */}
      <mesh position={[0, H_MAX / 2, 0]} onClick={(e) => { e.stopPropagation(); onPick(n); }}>
        <boxGeometry args={[1.1, H_MAX, 1.1]} />
        <meshStandardMaterial color={passed && n > 1 ? color : '#cfd3d9'} transparent opacity={current ? 0.2 : passed && n > 1 ? 0.12 : 0.06} depthWrite={false} />
        <Edges color={passed && n > 1 ? color : '#9aa0a8'} />
      </mesh>
      {blocks.map((b) => <Block key={b.p.id} y0={b.y0} h={b.h} color={color} />)}
      {n > 1 && <Ring y={Math.min(H_MAX, th * UNIT * k)} passed={passed} color={color} />}
      {/* every variable of this level */}
      {all.map((p, i) => {
        const row = Math.floor(i / TILES_PER_ROW), col = i % TILES_PER_ROW;
        const x = (col - (TILES_PER_ROW - 1) / 2) * (TILE + TILE_GAP), z = 1.05 + row * (TILE + TILE_GAP);
        return <Tile key={p.id} p={p} x={x} z={z} on={session.seen.has(p.id)} color={color} onHover={onHover} />;
      })}
      {/* labels */}
      <Html position={[0, H_MAX + 0.45, 0]} center distanceFactor={11} style={{ pointerEvents: 'none' }}>
        <span style={{ whiteSpace: 'nowrap', font: '800 14px Inter Variable, sans-serif', color: passed && n > 1 ? color : 'var(--muted)' }}>
          {n === 1 ? 'baseline' : `${ev.toFixed(1)} / ${th.toFixed(1)}`}
        </span>
      </Html>
      <Html position={[0, -0.05, 0.75]} center distanceFactor={11} style={{ pointerEvents: 'none' }}>
        <span style={{ whiteSpace: 'nowrap', font: '800 13px Inter Variable, sans-serif', color: current ? '#fff' : 'var(--ink)', background: current ? color : 'var(--surface)', border: `2px solid ${color}`, borderRadius: 999, padding: '1px 8px' }}>{n} {level.name}</span>
      </Html>
    </group>
  );
}

function Scene({ session, onPick, onHover }: { session: SessionModel; onPick: (n: number) => void; onHover: (p: Pattern | null) => void }) {
  useModel(session);
  const g = useRef<Group>(null);
  useFrame((state) => { if (g.current) g.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.18) * 0.16; });
  return (
    <group ref={g} position={[0, -1.6, -0.6]}>
      {LEVELS.map((l) => <Column key={l.n} n={l.n} session={session} onPick={onPick} onHover={onHover} />)}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 1.4]}>
        <planeGeometry args={[7 * PITCH + 0.6, 6]} />
        <meshStandardMaterial color="#8a8f98" transparent opacity={0.08} />
      </mesh>
    </group>
  );
}

export default function Threshold3D({ session, onPick, active = true }: { session: SessionModel; onPick: (n: number) => void; active?: boolean }) {
  useModel(session);
  const [hover, setHover] = useState<Pattern | null>(null);
  const activeCount = PATTERNS.filter((p) => session.seen.has(p.id)).length;
  return (
    <div className="absolute inset-0">
      <Canvas frameloop={active ? 'always' : 'never'} camera={{ position: [0, 4.2, 12], fov: 42 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }}>
        <ambientLight intensity={0.8} />
        <directionalLight position={[4, 9, 7]} intensity={1.15} />
        <Scene session={session} onPick={onPick} onHover={setHover} />
      </Canvas>
      <div className="pointer-events-none absolute left-4 top-2 flex items-baseline gap-2 rounded-xl bg-surface/85 px-3 py-1.5 text-sm shadow-card">
        <b className="text-lg font-black text-ink tabular">{activeCount}</b><span className="text-muted">of <b className="text-ink tabular">{PATTERNS.length}</b> behaviour variables active</span>
      </div>
      <div className="pointer-events-none absolute right-4 top-2 rounded-xl bg-surface/90 px-3 py-1.5 text-sm shadow-card" hidden={!hover}>
        {hover && <>
          <b className="text-ink">{hover.label}</b> <span className="text-muted">· level {hover.level} · {SOURCES[hover.src].name} · w {hover.w > 0 ? '+' : ''}{hover.w.toFixed(1)}</span>
          <span className="block text-muted">{hover.hint}{session.seen.has(hover.id) ? ' · active' : ''}</span>
        </>}
      </div>
    </div>
  );
}

