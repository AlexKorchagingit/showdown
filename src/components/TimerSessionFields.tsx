import { useMemo } from 'react';
import { HandOfDayPicker } from './HandOfDay';
import { useBlinds } from '../context/BlindsContext';
import { useFinance } from '../context/FinanceContext';
import { useTournaments } from '../context/TournamentContext';
import { timerChipTotals, timerVisitLine, type TimerChipTotals } from '../lib/chipStacks';
import type { HandOfDay } from '../lib/pokerCards';
import { remainingPlayers } from '../lib/tournamentStats';

const FIELD_CLASS =
  'w-full bg-[#231A16] text-white border border-[#D99962]/30 rounded-xl px-3 py-2 text-[13px] outline-none focus:border-[#D99962]/60 transition-colors';
const READONLY_CLASS = `${FIELD_CLASS} opacity-80 cursor-default`;
const LABEL_CLASS =
  'block text-[10px] font-700 uppercase tracking-[0.16em] mb-1 text-[#D99962]';
const HINT_CLASS = 'mt-1 text-[10px] font-600 leading-snug text-white/40';

function chips(value: number): string {
  return value.toLocaleString('ru-RU');
}

/** Spells out the average stack the way the club counts it on paper. */
function formula(totals: TimerChipTotals): string {
  const parts = [`${chips(totals.startingStack)} × ${totals.entries} входов`];
  if (totals.earlyBoosts > 0) {
    parts.push(
      `${chips(Math.round(totals.startingStack * 0.5))} × ${totals.earlyBoosts} ранних +50%`,
    );
  }
  if (totals.rebuys > 0) parts.push(`${chips(totals.rebuyStack)} × ${totals.rebuys} ребаев`);
  if (totals.addons > 0) parts.push(`${chips(totals.addonStack)} × ${totals.addons} аддонов`);
  return `(${parts.join(' + ')}) ÷ ${totals.stackPlayers} в игре`;
}

export type TimerSessionBinding = {
  tournamentId: string | null;
  chipleaderId: string | null;
  chipleaderStack: number | null;
  handOfDay?: HandOfDay;
  setChipleader: (userId: string | null) => void;
  setChipleaderStack: (value: number | null) => void;
  setHandOfDay: (hand: HandOfDay) => void;
};

/** Chipleader picker plus the cashier-derived rebuy count and average stack. */
export function TimerSessionFields({ binding }: { binding?: TimerSessionBinding } = {}) {
  const { tournaments } = useTournaments();
  const { transactions, isLoading: financeLoading, loadError: financeError } = useFinance();
  const blinds = useBlinds();
  const chipleaderId = binding ? binding.chipleaderId : blinds.chipleaderId;
  const chipleaderStack = binding ? binding.chipleaderStack : blinds.chipleaderStack;
  const handOfDay = binding ? binding.handOfDay : blinds.handOfDay;
  const setChipleader = binding ? binding.setChipleader : blinds.setChipleader;
  const setChipleaderStack = binding ? binding.setChipleaderStack : blinds.setChipleaderStack;
  const setHandOfDay = binding ? binding.setHandOfDay : blinds.setHandOfDay;
  const tournamentId = binding ? binding.tournamentId : blinds.linkedTournamentId;

  const tournament = tournaments.find((row) => row.id === tournamentId);
  const remaining = remainingPlayers(tournament);
  const totals = useMemo(
    () => timerChipTotals(tournament, blinds.activeStructure, transactions),
    [tournament, blinds.activeStructure, transactions],
  );

  return (
    <div
      className="rounded-2xl p-3 space-y-3 mb-4"
      style={{ background: '#2A211D', border: '1px solid rgba(217,153,98,0.22)' }}
    >
      <p className="text-[11px] font-800 uppercase tracking-[0.16em]" style={{ color: '#F2D8A7' }}>
        {binding ? 'Сессия отдельного таймера' : 'Сессия текущего таймера'}
      </p>

      {tournament ? (
        <p className="text-[11px] font-600 text-white/50">
          Входов: {totals.entries} · в игре: {totals.active}
        </p>
      ) : (
        <p className="text-[11px] font-600 text-white/50">Турнир не определён</p>
      )}

      {financeError ? (
        <p className="text-[11px] font-600 leading-snug text-red-400">
          Касса не загрузилась, ребаи и средний стек могут быть неполными.
        </p>
      ) : null}

      <label className="block">
        <span className={LABEL_CLASS}>Входы</span>
        <input
          type="text"
          readOnly
          tabIndex={-1}
          value={financeLoading ? '…' : timerVisitLine(totals) || '0'}
          aria-label="Входы считаются как входы и ребаи по кассе турнира"
          className={READONLY_CLASS}
        />
        <p className={HINT_CLASS}>
          Входы — плашки входа плюс «Ребай». Аддоны, если они есть, пишем отдельно.
          Отменённые не берём.
          {totals.rebuysBeyondLimit > 0
            ? ` Лишних плашек «Ребай» сверх лимита турнира (${totals.rebuyLimit} на игрока): ` +
              `${totals.rebuysBeyondLimit} — в стеке не учитываем.`
            : ''}
        </p>
      </label>

      <label className="block">
        <span className={LABEL_CLASS}>Средний стек</span>
        <input
          type="text"
          readOnly
          tabIndex={-1}
          value={financeLoading ? '…' : chips(totals.avgStack)}
          aria-label="Средний стек считается автоматически"
          className={READONLY_CLASS}
        />
        <p className={HINT_CLASS}>
          {totals.stackPlayers > 0 ? `${formula(totals)} = ${chips(totals.avgStack)}.` : 'Появится, когда в кассе будут игроки без места.'}
          {totals.active > totals.stackPlayers
            ? ` ${totals.active - totals.stackPlayers} в лобби без входа в кассе в средний стек не входят.`
            : ''}
          {totals.startingStackDeclared || totals.entries === 0
            ? ''
            : ` Начальный стек не заявлен в особенностях турнира — берём ${chips(totals.startingStack)} из карточки.`}
          {totals.entriesFromSeats
            ? ' Плашек входа в кассе нет — считаем по отмеченным игрокам.'
            : ''}
          {totals.rebuyStackMultiplier
            ? ` Ребай по правилам турнира — ${totals.rebuyStackMultiplier} стартовых стека.`
            : ''}
        </p>
      </label>

      <label className="block">
        <span className={LABEL_CLASS}>Выбрать чиплидера</span>
        <select
          value={chipleaderId ?? ''}
          onChange={(e) => setChipleader(e.target.value || null)}
          disabled={!tournament}
          className={FIELD_CLASS}
        >
          <option value="">Не выбран</option>
          {remaining.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nickname}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className={LABEL_CLASS}>Стек чиплидера</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="Не задано"
          disabled={!chipleaderId}
          value={chipleaderStack ?? ''}
          onChange={(e) => {
            const raw = e.target.value.trim();
            if (raw === '') {
              setChipleaderStack(null);
              return;
            }
            const next = Number(raw);
            setChipleaderStack(Number.isFinite(next) ? Math.max(0, Math.round(next)) : null);
          }}
          className={`${FIELD_CLASS} disabled:opacity-40`}
        />
      </label>

      <HandOfDayPicker hand={handOfDay} onChange={setHandOfDay} />
    </div>
  );
}
