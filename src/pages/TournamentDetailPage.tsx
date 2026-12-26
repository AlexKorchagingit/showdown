import { ArrowLeft, Calendar, Clock, CheckCircle2, Download, XCircle, Star, MapPin, Crosshair, Pencil } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Tournament } from '../types/tournament';
import { ProgressBar } from '../components/ProgressBar';
import { PlayerNameLink } from '../components/PlayerNameLink';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { useTournaments } from '../context/TournamentContext';
import { useFinance } from '../context/FinanceContext';
import { useUser } from '../context/UserContext';
import {
  isFinished as hasFinished,
  sortByRating,
  hasMissingPlaces,
} from '../lib/tournamentStatus';
import { finalTableSize, knockoutBountyPoints, ratingPointsForPlace } from '../data/prizeStructure';
import { CLUB_ADDRESS_CITY, CLUB_ADDRESS_STREET } from '../lib/clubAddress';
import {
  displayedTeamPlace,
  findTeamPartner,
  isTeamBattleEvent,
  teamRatingPointsForPlayer,
} from '../lib/teamBattle';
import {
  clubUserIdSet,
  lobbySeatedPlayers,
  seasonPointsByUserId,
  withClubSeasonRating,
} from '../lib/clubRating';
import { cashierFieldSize, finishedLobbyPlayers } from '../lib/tournamentArrival';
import { parseCommentClocks } from '../lib/playedClock';
import { formatForecastMarkTime } from '../lib/finishForecastLog';
import { isSquadScoreEvent, squadNoOf } from '../lib/squadScores';
import { SquadScoreBoard } from '../components/SquadScoreBoard';
import { splitLobbyQueue } from '../lib/lobbyQueue';
import { publicStackFeatureLines } from '../lib/chipStacks';
import { TOURNAMENT_ART_FADE } from '../lib/tournamentArt';
import { TournamentArtImage } from '../components/TournamentArtImage';
import { formatTxDateTime } from '../lib/transactionDisplay';
import { isFinalDrawEvent, withShuffledFinalDraw } from '../lib/finalDraw';
import { isMysteryFormat } from '../lib/eventFormat';
import { loadMysteryTotals } from '../lib/mysteryApi';
import { reshuffleFinalDraw } from '../lib/finalDrawApi';
import { FinalDrawBoard, FinalDrawNickLine } from '../components/FinalDrawSeats';
import { useBlinds } from '../context/BlindsContext';
import { BlindStructureModal } from '../components/BlindStructureModal';
import { loadPublicBlindLadder } from '../lib/publicBlindLadder';
import { lobbyOverlayFigures } from '../lib/overlayPlan';
import { winnerExportRows } from '../lib/winnerExport';
import { WinnerExportModal } from '../components/WinnerExportModal';
import type { BlindStructure } from '../data/blindStructures';

interface Props {
  tournament: Tournament;
  onBack: () => void;
}

