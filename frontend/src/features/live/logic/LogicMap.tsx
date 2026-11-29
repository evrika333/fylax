import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Clock, Landmark, Scale, Telescope, type LucideIcon } from 'lucide-react';
import { LEVEL_THRESHOLD, LEVELS, SOURCES } from '@/data/levels';
import { DECAY, DECISION_TREE, FLOORS, type Branch } from '@/data/logic';
import type { SourceId } from '@/data/types';
import { branchState, sourceCounts, topWeights } from '@/core/logic';
import { PATTERN, type SessionModel } from '@/core/session';
import { useModel } from '@/stores/useModel';
import { Card } from '@/ui/Card';
import { behaviourIcon, LV_HEX } from '@/ui/behaviourIcon';
import { cn } from '@/ui/cn';
import { LogicTrail } from './LogicTrail';

// ---- layout, in viewBox units (the SVG scales to the panel)
const W = 1400, H = 860;
const HUB = { x: 470, y: 430, r: 74 };
/** the four input branches on the left: what Lemon reads, and what can move the level */
const LEFT = { x: 292, leafR: 214, ys: { watch: 100, weigh: 320, time: 548, rules: 762 } };
/** the decision tree on the right: one row per level, 7 on top */
const TREE = { lvX: 600, lvW: 196, actX: 816, actW: 220, safeX: 1052, riskX: 1228, brW: 166, rowH: 118, top: 66 };
const rowY = (n: number) => TREE.top + (7 - n) * TREE.rowH;
const SAFE = '#2f9e44', RISK = '#d9480f';

