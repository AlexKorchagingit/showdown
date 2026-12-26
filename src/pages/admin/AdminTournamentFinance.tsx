import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, Check, ChevronDown, ChevronUp, Crosshair, Gem, Link2, MessageSquare, Minus, Pencil, Plus, Search, X } from 'lucide-react';
import { ScreenLoading } from '../../components/ScreenLoading';
import { FetchErrorCard } from '../../components/FetchErrorCard';
import { useTournaments } from '../../context/TournamentContext';
import { useFinance } from '../../context/FinanceContext';
import { useUser } from '../../context/UserContext';
import { useTimerMarks } from '../../hooks/useTimerMarks';
import { TRANSACTION_STATUS_LABEL, TRANSACTION_TYPE_LABEL } from '../../types/finance';
import type { Transaction, TransactionType } from '../../types/finance';
import { DebtPaymentModal } from '../../components/admin/DebtPaymentModal';
import { transactionVoidPrompt } from '../../lib/transactionVoid';
import { removeTournamentPlayerConfirm } from '../../lib/removePlayerConfirm';
import { cashierSummary } from '../../lib/cashierSummary';
import { livePrizePool } from '../../lib/overlayPlan';
import {
  applyPlaceToParticipant,
  calculatePayouts,
  closeTournamentWithPayouts,
  itmSharePercent,
  KNOCKOUT_BOUNTY_POINTS,
  parseKnockoutCount,
  swapParticipantPlaces,
} from '../../data/prizeStructure';
import {
  nextEliminatedPlace,
  sortByPlace,
  sortFinancePlayers,
} from '../../lib/tournamentStatus';
import { formatTxDateTime } from '../../lib/transactionDisplay';
import { PlayerNameLink } from '../../components/PlayerNameLink';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { TournamentPlayerPicker } from '../../components/admin/TournamentPlayerPicker';
import { TimerRunningBadge } from '../../components/TimerRunningBadge';
import type { PersonnelEntry } from '../../lib/personnel';
import { playerEmail } from '../../lib/systemPlayers';
import { isBountyEvent } from '../../lib/calculateRubies';
import { isMysteryFormat } from '../../lib/eventFormat';
import { isUnboundGuestSeat } from '../../lib/guestPlayer';
import { hasGlobalUnpaidDebt, tournamentOffersAddon } from '../../lib/playerAnalytics';
import { isComplimentaryCharge } from '../../lib/entryFee';
import { sanitizeParticipantUserId } from '../../lib/supabaseMap';
import { closeTournamentOnServer } from '../../lib/tournamentClosure';
import { cashierPlayers, cashierStillPlaying } from '../../lib/tournamentArrival';
import { alignBustOutPlaces } from '../../lib/bustOutPlaces';
import { applyServerComment, type CashierCommentState } from '../../lib/cashierComment';
import { isClockText, parseCommentClocks } from '../../lib/playedClock';
import { formatForecastMarkTime } from '../../lib/finishForecastLog';
import { useFinishForecastLog } from '../../hooks/useFinishForecastLog';
import {
  findTeamPartner,
  isTeamBattleEvent,
  rebindTeamPartnerIdentity,
  remainingTeamCount,
  removeSeatKeepingTeams,
  TEAM_FINAL_TEAMS,
} from '../../lib/teamBattle';
import {
  GOLD_HIT_STYLE,
  PAID_CHIP_STYLE,
  TICKET_HIT_STYLE,
  UNPAID_CHIP_STYLE,
  tmaPaint,
} from '../../lib/tmaFill';
import { FlatHit } from '../../components/FlatHit';

const CHARGE_ACTIONS: { type: Exclude<TransactionType, 'ticket'>; label: string }[] = [
  { type: 'buy-in', label: 'Вход' },
  { type: 'rebuy', label: 'Ребай' },
  { type: 'addon', label: 'Аддон' },
];

function chargeOrder(a: Transaction, b: Transaction): number {
  return Date.parse(a.date) - Date.parse(b.date);
}

/** One charge or ticket in a player row. Paid entries stay visible, in green. */
function TransactionChip({
  label,
  paid,
  title,
  voiding,
  voidLabel,
  onVoid,
}: {
  label: string;
  paid: boolean;
  title?: string;
  voiding: boolean;
  voidLabel: string;
  onVoid: () => void;
}) {
  return (
    <span
      title={title}
      className="tma-opaque inline-flex items-center gap-1 rounded-lg overflow-hidden pl-2 pr-1 py-1 text-[11px] font-700"
      style={paid ? PAID_CHIP_STYLE : UNPAID_CHIP_STYLE}
    >
      {paid ? <Check size={11} strokeWidth={3} /> : null}
      {label}
      <FlatHit
        disabled={voiding}
        onClick={onVoid}
        className={`w-5 h-5 rounded flex items-center justify-center ${voiding ? 'opacity-50' : ''}`}
        style={tmaPaint('transparent')}
        aria-label={voidLabel}
      >
        <X size={12} strokeWidth={2.6} />
      </FlatHit>
    </span>
  );
}

function formatHourDelta(delta: number): string {
  const abs = Math.abs(delta);
  const amount = Number.isInteger(abs) ? String(abs) : abs.toFixed(1).replace('.', ',');
  return `${delta > 0 ? '+' : '−'}${amount}ч`;
}

