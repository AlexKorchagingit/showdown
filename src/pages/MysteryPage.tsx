import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ScreenLoading } from '../components/ScreenLoading';
import { EnvelopeDraw } from '../components/mystery/EnvelopeDraw';
import { DenominationMark } from '../components/mystery/DenominationMark';
import { useTournaments } from '../context/TournamentContext';
import { eventFormatOf } from '../lib/eventFormat';
import {
  cancelMysteryResult,
  closeMysteryRegistration,
  drawMysteryEnvelope,
  drawMysteryEnvelopeFor,
  loadMysteryAdminState,
  loadMysteryPlayerState,
  markMysteryBust,
  rebuildMysterySet,
  redrawMysteryEnvelope,
  setMysteryDrawing,
  setMysteryRedraw,
  type MysteryAdminState,
  type MysteryPlayerState,
} from '../lib/mysteryApi';

const CARD = { background: '#1A1411', border: '1px solid rgba(255,255,255,0.06)' } as const;

function requestId(): string {
  return crypto.randomUUID();
}

export function MysteryPage({ admin }: { admin: boolean }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { tournaments } = useTournaments();
  const tournament = tournaments.find((item) => item.id === id);
  const [tab, setTab] = useState(admin ? 'envelopes' : 'draw');
  const [adminState, setAdminState] = useState<MysteryAdminState | null>(null);
  const [playerState, setPlayerState] = useState<MysteryPlayerState | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [askClose, setAskClose] = useState(false);

  const reload = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      if (admin) setAdminState(await loadMysteryAdminState(id));
      else setPlayerState(await loadMysteryPlayerState(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить конверты');
    } finally {
      setLoading(false);
    }
  }, [admin, id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const selected = useMemo(
    () => adminState?.participants.find((player) => player.id === selectedId) ?? null,
    [adminState, selectedId],
  );

  if (!tournament) return <ScreenLoading />;
  if (eventFormatOf(tournament) !== 'mystery') {
    return (
      <div className="p-5 text-white">
        <p>Этот турнир не Mystery.</p>
      </div>
    );
  }
  if (loading) return <ScreenLoading />;

  const tabs = admin
    ? [
        ['envelopes', 'Конверты'],
        ['players', 'Участники'],
        ['draw', 'Тянуть конверт'],
      ]
    : [
        ['draw', 'Тянуть конверт'],
        ['points', 'Мои очки'],
      ];

  return (
    <div className="absolute inset-0 overflow-y-auto bg-[#110b09] text-white" style={{ paddingBottom: '6rem' }}>
      <div className="px-4 pt-4 pb-3 flex items-center gap-3">
        <button type="button" onClick={() => navigate(admin ? `/admin/tournaments/${id}` : `/tournaments/${id}`)} aria-label="Назад">
          <ArrowLeft size={20} />
        </button>
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em]" style={{ color: '#A39B98' }}>Mystery</p>
          <h1 className="text-[18px] font-800">{tournament.title}</h1>
        </div>
      </div>

      <div className="px-4 flex gap-2">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className="flex-1 py-2 rounded-xl text-[12px] font-700"
            style={{
              background: tab === key ? 'linear-gradient(to right, #8C4C27, #D99962)' : '#1A1411',
              color: tab === key ? '#0A0908' : '#A39B98',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="px-4 pt-4 space-y-4">
        {error ? <p className="text-[13px]" style={{ color: '#f87171' }}>{error}</p> : null}

        {admin && tab === 'envelopes' && adminState ? (
          <div className="space-y-3">
            <div className="rounded-2xl p-4 space-y-2" style={CARD}>
              <p className="text-[16px] font-800">{adminState.state}</p>
              <p className="text-[12px]" style={{ color: '#A39B98' }}>
                Входов {adminState.first_entry_count} · ребаев {adminState.rebuy_count} · всего {adminState.entry_count}
              </p>
              <p className="text-[12px]" style={{ color: '#A39B98' }}>
                Конвертов {adminState.envelope_count} · фонд {adminState.point_budget} · среднее {adminState.average}
              </p>
              <p className="text-[12px]" style={{ color: '#A39B98' }}>
                Вытянуто {adminState.drawn_count} · осталось {adminState.remaining_count} · свободных попыток {adminState.free_attempts}
              </p>
              {adminState.cashier_mismatch ? (
                <p className="text-[12px]" style={{ color: '#F2D8A7' }}>Касса изменилась. Пересоберите набор до первого вытягивания.</p>
              ) : null}
              {adminState.frozen_mismatch ? (
                <p className="text-[12px]" style={{ color: '#F2D8A7' }}>После первого вытягивания набор заморожен. Расхождение кассы записано, конверты сами не пересчитываются.</p>
              ) : null}
            </div>

            <div className="rounded-2xl p-4 space-y-2" style={CARD}>
              {adminState.denominations.length === 0 ? (
                <p className="text-[13px]" style={{ color: '#A39B98' }}>Набор появится после закрытия регистрации.</p>
              ) : adminState.denominations.map((row) => (
                <div key={row.denomination} className="flex items-center justify-between" style={{ opacity: row.remaining === 0 ? 0.45 : 1 }}>
                  <DenominationMark value={row.denomination} compact />
                  <span className="text-[12px]" style={{ color: '#A39B98' }}>всего {row.total} · осталось {row.remaining}</span>
                </div>
              ))}
            </div>

            {!adminState.registration_closed ? (
              <button
                type="button"
                onClick={() => setAskClose(true)}
                className="w-full py-3 rounded-xl text-[14px] font-700 text-[#0A0908]"
                style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
              >
                Разрешить вытягивание конвертов
              </button>
            ) : (
              <label className="flex items-center justify-between rounded-2xl px-4 py-3" style={CARD}>
                <span className="text-[13px] font-700">Разрешить вытягивание конвертов</span>
                <input
                  type="checkbox"
                  checked={adminState.drawing_enabled}
                  onChange={(event) => {
                    void setMysteryDrawing(id, event.target.checked).then(setAdminState).catch((err) => {
                      setError(err instanceof Error ? err.message : 'Ошибка');
                    });
                  }}
                />
              </label>
            )}

            {adminState.set_formed && !adminState.first_draw_at ? (
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm('Заменить текущий набор конвертов по свежим данным кассы?')) return;
                  void rebuildMysterySet(id).then(setAdminState).catch((err) => setError(err instanceof Error ? err.message : 'Ошибка'));
                }}
                className="w-full py-3 rounded-xl text-[13px] font-700"
                style={{ border: '1px solid rgba(217,153,98,0.4)', color: '#F2D8A7' }}
              >
                Пересобрать набор
              </button>
            ) : null}

            <div className="rounded-2xl p-4 space-y-2" style={CARD}>
              <p className="text-[12px] font-700" style={{ color: '#A39B98' }}>Перетягивание по номиналу</p>
              {[50, 100, 200, 300, 500].map((denom) => (
                <label key={denom} className="flex items-center justify-between text-[13px]">
                  <span>+{denom}</span>
                  <input
                    type="checkbox"
                    disabled={Boolean(adminState.first_draw_at)}
                    checked={Boolean(adminState.redraw[String(denom)])}
                    onChange={(event) => {
                      void setMysteryRedraw(id, denom, event.target.checked).then(setAdminState).catch((err) => {
                        setError(err instanceof Error ? err.message : 'Ошибка');
                      });
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        ) : null}

        {admin && tab === 'players' && adminState ? (
          <div className="space-y-3">
            {adminState.participants.map((player) => (
              <div key={player.id} className="rounded-2xl p-4 space-y-2" style={CARD}>
                <div className="flex justify-between gap-3">
                  <p className="font-700">{player.nickname}</p>
                  <DenominationMark value={player.points} compact />
                </div>
                <p className="text-[12px]" style={{ color: '#A39B98' }}>
                  Входов {player.entry_count} · попыток использовано {player.used_attempts} · осталось {player.remaining_attempts}
                </p>
                <p className="text-[12px]" style={{ color: '#F2D8A7' }}>
                  {player.results.length ? player.results.map((value) => `+${value}`).join(' · ') : 'Пока нет результатов'}
                </p>
                {player.entries.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between text-[12px]">
                    <span>{entry.kind === 'rebuy' ? 'Ребай' : 'Вход'}{entry.busted ? ' · стек вылетел' : ''}</span>
                    {adminState.set_formed ? (
                      <button
                        type="button"
                        onClick={() => {
                          void markMysteryBust(id, entry.id, !entry.busted).then(setAdminState).catch((err) => {
                            setError(err instanceof Error ? err.message : 'Ошибка');
                          });
                        }}
                        style={{ color: '#D99962' }}
                      >
                        {entry.busted ? 'Вернуть стек' : 'Стек вылетел'}
                      </button>
                    ) : null}
                  </div>
                ))}
                {player.active_results.map((result) => (
                  <button
                    key={result.id}
                    type="button"
                    className="text-[12px]"
                    style={{ color: '#f87171' }}
                    onClick={() => {
                      if (!window.confirm('Отменить этот результат? Конверт и попытка вернутся.')) return;
                      const reason = window.prompt('Причина отмены');
                      if (!reason?.trim()) return;
                      void cancelMysteryResult(result.id, reason.trim(), requestId()).then(setAdminState).catch((err) => {
                        setError(err instanceof Error ? err.message : 'Ошибка');
                      });
                    }}
                  >
                    Отменить +{result.denomination}
                  </button>
                ))}
              </div>
            ))}
          </div>
        ) : null}

        {admin && tab === 'draw' && adminState ? (
          <div className="space-y-3">
            <select
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              className="w-full rounded-xl px-3 py-3 bg-[#1A1411] text-white"
            >
              <option value="">Выберите участника</option>
              {adminState.participants.map((player) => (
                <option key={player.id} value={player.id}>{player.nickname}</option>
              ))}
            </select>
            {selected ? (
              <>
                <p className="text-[12px]" style={{ color: '#A39B98' }}>
                  {selected.nickname}: входов {selected.entry_count}, попыток осталось {selected.remaining_attempts}
                </p>
                <EnvelopeDraw
                  disabled={!adminState.drawing_enabled || selected.remaining_attempts <= 0}
                  blockedReason={
                    !adminState.drawing_enabled
                      ? adminState.state
                      : selected.remaining_attempts <= 0
                        ? 'Нет свободной попытки'
                        : null
                  }
                  availableDraws={selected.remaining_attempts}
                  denominations={adminState.denominations.map((row) => row.denomination)}
                  onDraw={async () => {
                    const drawn = await drawMysteryEnvelopeFor(id, selected.id, requestId());
                    await reload();
                    return drawn;
                  }}
                  onRedraw={async (resultId) => {
                    const drawn = await redrawMysteryEnvelope(id, resultId, requestId(), true);
                    await reload();
                    return drawn;
                  }}
                />
              </>
            ) : null}
          </div>
        ) : null}

        {!admin && tab === 'draw' && playerState ? (
          <EnvelopeDraw
            disabled={Boolean(playerState.blocked_reason)}
            blockedReason={playerState.blocked_reason}
            availableDraws={playerState.available_draws}
            denominations={playerState.denominations}
            onDraw={async () => {
              const drawn = await drawMysteryEnvelope(id, requestId());
              await reload();
              return drawn;
            }}
            onRedraw={async (resultId) => {
              const drawn = await redrawMysteryEnvelope(id, resultId, requestId(), false);
              await reload();
              return drawn;
            }}
          />
        ) : null}

        {!admin && tab === 'points' && playerState ? (
          <div className="rounded-2xl p-4 space-y-3" style={CARD}>
            <p className="text-[13px]" style={{ color: '#A39B98' }}>Сумма активных конвертов</p>
            <DenominationMark value={playerState.points} />
            {playerState.results.length === 0 ? (
              <p className="text-[13px]" style={{ color: '#A39B98' }}>Активных результатов пока нет.</p>
            ) : playerState.results.map((result) => (
              <div key={result.id} className="flex items-center justify-between">
                <DenominationMark value={result.denomination} compact />
                <span className="text-[12px]" style={{ color: '#A39B98' }}>
                  {new Date(result.created_at).toLocaleString('ru-RU')}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {askClose ? (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 px-4">
          <div className="w-full max-w-md rounded-2xl p-5 space-y-4" style={{ background: '#1A1411' }}>
            <p className="text-[15px] font-700">Закончилась полная регистрация и возможность повторных входов?</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="flex-1 py-3 rounded-xl font-700"
                style={{ background: '#2A211D' }}
                onClick={() => {
                  setAskClose(false);
                  void closeMysteryRegistration(id, false).then(setAdminState).catch((err) => {
                    setError(err instanceof Error ? err.message : 'Ошибка');
                  });
                }}
              >
                Нет
              </button>
              <button
                type="button"
                className="flex-1 py-3 rounded-xl font-700 text-[#0A0908]"
                style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
                onClick={() => {
                  setAskClose(false);
                  void closeMysteryRegistration(id, true).then(setAdminState).catch((err) => {
                    setError(err instanceof Error ? err.message : 'Ошибка');
                  });
                }}
              >
                Да
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AdminMysteryPage() {
  return <MysteryPage admin />;
}

export function PlayerMysteryPage() {
  return <MysteryPage admin={false} />;
}
