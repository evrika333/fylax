import { DecoLemon } from './DecoLemon';

/** [left %, top %, width vw, rotation deg, variant, depth 0 near … 2 far] */
const LEMONS: Array<[number, number, number, number, 'whole' | 'slice', number]> = [
  [-2, 6, 9, -22, 'whole', 0], [14, 1, 5, 30, 'slice', 2], [27, 10, 7, 14, 'slice', 1], [36, -3, 6, -12, 'whole', 2],
  [47, 4, 8, 26, 'whole', 0], [60, -2, 5, -30, 'slice', 1], [70, 6, 7, 10, 'whole', 2], [82, 0, 8, -18, 'slice', 0], [93, 8, 7, 34, 'whole', 1],
  [-3, 30, 7, 18, 'slice', 1], [30, 34, 5, -24, 'whole', 2], [96, 32, 6, -8, 'slice', 2], [-4, 52, 10, 8, 'whole', 0],
  [33, 58, 6, 40, 'slice', 1], [97, 56, 8, 22, 'whole', 0], [-2, 76, 7, -34, 'slice', 2], [31, 82, 8, -6, 'whole', 0],
  [44, 92, 6, 28, 'slice', 1], [58, 88, 7, -16, 'whole', 2], [72, 93, 8, 12, 'slice', 0], [86, 86, 6, -28, 'whole', 1], [12, 92, 6, 36, 'whole', 2],
];
const DEPTH = ['opacity-90 blur-[4px]', 'opacity-75 blur-[7px]', 'opacity-55 blur-[11px]'];

/** Lemons scattered across the page background: behind everything, standing still. */
export function LemonBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {LEMONS.map(([x, y, w, rot, variant, depth], i) => (
        <span key={i} className={`absolute ${DEPTH[depth]}`} style={{ left: `${x}%`, top: `${y}%`, width: `${w}vw`, transform: `rotate(${rot}deg)` }}>
          <DecoLemon variant={variant} className="h-auto w-full drop-shadow-[0_12px_14px_rgb(120_90_0/0.18)]" />
        </span>
      ))}
    </div>
  );
}
