import { useMemo } from 'react';
import type { RubyWheelWord } from '../../lib/rubyWheel';

const SIZE = 320;
const CX = SIZE / 2;
const CY = SIZE / 2;
const RADIUS = 148;

const SECTOR_COLORS = [
  '#8C4C27',
  '#C4844A',
  '#5C2E1A',
  '#D99962',
  '#6B3A22',
  '#A35A32',
  '#3F2418',
  '#B56B3C',
  '#7A4328',
  '#E0B07A',
];

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: CX + radius * Math.cos(rad), y: CY + radius * Math.sin(rad) };
}

function sectorPath(start: number, end: number): string {
  const from = polar(start, RADIUS);
  const to = polar(end, RADIUS);
  const large = end - start > 180 ? 1 : 0;
  return `M ${CX} ${CY} L ${from.x} ${from.y} A ${RADIUS} ${RADIUS} 0 ${large} 1 ${to.x} ${to.y} Z`;
}

function labelFor(text: string, count: number): string {
  const max = count <= 6 ? 16 : count <= 12 ? 12 : count <= 20 ? 9 : 7;
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1))}…`;
}

export function RubyFortuneWheel({
  words,
  rotation,
  spinning,
}: {
  words: RubyWheelWord[];
  rotation: number;
  spinning: boolean;
}) {
  const count = words.length;
  const slice = count > 0 ? 360 / count : 360;
  const fontSize = count <= 1 ? 18 : count <= 6 ? 13 : count <= 8 ? 11 : count <= 16 ? 9 : count <= 28 ? 7.5 : 6.5;
  const labelRadius = count <= 6 ? RADIUS * 0.58 : count <= 12 ? RADIUS * 0.68 : RADIUS * 0.76;
  const sectors = useMemo(() => {
    if (count === 0) {
      return [{ id: 'empty', path: '', color: '#2A211D', label: '', mid: 0, fill: '#6B6360' }];
    }
    return words.map((word, index) => {
      const start = index * slice;
      const end = (index + 1) * slice;
      const mid = start + slice / 2;
      const color = SECTOR_COLORS[index % SECTOR_COLORS.length]!;
      const fill = color === '#E0B07A' || color === '#D99962' ? '#1A100C' : '#F8E8D0';
      return {
        id: word.id,
        path: count === 1 ? '' : sectorPath(start, end),
        color,
        label: labelFor(word.text, count),
        mid,
        fill,
      };
    });
  }, [count, slice, words]);

  return (
    <div className="relative mx-auto" style={{ width: 'min(100%, 340px)' }}>
      <div
        className="absolute left-1/2 z-20 -translate-x-1/2"
        style={{ top: -2 }}
        aria-hidden
      >
        <div
          style={{
            width: 0,
            height: 0,
            borderLeft: '11px solid transparent',
            borderRight: '11px solid transparent',
            borderTop: '22px solid #F2D8A7',
            filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.55))',
          }}
        />
      </div>

      <div
        className="relative mx-auto rounded-full"
        style={{
          width: '100%',
          aspectRatio: '1 / 1',
          padding: 10,
          background: 'radial-gradient(circle at 50% 40%, #3A2A22 0%, #1A120E 70%)',
          boxShadow: '0 16px 40px rgba(0,0,0,0.45), inset 0 0 0 1px rgba(217,153,98,0.35)',
        }}
      >
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="h-full w-full"
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: spinning ? 'transform 4.4s cubic-bezier(0.12, 0.72, 0.08, 1)' : 'none',
          }}
        >
          <circle cx={CX} cy={CY} r={RADIUS + 6} fill="#1A120E" stroke="#D99962" strokeWidth="3" />
          {count <= 1 ? (
            <circle cx={CX} cy={CY} r={RADIUS} fill={sectors[0]?.color ?? '#2A211D'} />
          ) : (
            sectors.map((sector) => (
              <path key={sector.id} d={sector.path} fill={sector.color} stroke="#1A120E" strokeWidth="1.4" />
            ))
          )}
          {count > 0 &&
            sectors.map((sector) => {
              const pos = polar(sector.mid, labelRadius);
              const flip = sector.mid > 90 && sector.mid < 270;
              const textAngle = sector.mid + (flip ? 180 : 0);
              if (count === 1) {
                return (
                  <text
                    key={`${sector.id}-label`}
                    x={CX}
                    y={CY - 72}
                    textAnchor="middle"
                    fill={sector.fill}
                    fontSize={fontSize}
                    fontWeight={800}
                    fontFamily="Montserrat, system-ui, sans-serif"
                  >
                    {sector.label}
                  </text>
                );
              }
              if (count > 8) {
                const outer = CY - RADIUS + 16;
                return (
                  <g key={`${sector.id}-label`} transform={`rotate(${sector.mid} ${CX} ${CY})`}>
                    <text
                      x={CX}
                      y={outer}
                      textAnchor="end"
                      dominantBaseline="middle"
                      fill={sector.fill}
                      fontSize={fontSize}
                      fontWeight={800}
                      fontFamily="Montserrat, system-ui, sans-serif"
                      transform={`rotate(-90 ${CX} ${outer})`}
                    >
                      {sector.label}
                    </text>
                  </g>
                );
              }
              return (
                <text
                  key={`${sector.id}-label`}
                  x={pos.x}
                  y={pos.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={sector.fill}
                  fontSize={fontSize}
                  fontWeight={800}
                  fontFamily="Montserrat, system-ui, sans-serif"
                  transform={`rotate(${textAngle} ${pos.x} ${pos.y})`}
                >
                  {sector.label}
                </text>
              );
            })}
          <circle cx={CX} cy={CY} r={34} fill="#140E0B" stroke="#D99962" strokeWidth="2.5" />
          <circle cx={CX} cy={CY} r={26} fill="#231A16" />
          <polygon
            points={`${CX},${CY - 12} ${CX + 10},${CY - 2} ${CX + 6},${CY + 12} ${CX - 6},${CY + 12} ${CX - 10},${CY - 2}`}
            fill="#D99962"
          />
        </svg>
      </div>
    </div>
  );
}
