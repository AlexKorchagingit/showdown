const GARLAND_LIGHTS = ['#F2D8A7', '#D99962', '#8C4C27', '#F6E7C4', '#E7B56A'] as const;

function Bow({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-1 6C-12 0-16 8-10 13C-6 16-2 12-1 8Z" fill="#8E242C" />
      <path d="M1 6C12 0 16 8 10 13C6 16 2 12 1 8Z" fill="#C5363C" />
      <path d="M-8.5 7.5C-6.2 8.8-3.4 8.6-1.6 7.2" fill="none" stroke="#F0C9A0" strokeWidth="0.7" opacity="0.7" />
      <path d="M8.5 7.5C6.2 8.8 3.4 8.6 1.6 7.2" fill="none" stroke="#F0C9A0" strokeWidth="0.7" opacity="0.55" />
      <path d="M-1.4 9.2C-3.2 16-6.4 20.5-8.8 24.5L-5.2 23.2C-3.4 19.2-1.6 14.6-0.4 10.2Z" fill="#8E242C" />
      <path d="M1.4 9.2C3.4 16 6.6 20.2 9.2 24.2L5.6 23.4C3.6 19.2 1.8 14.6 0.4 10.2Z" fill="#C5363C" />
      <rect x="-2.4" y="5.4" width="4.8" height="4.6" rx="1.4" fill="#E0B15A" />
      <circle cx="-0.6" cy="7" r="0.7" fill="#F6E7C4" />
    </g>
  );
}

function GarlandEnd({ side }: { side: 'left' | 'right' }) {
  const mirror = side === 'right';
  return (
    <svg
      viewBox="0 0 88 78"
      className={`pointer-events-none absolute top-0 h-[4.75rem] w-[5.25rem] ${side === 'left' ? 'left-0' : 'right-0'}`}
      aria-hidden
    >
      <g transform={mirror ? 'translate(88 0) scale(-1 1)' : undefined}>
        <Bow x={58} y={4} />
      </g>
    </svg>
  );
}

/** Copper garland hung across the top of a club screen. */
export function Garland() {
  const bulbs = Array.from({ length: 12 }, (_, index) => {
    const x = 28 + index * 31;
    const sag = Math.sin((index / 11) * Math.PI) * 10;
    return { x, y: 10 + sag, color: GARLAND_LIGHTS[index % GARLAND_LIGHTS.length], delay: `${index * 0.18}s` };
  });

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[4.75rem]" aria-hidden>
      <svg
        viewBox="0 0 400 36"
        preserveAspectRatio="none"
        className="absolute inset-x-0 top-0 h-9 w-full"
      >
        <path
          d="M0 6 C 70 22, 130 4, 200 16 S 330 24, 400 8"
          fill="none"
          stroke="#3A241C"
          strokeWidth="2.2"
        />
        <path
          d="M0 6 C 70 22, 130 4, 200 16 S 330 24, 400 8"
          fill="none"
          stroke="#8C4C27"
          strokeWidth="0.8"
          opacity="0.85"
        />
        {bulbs.map((bulb) => (
          <g key={bulb.x}>
            <line x1={bulb.x} y1={bulb.y - 5} x2={bulb.x} y2={bulb.y} stroke="#5A3828" strokeWidth="1" />
            <ellipse
              className="garland-glow"
              cx={bulb.x}
              cy={bulb.y + 4}
              rx="6.2"
              ry="7.4"
              fill={bulb.color}
              style={{ animationDelay: bulb.delay }}
            />
            <ellipse
              className="garland-bulb"
              cx={bulb.x}
              cy={bulb.y + 4}
              rx="3.4"
              ry="4.6"
              fill={bulb.color}
              style={{ animationDelay: bulb.delay }}
            />
            <ellipse cx={bulb.x - 0.8} cy={bulb.y + 2.6} rx="1.1" ry="1.4" fill="#F7E7C8" opacity="0.7" />
          </g>
        ))}
      </svg>
      <GarlandEnd side="left" />
      <GarlandEnd side="right" />
    </div>
  );
}