function ClockField({
  label,
  value,
  readOnly,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  readOnly: boolean;
  onChange: (value: string) => void;
  onCommit: (value: string) => void;
}) {
  return (
    <label
      className="rounded-2xl p-4 block"
      style={{ background: '#2A211D', border: '1px solid rgba(217,153,98,0.22)' }}
    >
      <span className="mb-2 block text-[12px] font-700 uppercase tracking-[0.16em]" style={{ color: '#F2D8A7' }}>
        {label}
      </span>
      {readOnly ? (
        <p className="text-[18px] font-800 tabular-nums text-white">{value || '—'}</p>
      ) : (
        <input
          type="time"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={(event) => {
            const next = event.target.value;
            if (next && !isClockText(next)) return;
            onCommit(next);
          }}
          className="h-11 w-full rounded-xl px-3 text-[16px] font-700 text-white outline-none"
          style={{ background: '#231A16', border: '1px solid rgba(217,153,98,0.28)' }}
        />
      )}
    </label>
  );
}

function FadingHoursDelta({ flash }: { flash?: { delta: number; token: number } }) {
  if (!flash) return null;
  return (
    <motion.span
      key={flash.token}
      initial={{ opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: -8 }}
      transition={{ duration: 1.5, ease: 'easeOut' }}
      className={`text-[11px] font-800 ${flash.delta > 0 ? 'text-green-400' : 'text-red-500'}`}
    >
      {formatHourDelta(flash.delta)}
    </motion.span>
  );
}