const SRC_ORDER: SourceId[] = ['call', 'msg', 'app', 'device', 'typing', 'login', 'account', 'payment'];
const curve = (x1: number, y1: number, x2: number, y2: number) => { const mx = (x1 + x2) / 2; return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`; };

/**
 * The Logic view: Lemon's whole logic as a live mind map. Left: what it reads (sources), how much each
 * behaviour weighs right now, how time washes suspicion out, and the rules no evidence can override,
 * all feeding the level. Right: the decision tree, one row per level: Lemon's step there and the
 * customer's possible answers (safe ones calm it down, risky ones push it up). Everything is lit from
 * the session as it runs, and the trail below is the path this session actually took.
 */
export function LogicMap({ session: s }: { session: SessionModel }) {
  useModel(s);
  // the countdowns (quiet time, next step down) move every second, even when the session doesn't re-render
  const [, setNow] = useState(0);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const lv = s.level, col = LV_HEX[lv - 1];
  const decay = s.decayInfo();
  const srcs = sourceCounts(s);
  const heavy = topWeights(s, 6);
  const calming = s.target < lv;

  return (
    <Card id="logicMap" className="col-span-2 flex min-h-0 flex-col overflow-hidden">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="min-h-0 w-full flex-1" role="img"
        aria-label={`Lemon's logic: level ${lv}${calming ? `, calming down to ${s.target}` : ''}`}>
        <defs>
          <marker id="lgArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" />
          </marker>
        </defs>

        {/* ---------------- connectors: inputs → hub → levels */}
        {(Object.values(LEFT.ys)).map((y) => <path key={y} d={curve(LEFT.x + 66, y, HUB.x - HUB.r, HUB.y)} fill="none" stroke="var(--line)" strokeWidth={4} />)}
        {LEVELS.map((l) => (
          <path key={l.n} d={curve(HUB.x + HUB.r, HUB.y, TREE.lvX, rowY(l.n))} fill="none"
            stroke={l.n === lv ? col : 'var(--line)'} strokeWidth={l.n === lv ? 7 : 3}
            strokeDasharray={l.n === s.target && calming ? '10 8' : undefined} />
        ))}

        {/* ---------------- the live variables, above and below the hub: the numbers behind the level */}
        <VarTable x={392} y={44} title="EVIDENCE Σw" rows={evidenceRows(s)} />
        <VarTable x={392} y={574} title="STATE" rows={stateRows(s)} />

        {/* ---------------- hub: the level */}
        <circle cx={HUB.x} cy={HUB.y} r={HUB.r + 10} fill={col} opacity={0.18} />
        <circle cx={HUB.x} cy={HUB.y} r={HUB.r} fill={col} />
        <text x={HUB.x} y={HUB.y - 22} textAnchor="middle" fontSize={20} fontWeight={700} fill="#111">Lemon</text>
        <text id="lgLevel" x={HUB.x} y={HUB.y + 40} textAnchor="middle" fontSize={68} fontWeight={900} fill="#111">{lv}</text>
        {calming && (
          <g>
            <text x={HUB.x} y={HUB.y + HUB.r + 36} textAnchor="middle" fontSize={22} fontWeight={800} fill={SAFE}>↓ {s.target}{decay.nextDropS != null ? ` in ${Math.ceil(decay.nextDropS)} s` : ''}</text>
          </g>
        )}

        {/* ---------------- WATCH: the sources */}
        <BranchHub x={LEFT.x} y={LEFT.ys.watch} icon={Telescope} label="Watch" lit={Object.values(srcs).some(Boolean)} col={col} />
        {SRC_ORDER.map((k, i) => {
          const x = 14 + (i % 4) * 52, y = LEFT.ys.watch - 52 + Math.floor(i / 4) * 56, n = srcs[k];
          return (
            <g key={k} data-src={k} data-on={n ? '1' : '0'}>
              <title>{SOURCES[k].name}{n ? `: ${n} behaviour${n > 1 ? 's' : ''}` : ''}</title>
              <rect x={x} y={y} width={46} height={46} rx={12} fill={n ? col : 'var(--surface-2)'} stroke={n ? col : 'var(--line)'} strokeWidth={2} />
              <text x={x + 23} y={y + 31} textAnchor="middle" fontSize={22} fill={n ? '#111' : 'var(--muted)'}>{SOURCES[k].icon}</text>
              {n > 0 && <><circle cx={x + 42} cy={y + 4} r={11} fill="#111" /><text x={x + 42} y={y + 9} textAnchor="middle" fontSize={14} fontWeight={800} fill="#fff">{n}</text></>}
            </g>
          );
        })}
        <path d={`M${LEFT.leafR},${LEFT.ys.watch} L${LEFT.x - 66},${LEFT.ys.watch}`} stroke="var(--line)" strokeWidth={3} />

        {/* ---------------- WEIGH: what weighs most right now */}
        <BranchHub x={LEFT.x} y={LEFT.ys.weigh} icon={Scale} label="Weigh" lit={heavy.length > 0} col={col} />
        {heavy.length === 0 && <text x={LEFT.leafR} y={LEFT.ys.weigh + 8} textAnchor="end" fontSize={20} fill="var(--muted)">nothing yet</text>}
        {heavy.map((h, i) => {
          const y = LEFT.ys.weigh - ((heavy.length - 1) * 34) / 2 + i * 34, Icon = behaviourIcon(h.id), c = LV_HEX[h.level - 1];
          const barW = Math.max(4, Math.min(120, h.w * 60));
          return (
            <g key={h.id} data-weigh={h.id}>
              <title>{PATTERN[h.id].label}: weight {h.full} × {Math.round(h.left * 100)}% left{h.holding ? ' (still going on: not fading)' : ''}</title>
              <path d={curve(LEFT.leafR, y, LEFT.x - 66, LEFT.ys.weigh)} fill="none" stroke="var(--line)" strokeWidth={2.5} />
              <circle cx={18} cy={y} r={16} fill={c} />
              <Icon x={6} y={y - 12} width={24} height={24} color="#111" strokeWidth={2.4} />
              <rect x={42} y={y - 9} width={124} height={18} rx={9} fill="var(--surface-2)" />
              <rect x={42} y={y - 9} width={barW} height={18} rx={9} fill={c} opacity={h.holding ? 1 : 0.55 + 0.45 * h.left} />
              <text x={LEFT.leafR} y={y + 7} textAnchor="end" fontSize={19} fontWeight={800} fill="var(--ink)" className="tabular">{h.w.toFixed(1)}</text>
            </g>
          );
        })}

        {/* ---------------- TIME: how suspicion fades */}
        <BranchHub x={LEFT.x} y={LEFT.ys.time} icon={Clock} label="Time" lit={decay.fading || calming} col={SAFE} />
        {[
          { k: 'quiet', t: s.seen.size ? `quiet ${Math.floor(decay.quietS)} s` : 'quiet', on: s.seen.size > 0 },
          { k: 'grace', t: decay.graceLeftS > 0 ? `fades in ${Math.ceil(decay.graceLeftS)} s` : `after ${DECAY.graceS} s: fading`, on: decay.fading },
          { k: 'half', t: `½ every ${DECAY.halfLifeS[2]}–${DECAY.halfLifeS[7]} s`, on: decay.fading },
          { k: 'step', t: decay.nextDropS != null ? `↓ 1 level in ${Math.ceil(decay.nextDropS)} s` : `↓ 1 level / ${DECAY.stepDownS} s`, on: calming },
        ].map((r, i) => {
          const y = LEFT.ys.time - 66 + i * 44;
          return (
            <g key={r.k} data-time={r.k} data-on={r.on ? '1' : '0'}>
              <path d={curve(LEFT.leafR + 4, y, LEFT.x - 66, LEFT.ys.time)} fill="none" stroke={r.on ? SAFE : 'var(--line)'} strokeWidth={2.5} />
              <text x={LEFT.leafR} y={y + 7} textAnchor="end" fontSize={18} fontWeight={r.on ? 800 : 500} fill={r.on ? SAFE : 'var(--muted)'} className="tabular">{r.t}</text>
            </g>
          );
        })}

        {/* ---------------- RULES: floors no evidence can talk down */}
        <BranchHub x={LEFT.x} y={LEFT.ys.rules} icon={Landmark} label="Rules" lit={s.floors.size > 0} col={LV_HEX[6]} />
        {FLOORS.map((f, i) => {
          const y = LEFT.ys.rules - 66 + i * 44, on = s.floors.has(f.id);
          return (
            <g key={f.id} data-floor={f.id} data-on={on ? '1' : '0'}>
              <title>{f.label}: the level stays at {f.level} or more</title>
              <path d={curve(LEFT.leafR + 4, y, LEFT.x - 66, LEFT.ys.rules)} fill="none" stroke={on ? LV_HEX[6] : 'var(--line)'} strokeWidth={2.5} />
              <text x={LEFT.leafR - 44} y={y + 7} textAnchor="end" fontSize={18} fontWeight={on ? 800 : 500} fill={on ? 'var(--ink)' : 'var(--muted)'}>{f.short}</text>
              <rect x={LEFT.leafR - 36} y={y - 14} width={36} height={28} rx={8} fill={on ? LV_HEX[f.level - 1] : 'var(--surface-2)'} />
              <text x={LEFT.leafR - 18} y={y + 7} textAnchor="middle" fontSize={18} fontWeight={900} fill={on ? '#111' : 'var(--muted)'}>≥{f.level}</text>
            </g>
          );
        })}

        {/* ---------------- the decision tree: level → Lemon's step → the customer's answers */}
        <text x={TREE.lvX + TREE.lvW / 2} y={24} textAnchor="middle" fontSize={17} fontWeight={700} fill="var(--muted)" letterSpacing={2}>LEVEL</text>
        <text x={TREE.actX + TREE.actW / 2} y={24} textAnchor="middle" fontSize={17} fontWeight={700} fill="var(--muted)" letterSpacing={2}>LEMON DOES</text>
        <text x={TREE.safeX + TREE.brW / 2} y={24} textAnchor="middle" fontSize={17} fontWeight={700} fill={SAFE} letterSpacing={2}>SAFE ANSWER</text>
        <text x={TREE.riskX + TREE.brW / 2} y={24} textAnchor="middle" fontSize={17} fontWeight={700} fill={RISK} letterSpacing={2}>RISKY ANSWER</text>
        {DECISION_TREE.map((node) => {
          const n = node.level, y = rowY(n), here = n === lv, c = LV_HEX[n - 1];
          const ev = s.evidence[n] || 0, th = LEVEL_THRESHOLD[n] || 0;
          return (
            <g key={n} data-row={n} data-here={here ? '1' : '0'}>
              {here && <rect x={TREE.lvX - 14} y={y - TREE.rowH / 2 + 6} width={W - TREE.lvX + 8} height={TREE.rowH - 12} rx={22} fill={c} opacity={0.16} />}
              {n === s.target && calming && <rect x={TREE.lvX - 14} y={y - TREE.rowH / 2 + 6} width={W - TREE.lvX + 8} height={TREE.rowH - 12} rx={22} fill="none" stroke={SAFE} strokeWidth={3} strokeDasharray="10 8" />}
              {/* level pill, with how full its evidence is */}
              <rect x={TREE.lvX} y={y - 30} width={TREE.lvW} height={60} rx={16} fill={here ? c : 'var(--surface)'} stroke={c} strokeWidth={here ? 0 : 3} />
              <text x={TREE.lvX + 34} y={y + 14} textAnchor="middle" fontSize={40} fontWeight={900} fill={here ? '#111' : 'var(--ink)'}>{n}</text>
              <text x={TREE.lvX + 64} y={y - 2} fontSize={15} fontWeight={800} fill={here ? '#111' : 'var(--ink)'}>{LEVELS[n - 1].name}</text>
              {n > 1 && <>
                <rect x={TREE.lvX + 64} y={y + 9} width={118} height={8} rx={4} fill={here ? 'rgb(0 0 0 / 0.18)' : 'var(--surface-2)'} />
                <rect x={TREE.lvX + 64} y={y + 9} width={Math.max(0, Math.min(118, (ev / th) * 118))} height={8} rx={4} fill={here ? '#111' : c} />
              </>}
              <path d={`M${TREE.lvX + TREE.lvW},${y} L${TREE.actX - 4},${y}`} stroke={here ? c : 'var(--line)'} strokeWidth={here ? 5 : 3} markerEnd="url(#lgArrow)" />
              {/* Lemon's step */}
              <rect x={TREE.actX} y={y - 26} width={TREE.actW} height={52} rx={14} fill={here ? 'var(--surface)' : 'var(--surface-2)'} stroke={here ? c : 'var(--line)'} strokeWidth={here ? 4 : 2} />
              <text x={TREE.actX + TREE.actW / 2} y={y + 7} textAnchor="middle" fontSize={18} fontWeight={here ? 800 : 600} fill={here ? 'var(--ink)' : 'var(--muted)'}>{node.act}</text>
              <title>Level {n} {LEVELS[n - 1].name}: {node.act} ({node.where}). Evidence {ev.toFixed(2)} of {th}.</title>
              {/* risky first: their lines then pass under the safe answers' pills */}
              <Answers node={node.branches.filter((b) => b.kind === 'risky')} x={TREE.riskX} y={y} level={n} here={here} s={s} />
              <Answers node={node.branches.filter((b) => b.kind === 'safe')} x={TREE.safeX} y={y} level={n} here={here} s={s} />
            </g>
          );
        })}
        {/* time pushes down, risky answers push up */}
        <g aria-hidden>
          <line x1={TREE.lvX - 30} y1={rowY(7)} x2={TREE.lvX - 30} y2={rowY(1)} stroke="var(--line)" strokeWidth={3} />
          <ArrowUp x={TREE.lvX - 44} y={rowY(6) - 14} width={28} height={28} color={RISK} strokeWidth={3} />
          <ArrowDown x={TREE.lvX - 44} y={rowY(3) - 14} width={28} height={28} color={SAFE} strokeWidth={3} />
        </g>
      </svg>
      <LogicTrail session={s} />
    </Card>
  );
}

