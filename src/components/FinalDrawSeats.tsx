import type { Participant } from '../types/tournament';
import {
  FINAL_DRAW_SEATS_PER_TABLE,
  finalDrawBox,
  finalDrawBoxLimit,
  finalDrawLabel,
  finalDrawNames,
  finalDrawTablesLabel,
  isStillInFinalDraw,
} from '../lib/finalDraw';

export function FinalDrawNickLine({
  enabled,
  box,
}: {
  enabled: boolean;
  box?: number;
}) {
  if (!enabled) return null;
  const label = finalDrawLabel(box);
  if (!label) return null;
  return (
    <p className="text-[11px] mt-0.5 truncate" style={{ color: '#F2D8A7' }}>
      {label}
    </p>
  );
}

export function FinalDrawBoard({
  players,
  canShuffle = false,
  shuffling = false,
  onShuffle,
}: {
  players: readonly Participant[];
  canShuffle?: boolean;
  shuffling?: boolean;
  onShuffle?: () => void;
}) {
  const names = finalDrawNames(players);
  const tables = finalDrawBoxLimit(players) / FINAL_DRAW_SEATS_PER_TABLE;
  const stillIn = players.filter((player) => isStillInFinalDraw(player)).length;
  const seatedStill = players.filter(
    (player) => isStillInFinalDraw(player) && finalDrawLabel(player.drawBox) !== '',
  ).length;
  const waiting = stillIn > 0 && seatedStill === 0;

  return (
    <section
      className="rounded-2xl p-4 space-y-3"
      style={{ background: '#2A211D', border: '1px solid rgba(255,255,255,0.05)' }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[12px] font-700 uppercase tracking-[0.2em]" style={{ color: '#F2D8A7' }}>
          Рассадка · {finalDrawTablesLabel(tables)}
        </h3>
        <div className="flex items-center gap-2">
          {canShuffle && onShuffle ? (
            <button
              type="button"
              onClick={onShuffle}
              disabled={shuffling || stillIn === 0}
              className="rounded-lg px-2.5 py-1 text-[11px] font-800 disabled:opacity-40"
              style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)', color: '#0A0908' }}
            >
              {shuffling ? 'Мешаем…' : waiting ? 'Рассадить' : 'Перемешать'}
            </button>
          ) : null}
          <span className="text-[11px] font-600" style={{ color: '#A39B98' }}>
            {stillIn} / {tables * FINAL_DRAW_SEATS_PER_TABLE}
          </span>
        </div>
      </div>
      <div className="space-y-3">
        {Array.from({ length: tables }, (_, tableIndex) => {
          const table = tableIndex + 1;
          return (
            <div key={table}>
              <p className="text-[11px] font-700 mb-1.5" style={{ color: '#D99962' }}>
                Стол {table}
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {Array.from({ length: FINAL_DRAW_SEATS_PER_TABLE }, (_, seatIndex) => {
                  const seat = seatIndex + 1;
                  const box = finalDrawBox(table, seat)!;
                  const nickname = names.get(box);
                  return (
                    <div
                      key={box}
                      className="min-w-0 rounded-lg px-1.5 py-1.5"
                      style={{
                        background: nickname ? 'rgba(217,153,98,0.16)' : '#231A16',
                        border: nickname
                          ? '1px solid rgba(217,153,98,0.45)'
                          : '1px solid rgba(255,255,255,0.06)',
                      }}
                    >
                      <p className="text-[10px] font-700 leading-none" style={{ color: '#D99962' }}>
                        {seat}
                      </p>
                      <p
                        className="text-[10px] font-600 truncate mt-1 leading-tight"
                        style={{ color: nickname ? '#ffffff' : '#6B6360' }}
                      >
                        {nickname ?? 'свободно'}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