export function AdminTournamentFinance() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { tournaments, updateTournament, isLoading, loadError, fetchTournaments, refreshParticipants,
    personnelRosters, personnelCommand, isPersonnelPending, savePlayedClock } = useTournaments();
  const { account, clubUsers } = useUser();
  const markFor = useTimerMarks();
  const {
    transactions,
    isLoading: financeLoading,
    loadError: financeError,
    refreshFinance,
    addCharge,
    unpaidForPlayer,
    unpaidTotalForPlayer,
    markPaid,
    compCharges,
    voidTransaction,
    purgePlayerCharges,
    isTransactionVoiding,
  } = useFinance();

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [dealerName, setDealerName] = useState('');
  const [dealerHours, setDealerHours] = useState('');
  const [hourFlash, setHourFlash] = useState<Record<string, { delta: number; token: number }>>({});
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [commentState, setCommentState] = useState<CashierCommentState>({
    shown: '',
    draft: null,
    focused: false,
  });
  const commentTournamentId = useRef<string | undefined>(undefined);
  const commentShown = useRef('');
  commentShown.current = commentState.shown;
  const commentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [clockStart, setClockStart] = useState('');
  const [clockEnd, setClockEnd] = useState('');
  const closingRef = useRef(false);

  const tournament = tournaments.find((t) => t.id === id);
  useFinishForecastLog(tournament);

  const filtered = useMemo(() => {
    if (!tournament) return [];
    const q = query.trim().toLowerCase();
    const field = cashierPlayers(tournament.participants);
    const list = q
      ? field.filter((p) => p.nickname.toLowerCase().includes(q))
      : field;
    return sortFinancePlayers(list, tournament.isClosed);
  }, [tournament, query]);

  const payingPlayer = tournament?.participants.find((p) => p.id === payingId);
  const payingUnpaid = useMemo(
    () =>
      tournament && payingId
        ? unpaidForPlayer(tournament.id, payingId).slice().sort(chargeOrder)
        : [],
    [tournament, payingId, unpaidForPlayer],
  );

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (!query.trim()) return;
    resultsRef.current?.scrollTo({ top: 0 });
  }, [query]);

  useEffect(() => {
    setClockStart(tournament?.playedStart ?? '');
    setClockEnd(tournament?.playedEnd ?? '');
  }, [tournament?.id, tournament?.playedStart, tournament?.playedEnd]);

  useEffect(() => {
    const server = tournament?.adminSecretComment ?? '';
    const tournamentChanged = commentTournamentId.current !== tournament?.id;
    commentTournamentId.current = tournament?.id;
    setCommentState((prev) => applyServerComment(prev, server, tournamentChanged));
  }, [tournament?.id, tournament?.adminSecretComment]);

  useEffect(() => {
    if (!id || !tournament) return;
    const pull = () => {
      if (document.visibilityState !== 'visible') return;
      void refreshParticipants(id);
      void refreshFinance();
    };
    pull();
    const timer = window.setInterval(pull, 5000);
    document.addEventListener('visibilitychange', pull);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', pull);
    };
  }, [id, tournament?.id, refreshFinance, refreshParticipants]);

  useEffect(() => {
    closingRef.current = false;
    setPayingId(null);
    setQuery('');
    setSearchOpen(false);
  }, [tournament?.id]);

  useEffect(
    () => () => {
      if (commentTimer.current) clearTimeout(commentTimer.current);
    },
    [],
  );

  if (isLoading) {
    return (
      <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
        <ScreenLoading label="Загрузка турнира…" />
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
        <FetchErrorCard message={loadError} onRetry={() => void fetchTournaments()} />
      </div>
    );
  }
  if (!tournament) return <Navigate to="/admin/finance" replace />;
  if (financeLoading) return <ScreenLoading label="Загрузка кассы и часов дилеров…" />;
  if (financeError) return <FetchErrorCard message={financeError} onRetry={() => void refreshFinance()} />;

  const bountyEvent = isBountyEvent(tournament);
  const mysteryEvent = isMysteryFormat(tournament);
  const knockoutAccounting = bountyEvent || mysteryEvent;
  const teamEvent = isTeamBattleEvent(tournament);
  const teamsLeft = teamEvent ? remainingTeamCount(tournament.participants, tournament.id) : 0;
  const teamFinal = teamEvent && teamsLeft > 0 && teamsLeft <= TEAM_FINAL_TEAMS;
  const allowsAddon = tournamentOffersAddon(tournament);
  const chargeActions = allowsAddon
    ? CHARGE_ACTIONS
    : CHARGE_ACTIONS.filter((action) => action.type !== 'addon');
  const field = cashierPlayers(tournament.participants);
  const placedOrdered = sortByPlace(field.filter((p) => typeof p.place === 'number'));
  const remainingInPlay = cashierStillPlaying(tournament.participants).length;
  const closeBlocked = remainingInPlay > 1;
  const summary = cashierSummary(tournament, transactions);
  const roster = personnelRosters[tournament.id];
  const nonPlayingDealers = roster?.entries.filter((row) => row.kind === 'dealer' && !row.archivedAt) ?? [];
  const archivedPersonnel = roster?.entries.filter((row) => row.archivedAt) ?? [];
  const personnelPending = isPersonnelPending(tournament.id);
  const takenIds = new Set(tournament.participants.map((p) => p.id));
  const seatedUserIds = new Set(
    tournament.participants.flatMap((p) => {
      const uid = sanitizeParticipantUserId(p.userId ?? p.id);
      return uid ? [uid] : [];
    }),
  );
  const bindCandidates = clubUsers.filter(
    (user) => !takenIds.has(user.id) && !seatedUserIds.has(user.id),
  );
  const linkingPlayer = linkingId
    ? tournament.participants.find((p) => p.id === linkingId)
    : undefined;
  const pickerUsers = bindCandidates;

  const flashHours = (key: string, delta: number) => {
    setHourFlash((prev) => ({ ...prev, [key]: { delta, token: Date.now() } }));
  };

  const persistComment = (value: string) => {
    updateTournament(tournament.id, { adminSecretComment: value });
  };

  const handleCommentChange = (value: string) => {
    commentShown.current = value;
    setCommentState({ shown: value, draft: value, focused: true });
    if (commentTimer.current) clearTimeout(commentTimer.current);
    commentTimer.current = setTimeout(() => persistComment(value), 400);
  };

  const handleCommentFocus = () => {
    setCommentState((prev) => ({ ...prev, focused: true, draft: prev.draft ?? prev.shown }));
  };

  const handleCommentBlur = () => {
    if (commentTimer.current) {
      clearTimeout(commentTimer.current);
      commentTimer.current = null;
    }
    setCommentState((prev) => ({ ...prev, focused: false }));
    persistComment(commentShown.current);
  };

  const handleCharge = (
    userId: string,
    type: Exclude<TransactionType, 'ticket'>,
  ) => {
    if (type === 'addon' && !allowsAddon) return;
    addCharge(tournament.id, userId, type);
  };

  const paySelectedDebt = async (transactionIds: string[]) => {
    if (paying || transactionIds.length === 0) return;
    setPaying(true);
    const done = await markPaid(transactionIds);
    setPaying(false);
    if (done) setPayingId(null);
  };

  const compSelectedDebt = async (transactionIds: string[]) => {
    if (paying || transactionIds.length === 0) return;
    setPaying(true);
    const done = await compCharges(transactionIds);
    setPaying(false);
    if (done) setPayingId(null);
  };

  const handleVoid = (tx: Transaction) => {
    const reason = window.prompt(transactionVoidPrompt(tx), '');
    if (reason !== null) void voidTransaction(tx.id, reason);
  };

  const closeTournament = async () => {
    if (closingRef.current || tournament.isClosed || tournament.rubiesDistributed) return;
    if (!isClockText(clockStart) || !isClockText(clockEnd)) {
      window.alert('Укажите начало и конец турнира внизу кассы');
      return;
    }
    if (clockStart !== (tournament.playedStart ?? '') || clockEnd !== (tournament.playedEnd ?? '')) {
      const saved = await savePlayedClock(tournament.id, clockStart, clockEnd);
      if (!saved) return;
    }
    if (closeBlocked) {
      window.alert('Не все участники вылетели!');
      return;
    }
    const prizePool = livePrizePool(tournament, tournaments, transactions);
    const payouts = calculatePayouts(field.length, prizePool);
    const preview =
      payouts.length === 0
        ? 'Призовых мест нет.'
        : `В призах: ${payouts.length} чел. (${itmSharePercent()}%)\n${payouts
            .map((row) => `${row.place}-е место — ${row.points.toLocaleString('ru-RU')} очков`)
            .join('\n')}`;
    const bountyNote = bountyEvent
      ? `\n\nНокаут-турнир: к очкам за место добавится ${KNOCKOUT_BOUNTY_POINTS} за каждый нокаут. Рубины: 75% от выплаты за место + 100 за нокаут.`
      : '';
    if (
      !window.confirm(
        `Закрыть турнир? Он станет прошедшим, запись будет недоступна.\n\n${preview}${bountyNote}\n\nЭти очки будут начислены по занятым местам. Рубины начисляются один раз в этот момент.`,
      )
    ) {
      return;
    }

    let closingParticipants = field;
    if (knockoutAccounting) {
      const leftover = closingParticipants.filter((p) => typeof p.place !== 'number');
      if (leftover.length === 1) {
        const raw = window.prompt(
          'Сколько нокаутов сделал игрок?',
          String(leftover[0].knockouts ?? 0),
        );
        if (raw === null) return;
        const knockouts = parseKnockoutCount(raw);
        closingParticipants = closingParticipants.map((p) =>
          p.id === leftover[0].id ? { ...p, knockouts } : p,
        );
      }
    }

    closingRef.current = true;
    try {
      const settled = closeTournamentWithPayouts(
        closingParticipants,
        prizePool,
        bountyEvent,
      );
      await closeTournamentOnServer({
        actorId: account?.id ?? '',
        tournamentId: tournament.id,
        participants: settled,
      });
      await fetchTournaments();
    } catch (error) {
      closingRef.current = false;
      window.alert(error instanceof Error ? error.message : 'Не удалось закрыть турнир');
    }
  };

  const setPlayerKnockouts = (playerId: string) => {
    const player = field.find((p) => p.id === playerId);
    if (!player || !knockoutAccounting || tournament.isClosed) return;
    const raw = window.prompt('Сколько нокаутов сделал игрок?', String(player.knockouts ?? 0));
    if (raw === null) return;
    const knockouts = parseKnockoutCount(raw);
    updateTournament(tournament.id, {
      participants: tournament.participants.map((p) =>
        p.id === playerId ? { ...p, knockouts } : p,
      ),
    });
  };

  const eliminatePlayer = (playerId: string) => {
    const place = nextEliminatedPlace(field);
    if (place == null) return;
    const player = field.find((p) => p.id === playerId);
    if (!player) return;

    let knockouts = player.knockouts;
    if (knockoutAccounting) {
      const raw = window.prompt('Сколько нокаутов сделал игрок?', String(knockouts ?? 0));
      if (raw === null) return;
      knockouts = parseKnockoutCount(raw);
    }

    const totalPlayers = field.length;
    const syncRating = tournament.resultsEntered === true;
    updateTournament(tournament.id, {
      participants: tournament.participants.map((p) => {
        if (p.id !== playerId) return p;
        const next = syncRating
          ? applyPlaceToParticipant(p, place, tournament.guarantee, totalPlayers)
          : { ...p, place };
        return knockoutAccounting ? { ...next, knockouts } : next;
      }),
    });
  };

  const returnPlayerToGame = async (playerId: string) => {
    const player = tournament.participants.find((p) => p.id === playerId);
    if (!player || typeof player.place !== 'number' || tournament.isClosed) return;
    try {
      await updateTournament(tournament.id, {
        participants: alignBustOutPlaces(
          tournament.participants.map((p) =>
            p.id === playerId ? { ...p, place: undefined } : p,
          ),
          tournament,
        ),
      });
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Не удалось вернуть игрока в игру');
    }
  };

  const bindGuestToUser = (guestSeatId: string, userId: string) => {
    const guest = tournament.participants.find((p) => p.id === guestSeatId);
    const user = clubUsers.find((row) => row.id === userId);
    if (!guest || !user) return;
    if (
      tournament.participants.some((p) => {
        if (p.id === guestSeatId) return false;
        const uid = sanitizeParticipantUserId(p.userId ?? p.id);
        return uid === userId || p.id === userId;
      })
    ) {
      window.alert('Этот игрок уже в турнире');
      return;
    }
    void updateTournament(tournament.id, {
      participants: rebindTeamPartnerIdentity(
        tournament.participants.map((p) =>
          p.id === guestSeatId
            ? {
                ...p,
                id: user.id,
                userId: user.id,
                nickname: user.nickname,
                equippedAvatar: user.equippedAvatar,
              }
            : p,
        ),
        guestSeatId,
        user.id,
      ),
    }).then((saved) => {
      if (saved) return refreshFinance();
    });
    setLinkingId(null);
  };

  const removePlayerFromTournament = (playerId: string) => {
    const player = tournament.participants.find((p) => p.id === playerId);
    if (!player) return;
    if (!window.confirm(removeTournamentPlayerConfirm(player.nickname, tournament.title))) return;
    const payerId = player.userId ?? player.id;
    void purgePlayerCharges(tournament.id, payerId).then((ok) => {
      if (!ok) return;
      void updateTournament(tournament.id, {
        participants: alignBustOutPlaces(
          removeSeatKeepingTeams(tournament.participants, playerId, tournament.id),
          tournament,
        ),
      });
    });
  };

  const movePlace = (playerId: string, direction: -1 | 1) => {
    const idx = placedOrdered.findIndex((p) => p.id === playerId);
    const neighbor = placedOrdered[idx + direction];
    if (idx < 0 || !neighbor) return;
    updateTournament(tournament.id, {
      participants: swapParticipantPlaces(
        tournament.participants,
        playerId,
        neighbor.id,
        tournament.guarantee,
        tournament.resultsEntered === true,
      ),
    });
  };

  const setPlayerComment = (playerId: string, nickname: string, current?: string) => {
    const next = window.prompt(`Комментарий к игроку ${nickname}`, current ?? '');
    if (next === null) return;
    updateTournament(tournament.id, {
      participants: tournament.participants.map((p) =>
        p.id === playerId ? { ...p, comment: next.trim() } : p,
      ),
    });
  };

  const setDealerComment = (entry: PersonnelEntry) => {
    const next = window.prompt(`Комментарий к дилеру ${entry.data.name}`, entry.data.comment ?? '');
    if (next === null) return;
    if (next.trim().length > 1000) { window.alert('Комментарий: не более 1000 символов'); return; }
    void personnelCommand({ tournamentId: tournament.id, action: 'comment', entryId: entry.id,
      values: { comment: next, revision: roster!.revision } });
  };

  const adjustNonPlayingDealerHours = async (entry: PersonnelEntry, deltaHours: number) => {
    if (await personnelCommand({ tournamentId: tournament.id, action: 'adjust', entryId: entry.id,
      values: { delta: deltaHours * 60 } })) flashHours(entry.id, deltaHours);
  };

  const addNonPlayingDealer = async () => {
    const name = dealerName.trim();
    const hoursRaw = Number(dealerHours.replace(',', '.'));
    const minutes = Math.round(hoursRaw * 60);
    if (!name || name.length > 200 || !Number.isFinite(minutes) || minutes <= 0 || minutes > 600000) {
      window.alert('Укажите имя (до 200 символов) и часы от 1 минуты до 10 000 часов');
      return;
    }
    if (await personnelCommand({ tournamentId: tournament.id, action: 'add_dealer', values: { name, minutes } })) {
      setDealerName('');
      setDealerHours('');
    }
  };

  const parsedClock = tournament.isClosed ? parseCommentClocks(tournament.adminSecretComment ?? '') : {};
  const shownClock = {
    start: tournament.isClosed ? (tournament.playedStart || parsedClock.start || '') : clockStart,
    end: tournament.isClosed ? (tournament.playedEnd || parsedClock.end || '') : clockEnd,
  };

  const archiveNonPlayingDealer = (entry: PersonnelEntry) => {
    const reason = window.prompt(`Убрать ${entry.data.name} из активного списка? Часы и история сохранятся в архиве. Укажите причину:`, '');
    if (reason === null) return;
    if (!reason.trim() || reason.trim().length > 1000) { window.alert('Причина: от 1 до 1000 символов'); return; }
    void personnelCommand({ tournamentId: tournament.id, action: 'archive', entryId: entry.id, values: { reason } });
  };

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
      <div className="flex-shrink-0 px-3 pt-2 pb-2 space-y-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/admin/finance')}
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
            style={{
              background: 'rgba(28,20,16,0.78)',
              border: '1px solid rgba(217,153,98,0.28)',
            }}
            aria-label="Назад"
          >
            <ArrowLeft size={20} strokeWidth={2.2} style={{ color: '#D99962' }} />
          </button>
          {searchOpen || query.trim() ? (
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onBlur={() => {
                if (!query.trim()) setSearchOpen(false);
              }}
              placeholder="Поиск…"
              className="flex-1 min-w-0 h-10 rounded-xl px-3 text-[13px] text-white outline-none"
              style={{
                background: '#231A16',
                border: '1px solid rgba(217,153,98,0.35)',
              }}
            />
          ) : (
            <>
              <h1 className="flex-1 min-w-0 text-[12px] font-800 tracking-[0.14em] text-white uppercase truncate">
                Касса турнира
              </h1>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                style={{
                  background: 'rgba(28,20,16,0.78)',
                  border: '1px solid rgba(217,153,98,0.28)',
                }}
                aria-label="Поиск"
              >
                <Search size={18} strokeWidth={2.2} style={{ color: '#D99962' }} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => navigate(`/admin/tournaments/${tournament.id}`)}
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
            style={{
              background: 'rgba(28,20,16,0.78)',
              border: '1px solid rgba(217,153,98,0.28)',
            }}
            aria-label="Редактор турнира"
          >
            <Pencil size={18} strokeWidth={2.2} style={{ color: '#D99962' }} />
          </button>
        </div>

        <div className="flex items-center gap-3 min-w-0 px-1">
          <h2 className="text-[13px] font-600 uppercase tracking-wide truncate" style={{ color: '#D99962' }}>
            {tournament.title}
          </h2>
          {markFor(tournament.id) === 'main' ? <TimerRunningBadge /> : null}
          {markFor(tournament.id) === 'side' ? <TimerRunningBadge separate /> : null}
        </div>

        <p
          className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-1 text-[12px] font-700 tabular-nums"
          style={{ color: '#A39B98' }}
        >
          <span>
            В игре <span className="text-white">{summary.remaining}</span> / {summary.field}
          </span>
          {teamEvent ? (
            <span style={{ color: teamFinal ? '#F2D8A7' : undefined }}>
              Команд <span className="text-white">{teamsLeft}</span>
              {teamFinal ? ' · финалка' : ''}
            </span>
          ) : null}
          <span>
            Ребай <span className="text-white">{summary.rebuyPeople}</span>
            {summary.rebuyTotal > summary.rebuyPeople ? ` (${summary.rebuyTotal} шт.)` : ''}
          </span>
          {allowsAddon || summary.addonTotal > 0 ? (
            <span>
              Аддон <span className="text-white">{summary.addonPeople}</span>
              {summary.addonTotal > summary.addonPeople ? ` (${summary.addonTotal} шт.)` : ''}
            </span>
          ) : null}
        </p>
        <p className="px-1 -mt-1 text-[12px] font-700" style={{ color: '#f87171' }}>
          неоплаченные: <span className="text-white tabular-nums">{summary.unpaidPeople}</span>
        </p>

        {linkingPlayer ? (
          <div>
            <p className="px-1 pb-1 text-[11px] font-600" style={{ color: '#A39B98' }}>
              Привязать «{linkingPlayer.nickname}» к пользователю
            </p>
            <TournamentPlayerPicker
              open
              users={pickerUsers}
              linkingNickname={linkingPlayer.nickname}
              onPickUser={(user) => bindGuestToUser(linkingPlayer.id, user.id)}
            />
          </div>
        ) : null}

        {tournament.isClosed ? (
          <div
            className="w-full py-3.5 rounded-xl text-center text-[13px] font-800 tracking-wide"
            style={{
              background: 'rgba(81,79,76,0.85)',
              color: 'rgba(255,255,255,0.7)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            ТУРНИР ЗАКРЫТ
          </div>
        ) : (
          <button
            type="button"
            aria-disabled={closeBlocked}
            onClick={() => void closeTournament()}
            className={`w-full py-3.5 rounded-xl text-[14px] font-800 tracking-wide transition-transform ${
              closeBlocked ? 'opacity-40 cursor-not-allowed' : 'active:scale-[0.98]'
            }`}
            style={{
              background: 'linear-gradient(to right, #7f1d1d, #ef4444)',
              color: '#fff',
              boxShadow: closeBlocked ? 'none' : '0 0 18px rgba(239,68,68,0.28)',
            }}
          >
            ЗАКРЫТЬ ТУРНИР
          </button>
        )}
      </div>

      <div
        ref={resultsRef}
        className="flex-1 scrollable px-4"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}
      >
        {!tournament.rosterLoaded && tournament.participants.length === 0 ? (
          <p className="text-center text-[13px] pt-12" style={{ color: '#6B6360' }}>
            Загрузка участников…
          </p>
        ) : filtered.length === 0 ? (
          <p className="text-center text-[13px] pt-12" style={{ color: '#6B6360' }}>
            {tournament.participants.length === 0
              ? 'Участников нет'
              : field.length === 0
                ? 'Никто не отмечен как пришедший в лобби'
                : 'Никого не найдено'}
          </p>
        ) : (
          <div className="space-y-3">
            {filtered.map((player) => {
              const unboundGuest = isUnboundGuestSeat(player);
              const unpaid = unpaidForPlayer(tournament.id, player.id);
              const unpaidTotal = unpaidTotalForPlayer(tournament.id, player.id);
              const playerLedger = transactions.filter(
                (tx) => tx.tournamentId === tournament.id && tx.userId === player.id,
              );
              const plates = playerLedger
                .filter((tx) => tx.type === 'buy-in' || tx.type === 'rebuy' || tx.type === 'addon' || tx.type === 'ticket')
                .sort(chargeOrder);
              const hasLocalDebt = unpaid.length > 0;
              const hasDebt = hasGlobalUnpaidDebt(transactions, player.id);
              const eliminated = typeof player.place === 'number';
              const placedIdx = placedOrdered.findIndex((p) => p.id === player.id);
              const canMoveUp = eliminated && placedIdx > 0;
              const canMoveDown = eliminated && placedIdx >= 0 && placedIdx < placedOrdered.length - 1;
              const email = unboundGuest ? undefined : playerEmail(player.id, player.nickname);
              const partner = teamEvent
                ? findTeamPartner(tournament.participants, player, tournament.id)
                : undefined;
              const partnerOut = Boolean(partner && typeof partner.place === 'number' && partner.place >= 1);

              return (
                <div
                  key={player.id}
                  className="rounded-2xl p-4 space-y-3"
                  style={{
                    background: '#2A211D',
                    border: hasLocalDebt
                      ? '1px solid rgba(239,68,68,0.45)'
                      : '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  <div className={`space-y-3 ${eliminated ? 'opacity-50 grayscale' : ''}`}>
                  <div className="flex items-center gap-2.5">
                    <PlayerAvatar playerId={player.id} nickname={player.nickname} size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <PlayerNameLink
                          id={player.id}
                          nickname={player.nickname}
                          className="text-[14px] font-700 text-white truncate"
                        />
                        {hasDebt && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ background: '#ef4444', boxShadow: '0 0 8px #ef4444' }}
                            aria-label="Есть долг"
                          />
                        )}
                      </div>
                      {teamEvent ? (
                        <p className="truncate text-[11px] font-700" style={{ color: '#F2D8A7' }}>
                          {partner
                            ? `с ${partner.nickname}${partnerOut && !eliminated ? ' · вылетел' : ''}`
                            : 'один'}
                        </p>
                      ) : null}
                      {email ? (
                        <p className="text-[10px] text-[#8c8c88] truncate">{email}</p>
                      ) : unboundGuest ? (
                        <p className="text-[10px] truncate" style={{ color: '#D99962' }}>
                          Ник без аккаунта
                        </p>
                      ) : null}
                      {eliminated && (
                        <p className="text-[12px] font-800 mt-0.5" style={{ color: '#D99962' }}>
                          {player.place}-е место
                        </p>
                      )}
                      {knockoutAccounting && (
                        <p
                          className="flex items-center gap-1 text-[11px] font-700 mt-0.5"
                          style={{ color: '#F2D8A7' }}
                        >
                          <Crosshair size={12} strokeWidth={2.4} />
                          x {player.knockouts ?? 0}
                        </p>
                      )}
                      {player.comment?.trim() && (
                        <p className="text-[11px] mt-0.5 line-clamp-2" style={{ color: '#A39B98' }}>
                          {player.comment}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPlayerComment(player.id, player.nickname, player.comment)}
                      className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 appearance-none"
                      style={{
                        background: 'rgba(217,153,98,0.12)',
                        border: '1px solid rgba(217,153,98,0.35)',
                      }}
                      aria-label="Комментарий к игроку"
                    >
                      <MessageSquare size={16} style={{ color: '#D99962' }} />
                    </button>
                    {unboundGuest && (
                      <button
                        type="button"
                        onClick={() => {
                          setLinkingId(player.id);
                        }}
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 appearance-none"
                        style={{
                          background: 'rgba(217,153,98,0.12)',
                          border: '1px solid rgba(217,153,98,0.35)',
                        }}
                        aria-label="Привязать к пользователю"
                        title="Привязать к пользователю"
                      >
                        <Link2 size={16} style={{ color: '#D99962' }} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removePlayerFromTournament(player.id)}
                      className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 appearance-none"
                      style={{
                        background: 'rgba(239,68,68,0.12)',
                        border: '1px solid rgba(239,68,68,0.35)',
                      }}
                      aria-label="Удалить из турнира"
                    >
                      <X size={16} strokeWidth={2.4} style={{ color: '#f87171' }} />
                    </button>
                    {eliminated && (
                      <div className="flex flex-col shrink-0 -my-1">
                        <button
                          type="button"
                          disabled={!canMoveUp}
                          onClick={() => movePlace(player.id, -1)}
                          className="w-7 h-6 flex items-center justify-center disabled:opacity-25"
                          aria-label="Выше"
                        >
                          <ChevronUp size={16} style={{ color: '#D99962' }} />
                        </button>
                        <button
                          type="button"
                          disabled={!canMoveDown}
                          onClick={() => movePlace(player.id, 1)}
                          className="w-7 h-6 flex items-center justify-center disabled:opacity-25"
                          aria-label="Ниже"
                        >
                          <ChevronDown size={16} style={{ color: '#D99962' }} />
                        </button>
                      </div>
                    )}
                  </div>

                  {plates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {plates.map((tx) => {
                        const complimentary = isComplimentaryCharge(tx);
                        const label = tx.type === 'ticket' ? 'Вход' : TRANSACTION_TYPE_LABEL[tx.type];
                        return (
                          <TransactionChip
                            key={tx.id}
                            label={label}
                            paid={tx.status === 'paid' || tx.type === 'ticket'}
                            title={
                              complimentary
                                ? `${label} · билет · 0 ₽`
                                : `${label} · ${tx.amount.toLocaleString('ru-RU')} ₽ · ${TRANSACTION_STATUS_LABEL[tx.status]}`
                            }
                            voiding={isTransactionVoiding(tx.id)}
                            voidLabel={complimentary ? `Отменить билет (${label})` : `Отменить ${label}`}
                            onVoid={() => handleVoid(tx)}
                          />
                        );
                      })}
                    </div>
                  )}

                  <div className={`grid gap-1.5 ${allowsAddon ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {chargeActions.map(({ type, label }) => (
                      <FlatHit
                        key={type}
                        onClick={() => handleCharge(player.id, type)}
                        className="py-2 rounded-lg overflow-hidden text-[11px] font-700 flex items-center justify-center active:scale-95 transition-transform"
                        style={GOLD_HIT_STYLE}
                      >
                        {label}
                      </FlatHit>
                    ))}
                  </div>

                  {knockoutAccounting && !tournament.isClosed ? (
                    <FlatHit
                      onClick={() => setPlayerKnockouts(player.id)}
                      className="w-full py-2.5 rounded-xl text-[12px] font-800 flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                      style={GOLD_HIT_STYLE}
                    >
                      <Crosshair size={14} strokeWidth={2.4} />
                      {mysteryEvent ? 'Нокауты' : 'Баунти'}
                    </FlatHit>
                  ) : null}
                  {!eliminated && (
                    <button
                      type="button"
                      onClick={() => eliminatePlayer(player.id)}
                      className="w-full py-2.5 rounded-xl text-[12px] font-800 appearance-none active:scale-[0.98] transition-transform"
                      style={{
                        background: 'rgba(255,255,255,0.06)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        color: '#A39B98',
                      }}
                    >
                      Вылетел
                    </button>
                  )}
                  {eliminated && !tournament.isClosed && (
                    <FlatHit
                      onClick={() => void returnPlayerToGame(player.id)}
                      className="w-full py-2.5 rounded-xl text-[12px] font-800 flex items-center justify-center active:scale-[0.98] transition-transform"
                      style={TICKET_HIT_STYLE}
                    >
                      Вернулся в игру
                    </FlatHit>
                  )}

                  </div>

                  {tournament.isClosed ? (
                    <div
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-800"
                      style={{
                        background: 'rgba(244,63,94,0.12)',
                        border: '1px solid rgba(244,63,94,0.35)',
                        color: '#fb7185',
                      }}
                    >
                      <Gem size={14} className="text-rose-500" />
                      {typeof player.rubiesAwarded === 'number'
                        ? `+${player.rubiesAwarded.toLocaleString('ru-RU')}`
                        : 'Ожидается'}
                    </div>
                  ) : null}

                  {hasLocalDebt && unpaidTotal > 0 && (
                    <button
                      type="button"
                      onClick={() => setPayingId(player.id)}
                      className="w-full py-3 rounded-xl text-[13px] bg-red-900/80 border border-red-500/50 text-white font-bold active:scale-[0.98] transition-transform"
                    >
                      Оплатить долг · {unpaidTotal.toLocaleString('ru-RU')} ₽
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div
          className="mt-6 rounded-2xl p-4 space-y-3"
          style={{ background: '#2A211D', border: '1px solid rgba(217,153,98,0.22)' }}
        >
          <h3 className="text-[12px] font-700 uppercase tracking-[0.16em]" style={{ color: '#F2D8A7' }}>
            Дилер часы
          </h3>

          {nonPlayingDealers.length > 0 && (
            <div className="space-y-2">
              {nonPlayingDealers.map((entry) => {
                const row = entry.data;
                return (
                <div
                  key={entry.id}
                  className="flex items-center gap-2 rounded-xl px-3 py-2"
                  style={{ background: 'rgba(17,11,9,0.55)' }}
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-700 text-white truncate">{row.name}</p>
                    {row.loggedAt ? (
                      <p className="text-[10px] font-600 mt-0.5" style={{ color: '#8c8c88' }}>
                        {formatTxDateTime(row.loggedAt)}
                      </p>
                    ) : null}
                    {row.comment?.trim() ? (
                      <p className="text-[11px] mt-0.5 line-clamp-2" style={{ color: '#A39B98' }}>
                        {row.comment}
                      </p>
                    ) : null}
                  </div>
                  <FadingHoursDelta flash={hourFlash[entry.id]} />
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={personnelPending || row.hours * 60 + row.minutes <= 0}
                      onClick={() => void adjustNonPlayingDealerHours(entry, -0.5)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center"
                      aria-label="Минус полчаса"
                    >
                      <Minus size={13} style={{ color: '#A39B98' }} />
                    </button>
                    <p className="text-[12px] font-700 w-[4.5rem] text-center" style={{ color: '#D99962' }}>
                      {row.hours} ч {row.minutes} мин
                    </p>
                    <button
                      type="button"
                      disabled={personnelPending}
                      onClick={() => void adjustNonPlayingDealerHours(entry, 0.5)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center"
                      aria-label="Плюс полчаса"
                    >
                      <Plus size={13} style={{ color: '#D99962' }} />
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={personnelPending}
                    onClick={() => setDealerComment(entry)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      background: 'rgba(217,153,98,0.12)',
                      border: '1px solid rgba(217,153,98,0.35)',
                    }}
                    aria-label={`Комментарий к ${row.name}`}
                  >
                    <MessageSquare size={13} style={{ color: '#D99962' }} />
                  </button>
                  <button
                    type="button"
                    disabled={personnelPending}
                    onClick={() => archiveNonPlayingDealer(entry)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center"
                    aria-label={`Архивировать ${row.name}`}
                  >
                    <X size={14} style={{ color: '#A39B98' }} />
                  </button>
                </div>
              ); })}
            </div>
          )}

          <div className="flex gap-2">
            <input
              value={dealerName}
              disabled={personnelPending}
              maxLength={200}
              onChange={(e) => setDealerName(e.target.value)}
              placeholder="Имя"
              className="flex-1 min-w-0 h-11 rounded-xl px-3 text-[13px] text-white outline-none"
              style={{
                background: '#231A16',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            />
            <input
              value={dealerHours}
              disabled={personnelPending}
              onChange={(e) => setDealerHours(e.target.value)}
              placeholder="Часы"
              inputMode="decimal"
              className="w-20 h-11 rounded-xl px-3 text-[13px] text-white outline-none text-center"
              style={{
                background: '#231A16',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            />
            <button
              type="button"
              disabled={personnelPending}
              onClick={() => void addNonPlayingDealer()}
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: 'linear-gradient(to right, #8C4C27, #D99962)',
                color: '#0A0908',
              }}
              aria-label="Добавить дилера"
            >
              <Plus size={18} strokeWidth={2.6} />
            </button>
          </div>
          {archivedPersonnel.length > 0 ? (
            <details className="text-[12px] text-[#A39B98]">
              <summary className="cursor-pointer">Архив персонала ({archivedPersonnel.length})</summary>
              {archivedPersonnel.map((entry) => (
                <div key={entry.id} className="mt-2 break-words">
                  <p>{entry.data.name} · {entry.data.hours} ч {entry.data.minutes} мин · {formatTxDateTime(entry.archivedAt!)}</p>
                  <p>{entry.archiveReason}</p>
                </div>
              ))}
            </details>
          ) : null}
        </div>

        <div
          className="mt-6 rounded-2xl p-4 space-y-3"
          style={{ background: '#2A211D', border: '1px solid rgba(217,153,98,0.22)' }}
        >
          <h3 className="text-[12px] font-700 uppercase tracking-[0.16em]" style={{ color: '#F2D8A7' }}>
            Комментарии по турниру
          </h3>
          <textarea
            value={commentState.shown}
            onChange={(e) => handleCommentChange(e.target.value)}
            onFocus={handleCommentFocus}
            onBlur={handleCommentBlur}
            placeholder="Заметки для служебной информации…"
            rows={4}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className="w-full rounded-xl px-3 py-2.5 text-[13px] text-white outline-none resize-y whitespace-pre-wrap break-words"
            style={{
              background: '#231A16',
              border: '1px solid rgba(217,153,98,0.28)',
            }}
          />
        </div>

        <div
          className="mt-6 rounded-2xl p-4 space-y-2"
          style={{ background: '#2A211D', border: '1px solid rgba(217,153,98,0.22)' }}
        >
          <h3 className="text-[12px] font-700 uppercase tracking-[0.16em]" style={{ color: '#F2D8A7' }}>
            Прогнозы конца
          </h3>
          {(tournament.finishForecasts ?? []).length === 0 ? (
            <p className="text-[13px]" style={{ color: '#A39B98' }}>Снимков нет</p>
          ) : (
            <div className="space-y-1">
              {(tournament.finishForecasts ?? []).map((mark) => (
                <p key={mark.at} className="flex justify-between text-[13px] font-700 tabular-nums text-white">
                  <span style={{ color: '#A39B98' }}>{formatForecastMarkTime(mark.at)}</span>
                  <span>{mark.end}</span>
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <ClockField
            label="Начало"
            value={shownClock.start}
            readOnly={tournament.isClosed}
            onChange={setClockStart}
            onCommit={(value) => void savePlayedClock(tournament.id, value, clockEnd)}
          />
          <ClockField
            label="Конец"
            value={shownClock.end}
            readOnly={tournament.isClosed}
            onChange={setClockEnd}
            onCommit={(value) => void savePlayedClock(tournament.id, clockStart, value)}
          />
        </div>
      </div>

      <DebtPaymentModal
        open={Boolean(payingId)}
        nickname={payingPlayer?.nickname ?? ''}
        transactions={payingUnpaid}
        busy={paying}
        onClose={() => setPayingId(null)}
        onPay={(ids) => void paySelectedDebt(ids)}
        onComp={(ids) => void compSelectedDebt(ids)}
      />
    </div>
  );
}