/** a branch of the input side: icon + name in a pill, joined to the hub */
function BranchHub({ x, y, icon: Icon, label, lit, col }: { x: number; y: number; icon: LucideIcon; label: string; lit: boolean; col: string }) {
  return (
    <g data-branch={label.toLowerCase()} data-on={lit ? '1' : '0'}>
      <rect x={x - 66} y={y - 26} width={132} height={52} rx={26} fill={lit ? col : 'var(--surface)'} stroke={lit ? col : 'var(--line)'} strokeWidth={3} />
      <Icon x={x - 52} y={y - 13} width={26} height={26} color={lit ? '#111' : 'var(--muted)'} strokeWidth={2.4} />
      <text x={x + 14} y={y + 8} textAnchor="middle" fontSize={22} fontWeight={800} fill={lit ? '#111' : 'var(--ink)'}>{label}</text>
    </g>
  );
}

/** the answers of one kind (safe or risky) at a level, stacked; the ones taken this session are filled */
function Answers({ node: bs, x, y, level, here, s }: { node: Branch[]; x: number; y: number; level: number; here: boolean; s: SessionModel }) {
  const h = 30, gap = 4, top = y - (bs.length * h + (bs.length - 1) * gap) / 2;
  return (
    <>
      {bs.map((b, i) => {
        const st = branchState(s, b, level), by = top + i * (h + gap), c = b.kind === 'safe' ? SAFE : RISK;
        return (
          <g key={b.label} data-answer={b.pattern || `${b.kind}-${level}`} data-state={st || 'none'} className={cn(st === 'on' && 'lg-pulse')}>
            {b.pattern && <title>{PATTERN[b.pattern]?.label}{PATTERN[b.pattern]?.relief ? `: clears ${Math.round((PATTERN[b.pattern].relief || 0) * 100)}% of the suspicion` : ''}</title>}
            <path d={curve(TREE.actX + TREE.actW, y, x, by + h / 2)} fill="none" stroke={st ? c : here ? 'var(--muted)' : 'var(--line)'} strokeWidth={st ? 4 : 2} opacity={st || here ? 1 : 0.6} />
            <rect x={x} y={by} width={TREE.brW} height={h} rx={h / 2} fill={st ? c : 'var(--surface)'} stroke={c} strokeWidth={2} opacity={st || here ? 1 : 0.55} />
            {st && <Check x={x + 7} y={by + 5} width={20} height={20} color="#fff" strokeWidth={3.4} />}
            <text x={x + (st ? 30 : 12)} y={by + 20} fontSize={14} fontWeight={700} fill={st ? '#fff' : c} opacity={st || here ? 1 : 0.8}>{b.label}</text>
          </g>
        );
      })}
    </>
  );
}


