const GARLAND_LIGHTS = ['#F2D8A7', '#D99962', '#8C4C27', '#F6E7C4', '#E7B56A'] as const;

function PineCone({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="34" rx="16" ry="6" fill="#D5E4EC" />
      <ellipse cx="-2" cy="32.5" rx="12" ry="4.2" fill="#F7FBFD" />
      <ellipse cx="4" cy="33.4" rx="8" ry="3.2" fill="#FFFFFF" />
      <path d="M0 1.5C-2.2 4.2-2 7.2 0 8.4C2 7.2 2.2 4.2 0 1.5Z" fill="#5A301C" />
      <ellipse cx="0" cy="11" rx="5.2" ry="3.4" fill="#7A4528" />
      <ellipse cx="-4.4" cy="15.2" rx="4.6" ry="3.2" fill="#6A3B22" />
      <ellipse cx="4.4" cy="15.2" rx="4.6" ry="3.2" fill="#8C5432" />
      <ellipse cx="0" cy="18.6" rx="5.4" ry="3.3" fill="#7A4528" />
      <ellipse cx="-5.2" cy="22.4" rx="4.8" ry="3.3" fill="#5E341E" />
      <ellipse cx="5.2" cy="22.4" rx="4.8" ry="3.3" fill="#8C5432" />
      <ellipse cx="0" cy="25.6" rx="5.6" ry="3.4" fill="#6A3B22" />
      <ellipse cx="-3.6" cy="29.2" rx="4.2" ry="3" fill="#7A4528" />
      <ellipse cx="3.8" cy="29.2" rx="4.2" ry="3" fill="#8C5432" />
      <ellipse cx="-1.6" cy="10.2" rx="3.2" ry="1.5" fill="#F7FBFD" />
      <ellipse cx="3.2" cy="16.4" rx="2.1" ry="1.1" fill="#FFFFFF" opacity="0.92" />
      <circle cx="-3.4" cy="23.2" r="1.15" fill="#F4F8FB" />
    </g>
  );
}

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
        <PineCone x={24} y={28} />
        <Bow x={58} y={4} />
      </g>
    </svg>
  );
}

/** Copper garland hung across the top of a club screen. */
export function Garland() {
  const bulbs = Array.from({ length: 11 }, (_, index) => {
    const x = 28 + index * 31;
    const sag = Math.sin((index / 10) * Math.PI) * 10;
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

/** Packed snow drifts along the bottom of the profile. */
export function Snowdrift() {
  return (
    <svg
      viewBox="0 0 360 148"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-36 w-full"
      aria-hidden
    >
      <defs>
        <linearGradient id="profile-snow-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.42" stopColor="#F4F8FB" />
          <stop offset="0.78" stopColor="#D7E4EC" />
          <stop offset="1" stopColor="#C3D2DB" />
        </linearGradient>
        <linearGradient id="profile-snow-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="0.34" stopColor="#FFFFFF" stopOpacity="0.5" />
          <stop offset="1" stopColor="#E7F0F5" stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id="profile-snow-hem" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.62" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <mask id="profile-snow-hem-mask">
          <rect x="0" y="0" width="360" height="148" fill="url(#profile-snow-hem)" />
        </mask>
        <filter id="profile-snow-soft" x="-6%" y="-10%" width="112%" height="120%">
          <feGaussianBlur stdDeviation="0.7" />
        </filter>
        <filter id="profile-snow-grain" x="-8%" y="-12%" width="116%" height="124%">
          <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="4" seed="11" result="noise" />
          <feColorMatrix
            in="noise"
            type="matrix"
            values="0 0 0 0 0.72
                    0 0 0 0 0.78
                    0 0 0 0 0.84
                    0 0 0 0.45 0"
            result="grain"
          />
          <feBlend in="SourceGraphic" in2="grain" mode="multiply" />
        </filter>
      </defs>
      <ellipse cx="52" cy="128" rx="58" ry="12" fill="rgba(36, 24, 18, 0.22)" />
      <ellipse cx="176" cy="132" rx="74" ry="12" fill="rgba(36, 24, 18, 0.18)" />
      <ellipse cx="300" cy="128" rx="62" ry="12" fill="rgba(36, 24, 18, 0.22)" />
      <g mask="url(#profile-snow-hem-mask)" filter="url(#profile-snow-grain)">
        <path
          fill="url(#profile-snow-fade)"
          d="M0 98C16 86 30 108 48 88C64 70 78 104 98 82C116 64 130 100 150 78C168 58 182 98 202 74C220 54 234 96 254 72C272 52 288 94 308 70C326 52 342 88 360 68V148H0Z"
        />
        <g filter="url(#profile-snow-soft)">
          <path
            fill="url(#profile-snow-body)"
            d="M0 108C14 78 28 118 46 86C62 58 76 112 96 80C114 52 128 108 148 76C166 48 180 106 200 72C218 44 232 104 252 70C270 42 286 100 306 68C324 46 340 96 360 74V148H0Z"
          />
        </g>
        <ellipse cx="24" cy="86" rx="28" ry="20" fill="#FFFFFF" />
        <ellipse cx="70" cy="74" rx="24" ry="22" fill="#F7FBFD" />
        <ellipse cx="118" cy="88" rx="26" ry="18" fill="#FFFFFF" />
        <ellipse cx="164" cy="68" rx="22" ry="24" fill="#F4F8FB" />
        <ellipse cx="214" cy="84" rx="25" ry="20" fill="#FFFFFF" />
        <ellipse cx="262" cy="66" rx="23" ry="23" fill="#F8FBFD" />
        <ellipse cx="318" cy="82" rx="28" ry="20" fill="#FFFFFF" />
        <ellipse cx="48" cy="112" rx="18" ry="10" fill="#FFFFFF" opacity="0.92" />
        <ellipse cx="142" cy="116" rx="20" ry="10" fill="#F7FBFD" opacity="0.9" />
        <ellipse cx="236" cy="110" rx="17" ry="9" fill="#FFFFFF" opacity="0.88" />
        <ellipse cx="312" cy="114" rx="18" ry="10" fill="#F3F7FA" opacity="0.9" />
      </g>
      <circle cx="30" cy="70" r="1.6" fill="#FFFFFF" />
      <circle cx="88" cy="62" r="1.3" fill="#FFFFFF" />
      <circle cx="136" cy="64" r="1.5" fill="#FFFFFF" />
      <circle cx="186" cy="54" r="1.4" fill="#FFFFFF" />
      <circle cx="248" cy="52" r="1.2" fill="#FFFFFF" />
      <circle cx="300" cy="56" r="1.5" fill="#FFFFFF" />
      <circle cx="76" cy="108" r="1.1" fill="#E7F1F6" />
      <circle cx="190" cy="104" r="1.2" fill="#E7F1F6" />
      <circle cx="286" cy="102" r="1.1" fill="#E7F1F6" />
    </svg>
  );
}
