const GARLAND_LIGHTS = ['#F2D8A7', '#D99962', '#8C4C27', '#F2D8A7', '#D99962'] as const;

/** Copper garland hung across the top of a club screen. */
export function Garland() {
  const bulbs = Array.from({ length: 11 }, (_, index) => {
    const x = 18 + index * 36;
    const sag = Math.sin((index / 10) * Math.PI) * 10;
    return { x, y: 10 + sag, color: GARLAND_LIGHTS[index % GARLAND_LIGHTS.length] };
  });

  return (
    <svg
      viewBox="0 0 400 36"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-0 z-20 h-9 w-full"
      aria-hidden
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
          <ellipse cx={bulb.x} cy={bulb.y + 4} rx="3.4" ry="4.6" fill={bulb.color} />
          <ellipse cx={bulb.x - 0.8} cy={bulb.y + 2.6} rx="1.1" ry="1.4" fill="#F7E7C8" opacity="0.7" />
        </g>
      ))}
    </svg>
  );
}

/** Packed snow drifts along the bottom of the profile. */
export function Snowdrift() {
  return (
    <svg
      viewBox="0 0 360 110"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-28 w-full"
      aria-hidden
    >
      <defs>
        <linearGradient id="profile-snow-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.38" stopColor="#F3F7FA" />
          <stop offset="0.72" stopColor="#D5E2EA" />
          <stop offset="1" stopColor="#B7C6D0" />
        </linearGradient>
        <filter id="profile-snow-grain" x="-8%" y="-12%" width="116%" height="124%">
          <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="4" seed="11" result="noise" />
          <feColorMatrix
            in="noise"
            type="matrix"
            values="0 0 0 0 0.72
                    0 0 0 0 0.78
                    0 0 0 0 0.84
                    0 0 0 0.55 0"
            result="grain"
          />
          <feBlend in="SourceGraphic" in2="grain" mode="multiply" />
        </filter>
      </defs>
      <ellipse cx="46" cy="96" rx="52" ry="10" fill="rgba(36, 24, 18, 0.28)" />
      <ellipse cx="168" cy="98" rx="70" ry="11" fill="rgba(36, 24, 18, 0.24)" />
      <ellipse cx="292" cy="96" rx="58" ry="10" fill="rgba(36, 24, 18, 0.28)" />
      <g filter="url(#profile-snow-grain)">
        <path
          fill="url(#profile-snow-body)"
          d="M0 78C10 70 18 74 28 66C40 56 52 70 66 62C78 56 86 68 98 64C108 60 112 72 124 70C136 68 142 58 156 64C168 70 176 60 190 66C204 72 214 60 228 66C240 72 248 62 262 68C276 74 286 62 300 68C314 74 324 64 338 70C348 74 354 70 360 74V110H0Z"
        />
        <path
          fill="#F8FBFD"
          d="M0 90C14 84 26 92 40 86C56 80 68 92 84 86C100 80 112 92 128 86C146 80 158 92 176 86C194 80 208 92 226 86C244 80 258 92 276 86C294 80 308 92 326 86C340 82 350 90 360 86V110H0Z"
        />
        <ellipse cx="34" cy="74" rx="22" ry="9" fill="#FFFFFF" />
        <ellipse cx="92" cy="70" rx="18" ry="8" fill="#F4F8FB" />
        <ellipse cx="148" cy="72" rx="24" ry="9" fill="#FFFFFF" />
        <ellipse cx="214" cy="70" rx="20" ry="8" fill="#F7FBFD" />
        <ellipse cx="276" cy="73" rx="23" ry="9" fill="#FFFFFF" />
        <ellipse cx="334" cy="76" rx="18" ry="8" fill="#F3F7FA" />
        <ellipse cx="62" cy="82" rx="10" ry="4" fill="#FFFFFF" opacity="0.9" />
        <ellipse cx="188" cy="80" rx="12" ry="4.5" fill="#FFFFFF" opacity="0.85" />
        <ellipse cx="308" cy="82" rx="11" ry="4" fill="#FFFFFF" opacity="0.9" />
      </g>
      <circle cx="48" cy="72" r="1.4" fill="#FFFFFF" />
      <circle cx="121" cy="68" r="1.1" fill="#FFFFFF" />
      <circle cx="173" cy="70" r="1.5" fill="#FFFFFF" />
      <circle cx="241" cy="69" r="1.2" fill="#FFFFFF" />
      <circle cx="299" cy="71" r="1.3" fill="#FFFFFF" />
      <circle cx="86" cy="88" r="1" fill="#E7F1F6" />
      <circle cx="206" cy="90" r="1.1" fill="#E7F1F6" />
      <circle cx="328" cy="88" r="1" fill="#E7F1F6" />
    </svg>
  );
}