interface VarRow { k: string; v: string; on?: boolean; col?: string }

/** the evidence maths per level: summed live weight vs its threshold, plus totals */
function evidenceRows(s: SessionModel): VarRow[] {
  const rows: VarRow[] = [];
  let total = 0;
  for (let n = 7; n >= 2; n--) {
    const ev = s.evidence[n] || 0, th = LEVEL_THRESHOLD[n];
    total += Math.max(0, ev);
    rows.push({ k: `L${n} ${ev.toFixed(2)}/${th.toFixed(1)}`, v: ev >= th - 1e-9 ? '✓' : `${Math.round(Math.max(0, ev / th) * 100)}%`, on: ev > 0.005, col: LV_HEX[n - 1] });
  }
  const ups = s.trail.filter((t) => t.kind === 'up').length, downs = s.trail.filter((t) => t.kind === 'down').length;
  rows.push({ k: 'Σ suspicion', v: total.toFixed(2), on: total > 0 });
  rows.push({ k: 'level → target', v: `${s.level} → ${s.target}`, on: s.level > 1 });
  rows.push({ k: 'steps ↑ / ↓', v: `${ups} / ${downs}`, on: ups + downs > 0 });
  rows.push({ k: 'risk model p', v: s.risk ? s.risk.score.toFixed(2) : '—', on: !!s.risk && s.risk.score > 0 });
  rows.push({ k: 'bank tier', v: s.maxTier, on: s.maxTier !== 'T0' });
  return rows;
}