// Hero block (inside scroll) — rounded, with date/time and back button
function FeatureLine({ text }: { text: string }) {
  const withThousands = text.replace(/\d{4,}/g, (raw) => Number(raw).toLocaleString('ru-RU'));
  const parts = withThousands.split(/(БЕСПЛАТНЫЙ)/g);
  return (
    <>
      {parts.map((part, index) =>
        part === 'БЕСПЛАТНЫЙ' ? (
          <span key={index} className="text-[#D99962] font-semibold">
            {part}
          </span>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function LobbyHero({
  title,
  formattedDate,
  startTime,
  imageUrl,
  tournamentId,
  onBack,
  onOpenAdmin,
}: {
  title: string;
  formattedDate: string;
  startTime: string;
  imageUrl: string;
  tournamentId: string;
  onBack: () => void;
  onOpenAdmin?: () => void;
}) {
  return (
    <div
      className="relative overflow-hidden rounded-2xl mx-4 mt-4 bg-transparent border-0 shadow-none ring-0"
      style={{ height: 200, background: '#1d0b07' }}
    >
      {/* Fully transparent art wrapper — no bg / border / ring / shadow */}
      <div className="absolute inset-0 z-0 overflow-hidden bg-transparent border-0 shadow-none ring-0 outline-none">
        <TournamentArtImage src={imageUrl} tournamentId={tournamentId} />
        <div
          className="absolute inset-0 pointer-events-none border-0 shadow-none ring-0"
          style={TOURNAMENT_ART_FADE}
        />
      </div>

      {/* Title + date/time — bottom-left */}
      <div className="absolute bottom-4 left-5 z-20" style={{ width: '72%' }}>
        <p className="text-[10px] font-bold tracking-widest uppercase mb-0.5" style={{ color: '#D99962' }}>
          Лобби турнира
        </p>
        <h1
          className="text-xl font-black text-white uppercase leading-tight mb-1.5"
          style={{ letterSpacing: '0.04em' }}
        >
          {title}
        </h1>
        <div className="flex flex-col gap-1 text-[11px]" style={{ color: 'rgba(255,255,255,0.8)' }}>
          <div className="flex items-center gap-2">
            <Calendar size={11} style={{ color: '#c8a38e' }} />
            <span className="capitalize">{formattedDate}</span>
          </div>
          <div className="flex items-center gap-2">
            <Clock size={11} style={{ color: '#c8a38e' }} />
            {startTime}
          </div>
        </div>
        <div className="flex items-start gap-2 text-[10px] mt-1" style={{ color: '#8c8c88' }}>
          <MapPin size={10} className="shrink-0 mt-0.5" style={{ color: '#c8a38e' }} />
          <span className="whitespace-normal break-words text-wrap">
            {CLUB_ADDRESS_CITY}
            <br />
            {CLUB_ADDRESS_STREET}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onBack}
        className="absolute top-4 left-4 z-50 w-12 h-12 rounded-full flex items-center justify-center"
        style={{
          background: 'rgba(28,20,16,0.78)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          border: '1px solid rgba(217,153,98,0.28)',
        }}
        aria-label="Назад"
      >
        <ArrowLeft size={22} strokeWidth={2.2} style={{ color: '#D99962' }} />
      </button>
      {onOpenAdmin ? (
        <button
          type="button"
          onClick={onOpenAdmin}
          className="absolute top-4 right-4 z-50 h-12 px-3 rounded-full flex items-center justify-center gap-1.5"
          style={{
            background: 'rgba(28,20,16,0.78)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            border: '1px solid rgba(217,153,98,0.28)',
          }}
          aria-label="Открыть лобби в Tournaments"
        >
          <Pencil size={16} strokeWidth={2.2} style={{ color: '#D99962' }} />
          <span className="text-[11px] font-800 uppercase tracking-[0.12em]" style={{ color: '#F2D8A7' }}>
            Tournaments
          </span>
        </button>
      ) : null}
    </div>
  );
}

function WinnerExportButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-800 uppercase tracking-wide active:scale-[0.98]"
      style={{ color: '#0A0908', background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
    >
      <Download size={13} strokeWidth={2.6} />
      Выгрузка
    </button>
  );
}

function formatDealerHours(hours: number, minutes = 0): string {
  if (minutes > 0) return `${hours} ч ${minutes} мин`;
  const whole = Math.floor(hours);
  const mins = Math.round((hours - whole) * 60);
  if (mins === 0) return `${hours} ч`;
  return `${whole} ч ${mins} мин`;
}

export function TournamentDetailPage({ tournament, onBack }: Props) {
  const navigate = useNavigate();
  const { isRegistered, toggleRegistration, tournaments, refreshParticipants, updateTournament } = useTournaments();
  const { getDealerHours } = useFinance();
  const { isAdmin, clubUsers } = useUser();
  const { structures } = useBlinds();
  const [structureOpen, setStructureOpen] = useState(false);
  const [overlayHelpOpen, setOverlayHelpOpen] = useState(false);
  const [winnersOpen, setWinnersOpen] = useState(false);
  const [drawShuffling, setDrawShuffling] = useState(false);
  const [loadedStructure, setLoadedStructure] = useState<BlindStructure | null>(null);
  const [structurePending, setStructurePending] = useState(false);
  const [rosterPending, setRosterPending] = useState(true);
  const [mysteryTotals, setMysteryTotals] = useState<Record<string, number>>({});

  useEffect(() => {
    let stopped = false;
    setRosterPending(true);
    const run = async () => {
      for (let attempt = 0; attempt < 6 && !stopped; attempt += 1) {
        const loaded = await refreshParticipants(tournament.id);
        if (stopped) return;
        if (loaded) {
          setRosterPending(false);
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 700));
      }
      if (!stopped) setRosterPending(false);
    };
    void run();
    return () => {
      stopped = true;
    };
  }, [tournament.id, refreshParticipants]);

  const live       = tournaments.find((t) => t.id === tournament.id) ?? tournament;
  useEffect(() => {
    if (!isMysteryFormat(live)) {
      setMysteryTotals({});
      return;
    }
    let stopped = false;
    void loadMysteryTotals(live.id).then((totals) => {
      if (!stopped) setMysteryTotals(totals);
    });
    return () => {
      stopped = true;
    };
  }, [live]);
  const registered = isRegistered(live.id);
  const overlayFigures = useMemo(
    () => lobbyOverlayFigures(live, tournaments),
    [live, tournaments],
  );

  const formattedDate = new Date(live.startDate).toLocaleDateString('ru-RU', {
    weekday: 'long', day: 'numeric', month: 'long',
  });

  const tournamentFinished = hasFinished(live);
  const knownIds = clubUserIdSet(clubUsers);
  const seasonMonth = new Date().getMonth();
  const seasonById = useMemo(
    () => seasonPointsByUserId(clubUsers, tournaments, seasonMonth),
    [clubUsers, tournaments, seasonMonth],
  );
  const seated = lobbySeatedPlayers(live.participants, knownIds).map((player) =>
    withClubSeasonRating(player, seasonById),
  );
  const visible = tournamentFinished ? finishedLobbyPlayers(seated) : seated;
  const teamBattle = isTeamBattleEvent(live);
  const finishedOrder = tournamentFinished
    ? [...visible].sort((a, b) => {
        const teamA = displayedTeamPlace(a, live) ?? a.place ?? Number.POSITIVE_INFINITY;
        const teamB = displayedTeamPlace(b, live) ?? b.place ?? Number.POSITIVE_INFINITY;
        if (teamA !== teamB) return teamA - teamB;
        const placeA = a.place ?? Number.POSITIVE_INFINITY;
        const placeB = b.place ?? Number.POSITIVE_INFINITY;
        if (placeA !== placeB) return placeA - placeB;
        return a.nickname.localeCompare(b.nickname, 'ru');
      })
    : [];
  const queueSplit = tournamentFinished
    ? { field: finishedOrder, queue: [] as typeof visible }
    : splitLobbyQueue(visible, live.totalSeats);
  const participants = tournamentFinished ? finishedOrder : sortByRating(queueSplit.field);
  const queue = queueSplit.queue;
  const occupiedSeats = tournamentFinished ? participants.length : seated.length;
  const fieldSize = Math.max(cashierFieldSize(live), participants.length);
  const winnerRows = useMemo(() => {
    if (!tournamentFinished) return [];
    const players = isSquadScoreEvent(live)
      ? live.participants.filter(
          (player) =>
            squadNoOf(player) != null ||
            player.arrived === true ||
            (typeof player.place === 'number' && player.place >= 1),
        )
      : participants;
    return winnerExportRows(players, live, fieldSize);
  }, [tournamentFinished, live, participants, fieldSize]);
  const tableSize = finalTableSize(fieldSize);
  const lastFinalTableIndex = participants.reduce((last, row, index) => {
    const place = displayedTeamPlace(row, live);
    return place === tableSize ? index : last;
  }, -1);
  const missingPlaces = tournamentFinished && hasMissingPlaces(live);
  const catalogStructure =
    structures.find((row) => row.id === live.blindStructureId) ??
    structures.find((row) => row.name === live.blindStructure.trim()) ??
    null;
  const blindStructure = catalogStructure ?? loadedStructure;

  useEffect(() => {
    if (!structureOpen || catalogStructure) return;
    let cancelled = false;
    setStructurePending(true);
    void loadPublicBlindLadder(live.id)
      .then((row) => {
        if (!cancelled) setLoadedStructure(row);
      })
      .catch(() => {
        if (!cancelled) setLoadedStructure(null);
      })
      .finally(() => {
        if (!cancelled) setStructurePending(false);
      });
    return () => {
      cancelled = true;
    };
  }, [catalogStructure, live.id, structureOpen]);
  const playingDealers = live.participants
    .map((p) => ({ name: p.nickname, hours: getDealerHours(live.id, p.id) }))
    .filter((row) => row.hours > 0);
  const nonPlayingDealers = (live.dealers ?? []).filter((d) => d.name.trim());
  const hasDealers = playingDealers.length > 0 || nonPlayingDealers.length > 0;
  const adminComment = live.adminSecretComment?.trim() ?? '';
  const showServiceInfo = isAdmin && tournamentFinished;
  const lobbyClock = isAdmin
    ? {
        start: live.playedStart || (tournamentFinished ? parseCommentClocks(adminComment).start : '') || '',
        end: live.playedEnd || (tournamentFinished ? parseCommentClocks(adminComment).end : '') || '',
      }
    : null;

  return (
    <>
      <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
        {/* ── Scrollable: hero + all content ── */}
        <div
          className="flex-1 scrollable"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 5.5rem)' }}
        >
          <LobbyHero
            title={live.title}
            formattedDate={formattedDate}
            startTime={live.startTime}
            imageUrl={live.imageUrl}
            tournamentId={live.id}
            onBack={onBack}
            onOpenAdmin={isAdmin ? () => navigate(`/admin/tournaments/${live.id}`) : undefined}
          />

          {missingPlaces && (
            <div
              className="mx-4 mt-3 rounded-xl px-4 py-3 text-[12px] font-800 leading-snug text-center"
              style={{
                background: 'linear-gradient(to right, #7f1d1d, #ef4444)',
                color: '#fff',
                boxShadow: '0 0 18px rgba(239,68,68,0.35)',
              }}
            >
              Внимание: Не всем участникам проставлены места! Результаты не окончательные.
            </div>
          )}

          <div className="px-5 pt-3 space-y-5">
            <div className="space-y-3">
              {/* Guarantee sits on the left; admins get the structure button beside it. */}
              <div className="flex items-stretch gap-2">
                <div
                  className="relative min-w-0 flex-[1.15] flex items-center gap-2.5 rounded-xl overflow-hidden px-3 py-1.5"
                  style={{ border: '1px solid rgba(242,216,167,0.32)' }}
                >
                  <div
                    className="absolute inset-0 opacity-[0.12] pointer-events-none"
                    style={{ background: 'linear-gradient(to right, #D99962, #F2D8A7)' }}
                  />
                  <div
                    className="relative w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: 'linear-gradient(to right, #D99962, #F2D8A7)' }}
                  >
                    <Star size={15} fill="currentColor" style={{ color: '#0A0908' }} />
                  </div>
                  <div className="relative min-w-0">
                    <p className="text-[10px] font-600 uppercase tracking-[0.12em]" style={{ color: '#A39B98' }}>
                      Гарантия
                    </p>
                    <p className="text-white font-900 text-base tracking-wide leading-tight truncate">
                      {live.guarantee.toLocaleString('ru-RU')}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <p className="text-[11px] font-700 leading-none" style={{ color: '#D99962' }}>
                        +оверлей
                      </p>
                      <button
                        type="button"
                        onClick={() => setOverlayHelpOpen(true)}
                        aria-label="Что такое оверлей"
                        className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-800 leading-none active:scale-95"
                        style={{
                          color: '#0A0908',
                          background: '#D99962',
                        }}
                      >
                        ?
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStructureOpen(true)}
                  className="relative flex-1 min-w-0 flex items-center justify-center rounded-xl px-3 py-1.5 text-center text-[13px] font-800 leading-tight active:scale-[0.98]"
                  style={{
                    background: 'linear-gradient(to right, #8C4C27, #D99962)',
                    color: '#0A0908',
                    boxShadow: '0 0 16px rgba(217,153,98,0.45)',
                  }}
                >
                  Структура турнира
                </button>
              </div>
              {isMysteryFormat(live) ? (
                <button
                  type="button"
                  onClick={() => navigate(`/tournaments/${live.id}/mystery`)}
                  className="w-full rounded-xl px-3 py-3 text-[13px] font-800"
                  style={{
                    background: 'rgba(217,153,98,0.12)',
                    border: '1px solid rgba(217,153,98,0.4)',
                    color: '#F2D8A7',
                  }}
                >
                  Конверты
                </button>
              ) : null}

              {/* Progress — tick-free */}
              <div className="rounded-2xl p-4"
                   style={{ background: '#2A211D', border: '1px solid rgba(255,255,255,0.06)' }}>
                <ProgressBar value={occupiedSeats} max={live.totalSeats} />
              </div>
            </div>

            {/* Info block */}
            <div className="rounded-2xl p-5 space-y-5"
                 style={{ background: '#2A211D', border: '1px solid rgba(255,255,255,0.05)' }}>
              <section>
                <h3 className="text-[12px] font-700 uppercase tracking-[0.2em] mb-3" style={{ color: '#F2D8A7' }}>
                  О турнире
                </h3>
                <p className="text-[13px] font-400 leading-relaxed text-white/80 whitespace-pre-wrap break-words">
                  {live.about}
                </p>
              </section>
              <div style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />
              <section>
                <h3 className="text-[12px] font-700 uppercase tracking-[0.2em] mb-3" style={{ color: '#F2D8A7' }}>
                  Особенности
                </h3>
                <ul className="space-y-2">
                  {publicStackFeatureLines(live).map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-[13px] font-400 text-white/80">
                      <span className="shrink-0 text-[#D99962] font-semibold leading-none mt-0.5">—</span>
                      <span>
                        <FeatureLine text={f} />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              {!tournamentFinished && (
                <>
                  <div style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />
                  <section>
                    <h3 className="text-[12px] font-700 uppercase tracking-[0.2em] mb-3" style={{ color: '#F2D8A7' }}>
                      Запись на турнир
                    </h3>
                    <p className="not-italic font-normal text-sm text-gray-300 p-4 bg-[#231A16] rounded-xl leading-relaxed">
                      Если вы записались, но не можете прийти — пожалуйста, отмените запись заранее, чтобы не занимать место.
                    </p>
                  </section>
                </>
              )}
            </div>

            {isFinalDrawEvent(live) ? (
              <FinalDrawBoard
                players={live.participants}
                canShuffle={isAdmin}
                shuffling={drawShuffling}
                onShuffle={() => {
                  if (drawShuffling) return;
                  setDrawShuffling(true);
                  void (async () => {
                    try {
                      await reshuffleFinalDraw(live.id);
                      await refreshParticipants(live.id);
                    } catch {
                      const ok = await updateTournament(live.id, {
                        participants: withShuffledFinalDraw(live.participants),
                      });
                      if (!ok) window.alert('Не удалось перемешать рассадку');
                    } finally {
                      setDrawShuffling(false);
                    }
                  })();
                }}
              />
            ) : null}

            {/* ─── УЧАСТНИКИ ─── */}
            {tournamentFinished && isSquadScoreEvent(live) ? (
              <div className="space-y-2">
                {isAdmin ? (
                  <div className="flex justify-end">
                    <WinnerExportButton onClick={() => setWinnersOpen(true)} />
                  </div>
                ) : null}
                <SquadScoreBoard
                  tournament={live}
                  players={live.participants.filter(
                    (player) =>
                      squadNoOf(player) != null ||
                      player.arrived === true ||
                      (typeof player.place === 'number' && player.place >= 1),
                  )}
                />
              </div>
            ) : (
            <div className="rounded-2xl overflow-hidden"
                 style={{ background: '#2A211D', border: '1px solid rgba(255,255,255,0.05)' }}>
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-4"
                style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
              >
                <h3 className="text-sm font-bold text-white uppercase">
                  Участники ({occupiedSeats}/{live.totalSeats})
                </h3>
                <div className="ml-auto flex items-center gap-2">
                  {tournamentFinished && isAdmin ? (
                    <WinnerExportButton onClick={() => setWinnersOpen(true)} />
                  ) : null}
                  <span className="text-sm text-gray-400">
                    {tournamentFinished ? 'Очки' : 'Рейтинг сезона'}
                  </span>
                </div>
              </div>

              {/* Participant rows */}
              {rosterPending && !live.rosterLoaded && participants.length === 0 ? (
                <p className="px-5 py-4 text-[13px] font-500" style={{ color: '#6B6360' }}>
                  Загрузка участников…
                </p>
              ) : participants.length === 0 && queue.length === 0 ? (
                <p className="px-5 py-4 text-[13px] font-500" style={{ color: '#6B6360' }}>
                  {tournamentFinished
                    ? 'В кассе никого не выбыло'
                    : 'Пока никто не зарегистрировался'}
                </p>
              ) : (
                <div>
                  {[
                    ...participants.map((player, index) => ({ player, queued: false, seatIndex: index })),
                    ...queue.map((player, index) => ({ player, queued: true, seatIndex: index })),
                  ].map(({ player: p, queued, seatIndex }, idx) => {
                    const isClosedRow  = tournamentFinished;
                    const partner = teamBattle
                      ? findTeamPartner(live.participants, p, live.id)
                      : undefined;
                    const teamPlace = displayedTeamPlace(p, live);
                    // Open lobby: position in this field, not leftover finishing place.
                    const placeNum = isClosedRow ? (teamPlace ?? p.place ?? null) : queued ? null : seatIndex + 1;
                    const isPodium     = isClosedRow && teamPlace != null && teamPlace <= 3;
                    const isFinalTable = isClosedRow && teamPlace != null && teamPlace <= tableSize;
                    const wreathColor  = teamPlace != null
                      ? ['#D99962', '#8c8c88', '#8C4C27'][teamPlace - 1] ?? null
                      : null;
                    const award = isClosedRow
                      ? teamBattle
                        ? teamRatingPointsForPlayer(p, live, fieldSize)
                        : (p.place != null ? ratingPointsForPlace(p.place, live.guarantee, fieldSize) : 0)
                      : 0;
                    const knockouts = p.knockouts ?? 0;
                    const koBonus = knockoutBountyPoints(knockouts, live.isBounty === true);
                    const mysteryBonus = isMysteryFormat(live) ? mysteryTotals[p.id] ?? 0 : 0;

                    return (
                      <div key={p.id}>
                        {queued && seatIndex === 0 ? (
                          <div
                            className="px-5 pt-3 pb-1 text-[10px] font-700 uppercase tracking-[0.15em]"
                            style={{ color: '#D99962' }}
                          >
                            Очередь
                          </div>
                        ) : null}
                        {isClosedRow && idx === 0 && participants.some((row) => (displayedTeamPlace(row, live) ?? 99) <= tableSize) && (
                          <>
                            <div className="px-5 pt-3 pb-1 text-[10px] font-700 uppercase tracking-[0.15em]"
                                 style={{ color: '#D99962' }}>
                              🏆 Финальный стол
                            </div>
                            <div style={{ height: 2, background: 'rgba(217,153,98,0.35)', margin: '0 16px 4px' }} />
                          </>
                        )}

                        <div
                          className="flex items-center gap-3.5 px-5 py-3"
                          style={{
                            borderTop: idx > 0 && !(isClosedRow && idx === 0)
                              ? '1px solid rgba(255,255,255,0.05)'
                              : 'none',
                          }}
                        >
                          <span
                            className="text-[11px] font-700 w-5 text-right shrink-0"
                            style={{ color: isFinalTable ? '#D99962' : '#ffffff' }}
                          >
                            {placeNum ?? '—'}
                          </span>

                          <div className="relative shrink-0">
                            <PlayerAvatar
                              playerId={p.id}
                              nickname={p.nickname}
                              src={p.equippedAvatar}
                              size="sm"
                              glowColor={isPodium ? wreathColor ?? undefined : undefined}
                            />
                          </div>

                          <div className="flex-1 min-w-0">
                            <PlayerNameLink
                              id={p.id}
                              nickname={p.nickname}
                              className="text-[13px] font-600 truncate block"
                              style={
                                isFinalTable
                                  ? { color: '#D99962' }
                                  : { color: '#ffffff' }
                              }
                            />
                            {queued ? (
                              <p className="text-[11px] mt-0.5 truncate" style={{ color: '#F2D8A7' }}>
                                В очереди
                              </p>
                            ) : null}
                            <FinalDrawNickLine enabled={isFinalDrawEvent(live)} box={p.drawBox} />
                            {partner ? (
                              <p className="text-[11px] mt-0.5 truncate" style={{ color: '#D99962' }}>
                                {partner.nickname}
                              </p>
                            ) : null}
                            {isAdmin && p.comment?.trim() && (
                              <p className="text-[11px] mt-0.5 line-clamp-2" style={{ color: '#f87171' }}>
                                {p.comment}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0 text-right">
                            <p
                              className="text-[12px] font-700"
                              style={{ color: isFinalTable ? '#D99962' : '#ffffff' }}
                            >
                              {isClosedRow
                                ? (award > 0 ? `+${award.toLocaleString('ru-RU')}` : null)
                                : p.rating.toLocaleString('ru-RU')}
                              {isClosedRow && live.isBounty && koBonus > 0 && (
                                <span className="ml-1 font-800" style={{ color: '#86efac' }}>
                                  + {koBonus.toLocaleString('ru-RU')}
                                </span>
                              )}
                              {isClosedRow && mysteryBonus > 0 && (
                                <span className="ml-1 font-800" style={{ color: '#86efac' }}>
                                  + {mysteryBonus.toLocaleString('ru-RU')}
                                </span>
                              )}
                            </p>
                            {isClosedRow && (live.isBounty || isMysteryFormat(live)) && (
                              <p
                                className="flex items-center justify-end gap-1 mt-0.5 text-[10px] font-700"
                                style={{ color: '#F2D8A7' }}
                              >
                                <Crosshair size={11} strokeWidth={2.4} />
                                x {knockouts}
                              </p>
                            )}
                          </div>

                        </div>

                        {isClosedRow && idx === lastFinalTableIndex && participants.some((row) => (displayedTeamPlace(row, live) ?? 0) > tableSize) && (
                          <div style={{ height: 2, background: 'rgba(217,153,98,0.35)', margin: '4px 16px' }} />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {showServiceInfo && (
              <div
                className="rounded-2xl p-5 space-y-4"
                style={{ background: '#2A211D', border: '1px solid rgba(217,153,98,0.22)' }}
              >
                <h3
                  className="text-[12px] font-700 uppercase tracking-[0.2em]"
                  style={{ color: '#F2D8A7' }}
                >
                  Служебная информация
                </h3>

                {hasDealers && (
                  <section>
                    <p className="text-[11px] font-700 uppercase tracking-[0.14em] mb-3" style={{ color: '#D99962' }}>
                      Дилеры
                    </p>
                    <div className="space-y-2">
                      {playingDealers.map((row) => (
                        <div
                          key={`playing-${row.name}`}
                          className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                          style={{ background: 'rgba(17,11,9,0.55)' }}
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-700 text-white truncate">{row.name}</p>
                            <p className="text-[10px] font-600 uppercase tracking-wide" style={{ color: '#8c8c88' }}>
                              Играющий
                            </p>
                          </div>
                          <p className="text-white text-[12px] shrink-0">
                            {formatDealerHours(row.hours)}
                          </p>
                        </div>
                      ))}
                      {nonPlayingDealers.map((row) => (
                        <div
                          key={`staff-${row.name}-${row.hours}-${row.minutes}`}
                          className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                          style={{ background: 'rgba(17,11,9,0.55)' }}
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-700 text-white truncate">{row.name}</p>
                            <p className="text-[10px] font-600 uppercase tracking-wide" style={{ color: '#8c8c88' }}>
                              Неиграющий
                            </p>
                            {row.loggedAt ? (
                              <p className="text-[10px] font-600 mt-0.5" style={{ color: '#8c8c88' }}>
                                {formatTxDateTime(row.loggedAt)}
                              </p>
                            ) : null}
                            {row.comment?.trim() ? (
                              <p className="text-red-500 font-normal text-[10px] mt-0.5">
                                {row.comment}
                              </p>
                            ) : null}
                          </div>
                          <p className="text-white text-[12px] shrink-0">
                            {formatDealerHours(row.hours, row.minutes)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section>
                  <p className="text-[11px] font-700 uppercase tracking-[0.14em] mb-2" style={{ color: '#D99962' }}>
                    Комментарии по турниру
                  </p>
                  <p className="text-[13px] font-400 leading-relaxed whitespace-pre-wrap break-words" style={{ color: '#A39B98' }}>
                    {adminComment || 'Комментарий не указан'}
                  </p>
                </section>
                <section>
                  <p className="text-[11px] font-700 uppercase tracking-[0.14em] mb-2" style={{ color: '#D99962' }}>
                    Прогнозы конца
                  </p>
                  {(live.finishForecasts ?? []).length === 0 ? (
                    <p className="text-[13px]" style={{ color: '#A39B98' }}>Снимков нет</p>
                  ) : (
                    <div className="space-y-1">
                      {(live.finishForecasts ?? []).map((mark) => (
                        <p key={mark.at} className="flex justify-between text-[13px] font-700 tabular-nums text-white">
                          <span style={{ color: '#A39B98' }}>{formatForecastMarkTime(mark.at)}</span>
                          <span>{mark.end}</span>
                        </p>
                      ))}
                    </div>
                  )}
                </section>
                {lobbyClock ? (
                  <section>
                    <p className="text-[11px] font-700 uppercase tracking-[0.14em] mb-2" style={{ color: '#D99962' }}>
                      Начало и конец
                    </p>
                    <p className="text-[13px] font-700 tabular-nums text-white">
                      {lobbyClock.start || '—'} – {lobbyClock.end || '—'}
                    </p>
                  </section>
                ) : null}
              </div>
            )}
          </div>
        </div>{/* end scrollable */}

        {/* ── CTA: absolute inside 480px column, transparent wrapper ── */}
        <div className="absolute bottom-4 left-0 right-0 px-4 z-50 pointer-events-none bg-transparent">
          {tournamentFinished ? (
            /* Finished — 100% opaque solid fill, disabled:opacity-100 overrides Tailwind default */
            <button
              disabled
              className="pointer-events-auto w-full h-14 rounded-2xl font-700 text-[14px] tracking-wide flex items-center justify-center gap-2.5 cursor-not-allowed disabled:opacity-100"
              style={{ background: '#514f4c', color: 'rgba(255,255,255,0.5)', opacity: 1 }}
            >
              Турнир завершился
            </button>
          ) : registered ? (
            <button
              onClick={() => void toggleRegistration(live.id)}
              className="pointer-events-auto w-full h-14 rounded-2xl font-700 text-[15px] tracking-wide flex items-center justify-center gap-2.5 active:scale-[0.97] transition-transform"
              style={{ background: 'rgba(42,33,29,0.9)', border: '1.5px solid rgba(239,68,68,0.38)', color: '#f87171' }}
            >
              <XCircle size={19} />Отменить запись
            </button>
          ) : (
            <button
              onClick={() => void toggleRegistration(live.id)}
              className="pointer-events-auto w-full h-14 rounded-2xl font-700 text-[15px] tracking-wide flex items-center justify-center gap-2.5 active:scale-[0.97] transition-transform"
              style={{
                background: 'linear-gradient(to right, #8C4C27, #D99962)',
                color: '#0A0908',
                boxShadow: '0 0 24px rgba(217,153,98,0.32)',
              }}
            >
              <CheckCircle2 size={19} />Участвовать
            </button>
          )}
        </div>
      </div>
      {winnersOpen && isAdmin ? (
        <WinnerExportModal
          title={live.title}
          rows={winnerRows}
          onClose={() => setWinnersOpen(false)}
        />
      ) : null}
      {overlayHelpOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-6"
          style={{ background: 'rgba(8,6,5,0.72)' }}
          onClick={() => setOverlayHelpOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Что такое оверлей"
            className="w-full max-w-xs rounded-2xl p-4 space-y-3"
            style={{ background: '#1A1411', border: '1px solid rgba(242,216,167,0.28)' }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="text-[15px] font-800 text-white">Оверлей</h2>
            <p className="text-[13px] leading-relaxed" style={{ color: '#F2D8A7' }}>
              Надбавка к начальной гарантии, если людей больше, чем обычно на этой серии.
            </p>
            {overlayFigures ? (
              <p className="text-[13px] leading-relaxed text-white">
                Среднее поле — {overlayFigures.people}. С {overlayFigures.people + 1}-го игрока оверлей{' '}
                {overlayFigures.perHead.toLocaleString('ru-RU')} очков за каждого. Ребай — половина, аддон — четверть.
              </p>
            ) : (
              <p className="text-[13px] leading-relaxed text-white/85">
                Лишний человек добавляет оверлей целиком, ребай — половину, аддон — четверть.
              </p>
            )}
            <button
              type="button"
              onClick={() => setOverlayHelpOpen(false)}
              className="w-full py-2.5 rounded-xl text-[13px] font-800 text-[#0A0908]"
              style={{ background: 'linear-gradient(to right, #8C4C27, #D99962)' }}
            >
              Понятно
            </button>
          </div>
        </div>
      ) : null}
      {structureOpen ? (
        <BlindStructureModal
          structure={blindStructure}
          fallbackName={live.blindStructure}
          startTime={live.startTime}
          lateRegUntil={live.lateRegUntil}
          pending={structurePending && !blindStructure}
          onClose={() => setStructureOpen(false)}
        />
      ) : null}
    </>
  );
}
