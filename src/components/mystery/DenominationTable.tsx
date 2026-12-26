import { DenominationMark } from './DenominationMark';

export type DenominationTotal = {
  denomination: number;
  total: number;
};

export function DenominationTable({ rows }: { rows: DenominationTotal[] }) {
  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: '#1A1411', border: '1px solid rgba(217,153,98,0.28)' }}
    >
      <div
        className="grid grid-cols-2 px-3 py-2 text-[10px] font-700 uppercase tracking-[0.14em]"
        style={{ color: '#A39B98', borderBottom: '1px solid rgba(217,153,98,0.18)' }}
      >
        <span>Номинал</span>
        <span className="text-right">Всего конвертов</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-[12px]" style={{ color: '#A39B98' }}>Набор ещё не сформирован</p>
      ) : rows.map((row) => (
        <div
          key={row.denomination}
          className="grid grid-cols-2 items-center px-3 py-2"
          style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}
        >
          <DenominationMark value={row.denomination} compact />
          <span className="text-right text-[13px] font-700 tabular-nums" style={{ color: '#F2D8A7' }}>
            {row.total} шт.
          </span>
        </div>
      ))}
    </div>
  );
}
