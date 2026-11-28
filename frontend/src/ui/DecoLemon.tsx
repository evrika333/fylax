import { useId } from 'react';

/** A decorative lemon illustration: a whole lemon (gradient peel, dimples, shine, leaf) or a slice. */
export function DecoLemon({ variant = 'whole', className }: { variant?: 'whole' | 'slice'; className?: string }) {
  const id = useId().replace(/:/g, '');
  if (variant === 'slice') {
    return (
      <svg viewBox="0 0 100 100" className={className} aria-hidden>
        <defs>
          <radialGradient id={`${id}j`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fff7b0" />
            <stop offset="70%" stopColor="#ffe04a" />
            <stop offset="100%" stopColor="#f5c800" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="48" fill="#f2c200" />
        <circle cx="50" cy="50" r="43" fill="#fffbe6" />
        <circle cx="50" cy="50" r="39" fill={`url(#${id}j)`} />
        {Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return <line key={i} x1="50" y1="50" x2={50 + Math.cos(a) * 39} y2={50 + Math.sin(a) * 39} stroke="#fffbe6" strokeWidth="2.4" strokeLinecap="round" />;
        })}
        <circle cx="50" cy="50" r="5" fill="#fffbe6" />
        <ellipse cx="36" cy="32" rx="9" ry="4" fill="#fff" opacity=".45" transform="rotate(-35 36 32)" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 100" className={className} aria-hidden>
      <defs>
        <radialGradient id={`${id}p`} cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#fff38a" />
          <stop offset="45%" stopColor="#ffd60a" />
          <stop offset="85%" stopColor="#f0b800" />
          <stop offset="100%" stopColor="#d99c00" />
        </radialGradient>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7dd36b" />
          <stop offset="100%" stopColor="#2f8f3c" />
        </linearGradient>
      </defs>
      {/* peel: an ellipse with pointed ends */}
      <path d="M8 56 C 6 50, 10 46, 16 44 C 26 22, 60 14, 86 26 C 96 30, 104 36, 108 42 C 114 44, 116 50, 112 55 C 108 76, 76 90, 46 86 C 30 84, 18 76, 14 68 C 9 66, 7 61, 8 56 Z" fill={`url(#${id}p)`} />
      {/* dimples */}
      {[[34, 40], [48, 32], [62, 36], [76, 44], [40, 58], [56, 52], [70, 60], [86, 56], [52, 70], [30, 66]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="1.4" fill="#d99c00" opacity=".35" />
      ))}
      {/* shine */}
      <ellipse cx="44" cy="34" rx="16" ry="6" fill="#fff" opacity=".55" transform="rotate(-18 44 34)" />
      <ellipse cx="34" cy="44" rx="4" ry="2" fill="#fff" opacity=".5" transform="rotate(-25 34 44)" />
      {/* stem nub + leaf */}
      <path d="M106 42 q6 -2 8 -6" stroke="#6b5200" strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d="M110 38 C 104 20, 86 10, 70 12 C 78 26, 94 38, 110 38 Z" fill={`url(#${id}l)`} />
      <path d="M110 38 C 98 30, 86 22, 74 14" stroke="#e9ffe0" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity=".7" />
    </svg>
  );
}
