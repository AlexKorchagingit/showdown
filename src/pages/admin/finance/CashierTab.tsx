import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Download, Ban, X } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFinance } from '../../../context/FinanceContext';
import { DebtPaymentModal } from '../../../components/admin/DebtPaymentModal';
import { FetchErrorCard } from '../../../components/FetchErrorCard';
import { ScreenLoading } from '../../../components/ScreenLoading';
import { useTournaments } from '../../../context/TournamentContext';
import {
  transactionVoidPrompt,
  voidTransactionConfirm,
} from '../../../lib/transactionVoid';
import { exportToCSV } from '../../../lib/exportToCSV';
import { isInPeriod, type FinancePeriod } from '../../../lib/financePeriod';
import {
  chargeCountsAsRevenue,
  nightsInFinancePeriod,
  nightInFinancePeriod,
  revenueNight,
  sameNight,
} from '../../../lib/tournamentRevenue';
import { attachMonthChartStyle, monthKeyFromDate } from '../../../lib/chartMonthStyle';
import { isComplimentaryCharge } from '../../../lib/entryFee';
import { guestSeatKey } from '../../../lib/guestPlayer';
import { playerNickname } from '../../../lib/playerName';
import { formatTxDate, formatTxTime, ledgerTimestamp } from '../../../lib/transactionDisplay';
import {
  TRANSACTION_STATUS_LABEL,
  TRANSACTION_TYPE_LABEL,
  type Transaction,
} from '../../../types/finance';

/** Same page size as the audit log «Показать ещё» control. */
export const CASHIER_OPS_PAGE_SIZE = 40;

const PERIODS: { id: FinancePeriod; label: string }[] = [
  { id: 'today', label: 'Сегодня' },
  { id: 'week', label: 'Неделя' },
  { id: 'month', label: 'Месяц' },
  { id: 'all', label: 'Все время' },
];

type SheetKind = 'revenue' | 'expected' | 'tickets' | 'voided';

const SHEET_TITLE: Record<SheetKind, string> = {
  revenue: 'Оплаченные транзакции',
  expected: 'Долги',
  tickets: 'Выданные билеты',
  voided: 'История отмен',
};

function cashierPlayerName(
  userId: string,
  tournamentId: string,
  tournaments: { id: string; participants: { id: string; nickname: string }[] }[],
): string {
  const named = playerNickname(userId);
  if (named !== userId) return named;
  const tournament = tournaments.find((row) => row.id === tournamentId);
  const seat = tournament?.participants.find(
    (player) => player.id === userId || guestSeatKey(player.id) === userId,
  );
  return seat?.nickname || named;
}

function formatRub(value: number): string {
  return `${value.toLocaleString('ru-RU')} ₽`;
}

function newestFirst(a: Transaction, b: Transaction): number {
  return new Date(ledgerTimestamp(b)).getTime() - new Date(ledgerTimestamp(a)).getTime();
}