/** the session's state vector: who holds the phone, what's live, what's fading, what was answered */
function stateRows(s: SessionModel): VarRow[] {
  const st = [...s.seen.values()];
  const d = s.decayInfo();
  const safe = s.trail.filter((t) => t.kind === 'safe').length, risky = s.trail.filter((t) => t.kind === 'risky').length;
  const fadedN = s.trail.filter((t) => t.kind === 'fade').length;
  const left = st.length ? st.reduce((a, x) => a + x.scale * x.factor, 0) / st.length : 1;
  return [
    { k: 'owner match', v: `${s.owner}%`, on: s.owner < 97 },
    { k: 'normality', v: `${s.normality}%`, on: s.normality < 97 },
    { k: 'patterns seen', v: String(st.length), on: st.length > 0 },
    { k: 'hold / fade', v: `${st.filter((x) => x.holding).length} / ${st.filter((x) => !x.holding && x.factor < 1).length}`, on: d.fading },
    { k: 'weight left', v: `${Math.round(left * 100)}%`, on: left < 0.999 },
    { k: 'forgotten', v: String(fadedN), on: fadedN > 0 },
    { k: 'answers ✓ / ✗', v: `${safe} / ${risky}`, on: safe + risky > 0, col: safe > risky ? SAFE : risky ? RISK : undefined },
    { k: 'quiet for', v: `${Math.floor(d.quietS)} s`, on: s.seen.size > 0 },
    { k: 'next step ↓', v: d.nextDropS != null ? `${Math.ceil(d.nextDropS)} s` : '—', on: d.nextDropS != null, col: SAFE },
    { k: 'floors', v: s.floors.size ? String(s.floors.size) : '0', on: s.floors.size > 0, col: LV_HEX[6] },
    { k: 'call', v: s.call.state, on: s.call.state === 'connected' || s.call.state === 'ringing' },
    { k: 'payments', v: String(Object.keys(s.payments).length), on: Object.keys(s.payments).length > 0 },
    { k: 'guardian', v: s.guardian?.req?.status || '—', on: !!s.guardian?.req },
  ];
}

/** a small table of live variables, monospace, lit rows in colour */
function VarTable({ x, y, title, rows }: { x: number; y: number; title: string; rows: VarRow[] }) {
  const RH = 20, W2 = 156;
  return (
    <g data-vars={title}>
      <rect x={x - 8} y={y - 18} width={W2 + 16} height={rows.length * RH + 30} rx={12} fill="var(--surface-2)" opacity={0.85} />
      <text x={x} y={y} fontSize={12} fontWeight={800} fill="var(--muted)" letterSpacing={1.5}>{title}</text>
      {rows.map((r, i) => (
        <g key={r.k} data-var={r.k}>
          <text x={x} y={y + 22 + i * RH} fontSize={13} fontWeight={r.on ? 700 : 500} fill={r.on ? (r.col || 'var(--ink)') : 'var(--muted)'} opacity={r.on ? 1 : 0.7} className="tabular">{r.k}</text>
          <text x={x + W2} y={y + 22 + i * RH} textAnchor="end" fontSize={13} fontWeight={800} fill={r.on ? (r.col || 'var(--ink)') : 'var(--muted)'} opacity={r.on ? 1 : 0.7} className="tabular">{r.v}</text>
        </g>
      ))}
    </g>
  );
}
