const SCALE: Record<number, { size: string; glow: string; tracking: string }> = {
  50: { size: 'text-[22px]', glow: '0 0 8px rgba(217,153,98,0.25)', tracking: '0.08em' },
  100: { size: 'text-[28px]', glow: '0 0 12px rgba(217,153,98,0.35)', tracking: '0.1em' },
  200: { size: 'text-[36px]', glow: '0 0 18px rgba(242,216,167,0.45)', tracking: '0.12em' },
  300: { size: 'text-[44px]', glow: '0 0 24px rgba(242,216,167,0.55)', tracking: '0.14em' },
  500: { size: 'text-[54px]', glow: '0 0 32px rgba(242,216,167,0.7)', tracking: '0.16em' },
};

export function DenominationMark({ value, compact = false }: { value: number; compact?: boolean }) {
  const scale = SCALE[value] ?? SCALE[100];
  return (
    <span
      className={`${compact ? 'text-[18px]' : scale.size} font-900 tabular-nums`}
      style={{
        color: value >= 300 ? '#F2D8A7' : '#D99962',
        textShadow: scale.glow,
        letterSpacing: scale.tracking,
      }}
    >
      +{value}
    </span>
  );
}
