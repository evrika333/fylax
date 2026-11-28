import { DecoLemon } from './DecoLemon';

/** a few large lemons in the outer corners and edges: [left %, top %, width vw, rotation deg, variant] */
const LEMONS: Array<[number, number, number, number, 'whole' | 'slice']> = [
  [-7, 62, 17, 18, 'whole'],     // left edge, low
  [-5, -9, 13, -14, 'slice'],    // top-left corner (behind the margin, clear of the logo)
  [86, -12, 16, 24, 'whole'],    // top-right corner
  [90, 74, 15, -20, 'slice'],    // bottom-right corner
  [40, 90, 14, 8, 'whole'],      // bottom edge, centre
  [25, -11, 9, 30, 'slice'],     // top edge, above the phone
];

/**
 * Lemons in the page background: few, large, washed out and soft, only in the margins. They belong
 * to the calm state: as the threat level rises they fade out (gone at 7 Loss), see .lemon-backdrop
 * in styles/app.css.
 */
export function LemonBackdrop() {
  return (
    <div aria-hidden className="lemon-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {LEMONS.map(([x, y, w, rot, variant], i) => (
        <span key={i} className="absolute blur-[6px]" style={{ left: `${x}%`, top: `${y}%`, width: `${w}vw`, transform: `rotate(${rot}deg)` }}>
          <DecoLemon variant={variant} className="h-auto w-full" />
        </span>
      ))}
    </div>
  );
}