export function CashierTab() {
  const {
    transactions,
    voidedTransactions,
    markPaid,
    compCharges,
    voidTransaction,
    isTransactionVoiding,
    isLoading,
    loadError,
    refreshFinance,
  } = useFinance();
  const { tournaments } = useTournaments();
  const [period, setPeriod] = useState<FinancePeriod>('month');
  const [visibleOps, setVisibleOps] = useState(CASHIER_OPS_PAGE_SIZE);

  useEffect(() => {
    void refreshFinance('all');
  }, [refreshFinance]);

  useEffect(() => {
    setVisibleOps(CASHIER_OPS_PAGE_SIZE);
  }, [period]);

  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [settlingBusy, setSettlingBusy] = useState(false);

  const tournamentTitle = (id: string) => tournaments.find((t) => t.id === id)?.title ?? id;
  const startByTournament = useMemo(
    () => new Map(tournaments.map((tournament) => [tournament.id, tournament.startDate])),
    [tournaments],
  );

  const filtered = useMemo(
    () =>
      transactions
        .filter((tx) => {
          const night = revenueNight(tx, startByTournament);
          return night ? nightInFinancePeriod(night, period) : false;
        })
        .slice()
        .sort(newestFirst),
    [transactions, period, startByTournament],
  );

  const paid = useMemo(
    () => filtered.filter((tx) => chargeCountsAsRevenue(tx)),
    [filtered],
  );

  const tickets = useMemo(
    () => filtered.filter((tx) => isComplimentaryCharge(tx)),
    [filtered],
  );

  const allUnpaid = useMemo(
    () => transactions.filter((tx) => tx.status === 'unpaid').slice().sort(newestFirst),
    [transactions],
  );

  const voided = useMemo(
    () => voidedTransactions.filter((tx) => isInPeriod(tx.voidedAt!, period))
      .slice().sort((a, b) => Date.parse(b.voidedAt!) - Date.parse(a.voidedAt!)),
    [voidedTransactions, period],
  );

  const revenue = paid.reduce((sum, tx) => sum + tx.amount, 0);
  const expected = allUnpaid.reduce((sum, tx) => sum + tx.amount, 0);

  const chartData = useMemo(() => {
    const nights = paid.flatMap((tx) => {
      const night = revenueNight(tx, startByTournament);
      return night ? [night] : [];
    });
    const rows = nightsInFinancePeriod(period, new Date(), nights).map((day) => ({
      label: day.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }),
      monthKey: monthKeyFromDate(day),
      amount: paid
        .filter((tx) => sameNight(revenueNight(tx, startByTournament), day))
        .reduce((sum, tx) => sum + tx.amount, 0),
    }));
    return attachMonthChartStyle(rows, (row) => row.amount);
  }, [paid, period, startByTournament]);

  const sheetItems =
    sheet === 'voided' ? voided : sheet === 'revenue' ? paid : sheet === 'tickets' ? tickets : allUnpaid;
  const emptyCopy =
    sheet === 'revenue'
      ? 'Нет оплаченных транзакций за период'
      : sheet === 'expected'
        ? 'Долгов нет'
        : sheet === 'tickets'
          ? 'Нет выданных билетов за период'
          : 'Нет отмен за период';

  const nameOf = (tx: Transaction) => cashierPlayerName(tx.userId, tx.tournamentId, tournaments);

  const handleVoid = (tx: Transaction) => {
    if (!window.confirm(voidTransactionConfirm(tx, nameOf(tx)))) return;
    const reason = window.prompt(transactionVoidPrompt(tx), '');
    if (reason !== null) void voidTransaction(tx.id, reason);
  };

  const settlingTx = settlingId
    ? transactions.find((tx) => tx.id === settlingId && tx.status === 'unpaid') ?? null
    : null;

  const settleSelected = async (ids: string[], mode: 'pay' | 'comp') => {
    if (settlingBusy || ids.length === 0) return;
    setSettlingBusy(true);
    const done = mode === 'pay' ? await markPaid(ids) : await compCharges(ids);
    setSettlingBusy(false);
    if (done) setSettlingId(null);
  };

  const handleSettle = (tx: Transaction) => {
    setSettlingId(tx.id);
  };

  if (isLoading) return <ScreenLoading label="Загрузка кассы…" />;
  if (loadError) return <FetchErrorCard message={loadError} onRetry={() => void refreshFinance()} />;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-1 rounded-xl p-1" style={{ background: '#1E1612' }}>
        {PERIODS.map(({ id, label }) => {
          const active = period === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setPeriod(id)}
              className="py-2.5 rounded-lg text-[11px] font-700 leading-tight transition-colors"
              style={{
                background: active ? 'linear-gradient(to right, #8C4C27, #D99962)' : 'transparent',
                color: active ? '#0A0908' : '#6B6360',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3">
        <button type="button" onClick={() => setSheet('revenue')} className="text-left">
          <MetricCard label="Выручка" value={formatRub(revenue)} accent="#F2D8A7" />
        </button>
        <button type="button" onClick={() => setSheet('expected')} className="text-left">
          <MetricCard label="Ожидается" value={formatRub(expected)} accent="#f87171" />
        </button>
        <button type="button" onClick={() => setSheet('tickets')} className="text-left">
          <MetricCard label="Билеты" value={String(tickets.length)} accent="#D99962" />
        </button>
        <button type="button" onClick={() => setSheet('voided')} className="text-left">
          <MetricCard label="История отмен" value={String(voided.length)} accent="#A39B98" />
        </button>
      </div>

      <div
        className="rounded-2xl px-2 py-4"
        style={{ background: '#2A211D', border: '1px solid rgba(217,153,98,0.22)' }}
      >
        <p className="px-3 text-[11px] font-700 uppercase tracking-[0.16em] mb-2" style={{ color: '#8c8c88' }}>
          Выручка по турнирам
        </p>
        <p className="px-3 text-[11px] leading-snug mb-2" style={{ color: '#6B6360' }}>
          Цвет столбцов — по календарному месяцу, пунктир — среднее за этот месяц
        </p>
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis
                dataKey="label"
                tick={{ fill: '#8c8c88', fontSize: 10 }}
                axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                tickLine={false}
                interval={chartData.length > 12 ? Math.ceil(chartData.length / 8) - 1 : 0}
              />
              <YAxis
                tick={{ fill: '#8c8c88', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={36}
                tickFormatter={(v: number) => (v === 0 ? '0' : `${Math.round(v / 1000)}k`)}
              />
              <Tooltip
                contentStyle={{
                  background: '#231A16',
                  border: '1px solid rgba(217,153,98,0.35)',
                  borderRadius: 12,
                  color: '#F2D8A7',
                  fontSize: 12,
                }}
                formatter={(value, name) => [
                  formatRub(Number(value ?? 0)),
                  name === 'monthAverage' ? 'Среднее за месяц' : 'Оплачено',
                ]}
              />
              <Legend
                verticalAlign="top"
                align="right"
                iconType="plainline"
                wrapperStyle={{ fontSize: 11, color: '#A39B98', paddingBottom: 4 }}
                formatter={(value) => (value === 'monthAverage' ? 'Среднее за месяц' : 'Оплачено')}
              />
              <Bar dataKey="amount" name="amount" maxBarSize={28} radius={[4, 4, 0, 0]}>
                {chartData.map((row) => (
                  <Cell
                    key={`${row.monthKey}-${row.label}`}
                    fill={row.amount > 0 ? row.fill : 'rgba(217,153,98,0.18)'}
                  />
                ))}
              </Bar>
              <Line
                type="stepAfter"
                dataKey="monthAverage"
                name="monthAverage"
                stroke="#F2D8A7"
                strokeWidth={3}
                strokeDasharray="7 4"
                dot={{ r: 3, fill: '#F2D8A7', strokeWidth: 0 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <p className="text-[11px] font-700 uppercase tracking-[0.16em]" style={{ color: '#8c8c88' }}>
          Операции за период
        </p>
        <button
          type="button"
          onClick={() =>
            exportToCSV(filtered, {
              tournamentTitle,
              playerName: (userId) => {
                const tx = filtered.find((row) => row.userId === userId);
                return tx ? nameOf(tx) : playerNickname(userId);
              },
            })
          }
          className="my-4 w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-[14px] font-700 text-[#0A0908] active:scale-[0.98] transition-transform"
          style={{
            background: 'linear-gradient(to right, #8C4C27, #D99962)',
            boxShadow: '0 0 16px rgba(217,153,98,0.28)',
          }}
        >
          <Download size={17} strokeWidth={2.4} />
          Экспорт в Excel (CSV)
        </button>
        {filtered.length === 0 ? (
          <p className="text-center text-[13px] py-6" style={{ color: '#6B6360' }}>
            Нет операций за выбранный период
          </p>
        ) : (
          <div className="space-y-2">
            {filtered.slice(0, visibleOps).map((tx) => (
              <TransactionCard
                key={tx.id}
                tx={tx}
                playerName={nameOf(tx)}
                tournamentTitle={tournamentTitle(tx.tournamentId)}
              />
            ))}
            {visibleOps < filtered.length ? (
              <button
                type="button"
                onClick={() =>
                  setVisibleOps((count) =>
                    Math.min(count + CASHIER_OPS_PAGE_SIZE, filtered.length),
                  )
                }
                className="w-full mt-2 mb-2 py-3 rounded-xl text-[13px] font-800 active:scale-[0.98]"
                style={{ color: '#F2D8A7', border: '1px solid rgba(217,153,98,0.45)' }}
              >
                Показать ещё{' '}
                {Math.min(CASHIER_OPS_PAGE_SIZE, filtered.length - visibleOps)}
              </button>
            ) : null}
          </div>
        )}
      </div>

      {sheet &&
        createPortal(
          <div className="fixed inset-0 z-[80] flex items-end justify-center">
            <button
              type="button"
              className="absolute inset-0 bg-black/60"
              aria-label="Закрыть"
              onClick={() => setSheet(null)}
            />
            <div
              className="relative w-full max-w-[480px] max-h-[75vh] rounded-t-3xl px-4 pt-4 pb-8 overflow-y-auto"
              style={{ background: '#1A1411', border: '1px solid rgba(217,153,98,0.28)' }}
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[15px] font-800 uppercase tracking-wide text-white">
                  {SHEET_TITLE[sheet]}
                </h2>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="w-9 h-9 rounded-full flex items-center justify-center"
                  style={{ background: 'rgba(255,255,255,0.06)' }}
                  aria-label="Закрыть"
                >
                  <X size={16} style={{ color: '#A39B98' }} />
                </button>
              </div>
              {sheet === 'voided' && sheetItems.length > 0 ? (
                <button type="button" onClick={() => exportToCSV(sheetItems, { tournamentTitle, playerName: (userId) => {
                  const tx = sheetItems.find((row) => row.userId === userId);
                  return tx ? nameOf(tx) : playerNickname(userId);
                } },
                  'showdown-cancellations.csv')} className="mb-4 text-[12px] text-[#D99962] underline">
                  Экспорт истории отмен
                </button>
              ) : null}
              {sheetItems.length === 0 ? (
                <p className="text-center text-[13px] py-8" style={{ color: '#6B6360' }}>
                  {emptyCopy}
                </p>
              ) : (
                <div className="space-y-2">
                  {sheetItems.map((tx) => (
                    <TransactionCard
                      key={tx.id}
                      tx={tx}
                      playerName={nameOf(tx)}
                      tournamentTitle={tournamentTitle(tx.tournamentId)}
                      onSettle={sheet === 'expected' ? () => handleSettle(tx) : undefined}
                      onVoid={
                        sheet !== 'voided'
                          ? () => void handleVoid(tx)
                          : undefined
                      }
                      voiding={isTransactionVoiding(tx.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}

      <DebtPaymentModal
        open={Boolean(settlingId)}
        nickname={settlingTx ? nameOf(settlingTx) : ''}
        transactions={settlingTx ? [settlingTx] : []}
        busy={settlingBusy}
        onClose={() => {
          if (!settlingBusy) setSettlingId(null);
        }}
        onPay={(ids) => void settleSelected(ids, 'pay')}
        onComp={(ids) => void settleSelected(ids, 'comp')}
        detailOf={(tx) => tournamentTitle(tx.tournamentId)}
      />
    </div>
  );
}

function MetricCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div
      className="rounded-2xl px-5 py-4 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
      style={{ background: '#2A211D', border: '1px solid rgba(255,255,255,0.06)' }}
    >
      <div className="min-w-0">
        <p className="text-[11px] font-700 uppercase tracking-[0.16em]" style={{ color: '#8c8c88' }}>
          {label}
        </p>
        <p className="text-[28px] font-900 tracking-wide mt-1 leading-none" style={{ color: accent }}>
          {value}
        </p>
      </div>
      <ChevronRight size={22} strokeWidth={2.2} className="shrink-0 opacity-50" style={{ color: '#F2D8A7' }} />
    </div>
  );
}

function TransactionCard({
  tx,
  playerName,
  tournamentTitle,
  onSettle,
  onVoid,
  voiding = false,
}: {
  tx: Transaction;
  playerName: string;
  tournamentTitle: string;
  onSettle?: () => void;
  onVoid?: () => void;
  voiding?: boolean;
}) {
  const amountColor = tx.voidedAt ? '#A39B98' : tx.status === 'unpaid' ? '#f87171' : '#F2D8A7';
  const stamp = ledgerTimestamp(tx);

  return (
    <div className="rounded-xl px-3 py-3 space-y-1.5" style={{ background: '#2A211D' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-700 text-white truncate">{playerName}</p>
          <p className="text-[12px] mt-0.5 truncate" style={{ color: '#D99962' }}>
            {tournamentTitle}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[13px] font-800" style={{ color: amountColor }}>
            {TRANSACTION_TYPE_LABEL[tx.type]} · {formatRub(tx.amount)}
          </p>
          <p className="text-[10px] font-600 mt-0.5 uppercase tracking-wide" style={{ color: '#8c8c88' }}>
            {tx.voidedAt ? 'Отменено · ранее: ' : ''}{TRANSACTION_STATUS_LABEL[tx.status]}
          </p>
        </div>
      </div>
      <p className="text-[11px]" style={{ color: '#A39B98' }}>
        {formatTxDate(stamp)} · {formatTxTime(stamp)}
      </p>
      {tx.comment.trim() ? (
        <p className="text-[11px] leading-snug" style={{ color: '#c8a38e' }}>
          {tx.comment}
        </p>
      ) : null}
      {tx.voidedAt ? (
        <div className="text-[11px] leading-snug break-words" style={{ color: '#A39B98' }}>
          <p>Отмена: {formatTxDate(tx.voidedAt)} · {formatTxTime(tx.voidedAt)}</p>
          {tx.voidReason ? <p>Причина: {tx.voidReason}</p> : null}
          <p>Не учитывается в текущих итогах кассы. Отмена записи не означает возврат денег.</p>
        </div>
      ) : null}
      {onSettle ? (
        <button
          type="button"
          onClick={onSettle}
          className="w-full mt-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[13px] font-800 text-white bg-green-600 active:scale-[0.98] transition-transform"
        >
          <Check size={16} strokeWidth={2.6} />
          Погасить долг
        </button>
      ) : null}
      {onVoid ? (
        <button
          type="button"
          disabled={voiding}
          onClick={onVoid}
          className="w-full mt-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[13px] font-800 text-white active:scale-[0.98] disabled:opacity-50 transition-transform"
          style={{
            background: 'rgba(127,29,29,0.85)',
            border: '1px solid rgba(239,68,68,0.45)',
          }}
        >
          <Ban size={15} strokeWidth={2.4} />
          {voiding ? 'Отмена…' : isComplimentaryCharge(tx) ? 'Отменить билет' : 'Отменить счёт'}
        </button>
      ) : null}
    </div>
  );
}
