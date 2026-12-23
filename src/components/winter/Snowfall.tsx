import { memo } from 'react';

type Flake = {
  left: string;
  size: number;
  duration: number;
  delay: number;
  drift: string;
  opacity: number;
  rest: string;
  glyph: string;
};

const PHONE: Flake[] = [
  { left: '6%', size: 13, duration: 16, delay: -2, drift: '16px', opacity: 0.8, rest: '12%', glyph: '❄' },
  { left: '18%', size: 9, duration: 19, delay: -8, drift: '-12px', opacity: 0.55, rest: '38%', glyph: '•' },
  { left: '31%', size: 15, duration: 14, delay: -5, drift: '22px', opacity: 0.7, rest: '64%', glyph: '❄' },
  { left: '44%', size: 8, duration: 21, delay: -11, drift: '-8px', opacity: 0.5, rest: '22%', glyph: '✻' },
  { left: '57%', size: 12, duration: 17, delay: -3, drift: '10px', opacity: 0.75, rest: '78%', glyph: '❄' },
  { left: '69%', size: 10, duration: 18, delay: -14, drift: '-18px', opacity: 0.6, rest: '48%', glyph: '•' },
  { left: '81%', size: 16, duration: 15, delay: -7, drift: '14px', opacity: 0.72, rest: '8%', glyph: '❄' },
  { left: '92%', size: 9, duration: 20, delay: -1, drift: '-6px', opacity: 0.5, rest: '70%', glyph: '✻' },
  { left: '12%', size: 11, duration: 22, delay: -16, drift: '8px', opacity: 0.45, rest: '86%', glyph: '•' },
  { left: '50%', size: 14, duration: 13, delay: -9, drift: '-14px', opacity: 0.66, rest: '30%', glyph: '❄' },
  { left: '74%', size: 8, duration: 18, delay: -12, drift: '20px', opacity: 0.48, rest: '55%', glyph: '✻' },
  { left: '38%', size: 10, duration: 16, delay: -4, drift: '-10px', opacity: 0.58, rest: '92%', glyph: '•' },
];

const HALL: Flake[] = [
  ...PHONE,
  { left: '3%', size: 22, duration: 12, delay: -6, drift: '28px', opacity: 0.55, rest: '18%', glyph: '❄' },
  { left: '24%', size: 18, duration: 15, delay: -10, drift: '-22px', opacity: 0.5, rest: '42%', glyph: '❄' },
  { left: '47%', size: 26, duration: 11, delay: -3, drift: '18px', opacity: 0.46, rest: '66%', glyph: '❄' },
  { left: '63%', size: 20, duration: 14, delay: -8, drift: '-16px', opacity: 0.52, rest: '28%', glyph: '❄' },
  { left: '86%', size: 24, duration: 13, delay: -1, drift: '24px', opacity: 0.48, rest: '74%', glyph: '❄' },
  { left: '15%', size: 16, duration: 17, delay: -13, drift: '12px', opacity: 0.4, rest: '50%', glyph: '✻' },
  { left: '72%', size: 19, duration: 16, delay: -5, drift: '-20px', opacity: 0.44, rest: '84%', glyph: '❄' },
  { left: '55%', size: 14, duration: 19, delay: -15, drift: '10px', opacity: 0.42, rest: '14%', glyph: '•' },
];

/** Decorative snow. Memoized so the timer clock does not rebuild the flakes four times a second. */
export const Snowfall = memo(function Snowfall({ hall = false }: { hall?: boolean }) {
  const flakes = hall ? HALL : PHONE;
  return (
    <div className="pointer-events-none absolute inset-0 z-[45] overflow-hidden" aria-hidden>
      {flakes.map((flake, index) => (
        <span
          key={index}
          className="snowflake"
          style={{
            left: flake.left,
            fontSize: flake.size,
            opacity: flake.opacity,
            animationDuration: `${flake.duration}s`,
            animationDelay: `${flake.delay}s`,
            ['--snow-drift' as string]: flake.drift,
            ['--snow-rest' as string]: flake.rest,
          }}
        >
          {flake.glyph}
        </span>
      ))}
    </div>
  );
});
