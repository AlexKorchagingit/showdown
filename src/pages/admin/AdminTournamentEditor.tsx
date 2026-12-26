import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Calendar, Check, Clock, Crown, Eye, EyeOff, ImagePlus, Link2, Star, Timer, Trash2, UserPlus, Users, Wallet, X,
} from 'lucide-react';
import { DEFAULT_TOTAL_SEATS, type Participant, type Tournament } from '../../types/tournament';
import { useTournaments } from '../../context/TournamentContext';
import { useFinance } from '../../context/FinanceContext';
import { useUser } from '../../context/UserContext';
import { ScreenLoading } from '../../components/ScreenLoading';
import { FetchErrorCard } from '../../components/FetchErrorCard';
import { isFinished as hasFinished, sortByRating } from '../../lib/tournamentStatus';
import { EditableText } from '../../components/admin/EditableText';
import { FeatureListEditor } from '../../components/admin/FeatureListEditor';
import { StackFeatureFields } from '../../components/admin/StackFeatureFields';
import { FormatSelect } from '../../components/admin/FormatSelect';
import {
  eventFormatOf,
  isFreerollEvent,
  withFinalFormatFeature,
  withoutFinalFormatFeature,
  FINAL_FORMAT_FEATURE,
} from '../../lib/eventFormat';
import {
  assignRandomBosses,
  bossPlayers,
  bossQuota,
  clearBossFlag,
  isBossEvent,
  toggleBossFlag,
} from '../../lib/bossFormat';
import { loneArrivalCharge } from '../../lib/arrivalCharge';
import { BlindStructurePicker } from '../../components/admin/BlindStructurePicker';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { TOURNAMENT_ART_FADE } from '../../lib/tournamentArt';
import { TournamentArtImage } from '../../components/TournamentArtImage';
import { fileToTournamentImageUrl } from '../../lib/tournamentPhoto';
import { useBindPokerTimer } from '../../hooks/useBindPokerTimer';
import { TimerRoleModal } from '../../components/admin/TimerRoleModal';
import { seasonPointsByUserId, withClubSeasonRating, clubUserIdSet, countOccupiedLobbySeats } from '../../lib/clubRating';
import { splitLobbyQueue } from '../../lib/lobbyQueue';
import { CopyTournamentModal } from '../../components/admin/CopyTournamentModal';
import { DeleteTournamentModal } from '../../components/admin/DeleteTournamentModal';
import {
  AddTournamentPlayerButton,
  TournamentPlayerPicker,
} from '../../components/admin/TournamentPlayerPicker';
import {
  GUEST_NICKNAME_MAX,
  guestParticipantId,
  guestSeatKey,
  isUnboundGuestSeat,
  ledgerChargeId,
  normalizeGuestNickname,
} from '../../lib/guestPlayer';
import { participantRowId, sanitizeParticipantUserId, type MappedUser } from '../../lib/supabaseMap';
import { isSquadScoreEvent } from '../../lib/squadScores';
import { isFinalDrawEvent, withShuffledFinalDraw } from '../../lib/finalDraw';
import { FinalDrawBoard, FinalDrawNickLine } from '../../components/FinalDrawSeats';
import { saveSquadScores } from '../../lib/squadScoresApi';
import { SquadScoreBoard } from '../../components/SquadScoreBoard';
import { isArrivedPlayer } from '../../lib/tournamentArrival';
import {
  featuresWithStackDraft,
  isLegacyStartingStackLine,
  parseStackFeatureLine,
  stackDraftFromFeatures,
} from '../../lib/stackFeatures';
import { lobbyArrivedHitStyle, lobbyArrivedRowStyle, TMA_FILL } from '../../lib/tmaFill';
import { FlatHit } from '../../components/FlatHit';
import { alignBustOutPlaces } from '../../lib/bustOutPlaces';
import { removeTournamentPlayerConfirm } from '../../lib/removePlayerConfirm';
import {
  assignRandomTeamPairs,
  findTeamPartner,
  isTeamBattleEvent,
  rebindTeamPartnerIdentity,
  removeSeatKeepingTeams,
  setTeamPartner,
} from '../../lib/teamBattle';

const CARD_STYLE = {
  background: '#2A211D',
  border: '1px solid rgba(255,255,255,0.06)',
} as const;

const SECTION_TITLE = 'text-[12px] font-700 uppercase tracking-[0.2em]';

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
}

/* ── Hero with editable title, date, time and photo ─────────────────────── */
function EditableHero({
  tournament,
  photoOverride,
  photoBusy,
  onPatch,
  onPickPhoto,
}: {
  tournament: Tournament;
  photoOverride: string | null;
  photoBusy: boolean;
  onPatch: (patch: Partial<Tournament>) => void;
  onPickPhoto: () => void;
}) {
  const heroImage = photoOverride ?? tournament.imageUrl;

  return (
    <div
      className="relative overflow-hidden rounded-2xl mx-4 mt-2"
      style={{ minHeight: 180, background: '#1d0b07' }}
    >
      <div className="absolute inset-0 z-0 overflow-hidden bg-transparent border-0 shadow-none ring-0 outline-none">
        <TournamentArtImage
          src={heroImage}
          tournamentId={tournament.id}
          custom={photoOverride !== null ? true : undefined}
        />
        <div
          className="absolute inset-0 pointer-events-none border-0 shadow-none ring-0"
          style={TOURNAMENT_ART_FADE}
        />
      </div>

      {/* Photo edit button */}
      <button
        type="button"
        onClick={onPickPhoto}
        disabled={photoBusy}
        aria-label="Изменить фото"
        className="absolute top-4 right-4 z-30 w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition-transform disabled:opacity-60"
        style={{
          background: 'rgba(28,20,16,0.85)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          border: '1px solid rgba(217,153,98,0.4)',
        }}
      >
        <ImagePlus size={18} strokeWidth={2.2} style={{ color: '#D99962' }} />
      </button>

      <div className="relative z-20 px-6 pt-16 pb-5" style={{ width: '82%' }}>
        <p className={`${SECTION_TITLE} mb-2`} style={{ color: '#D99962' }}>
          Лобби турнира
        </p>

        <EditableText
          value={tournament.title}
          onSave={(v) => onPatch({ title: v.toUpperCase() })}
          maxLength={40}
          placeholder="Название турнира"
          className="mb-2"
          pencilSize={16}
          renderValue={(v) => (
            <h1
              className="text-2xl font-black text-white uppercase leading-tight"
              style={{ letterSpacing: '0.04em' }}
            >
              {v || 'Без названия'}
            </h1>
          )}
        />

        <div className="space-y-1.5">
          <EditableText
            value={tournament.startDate}
            onSave={(v) => onPatch({ startDate: v })}
            type="date"
            renderValue={(v) => (
              <span
                className="flex items-center gap-2 text-[12px]"
                style={{ color: 'rgba(255,255,255,0.85)' }}
              >
                <Calendar size={12} style={{ color: '#c8a38e' }} />
                <span className="capitalize">{formatDate(v)}</span>
              </span>
            )}
          />

          <EditableText
            value={tournament.startTime}
            onSave={(v) => onPatch({ startTime: v })}
            type="time"
            renderValue={(v) => (
              <span
                className="flex items-center gap-2 text-[12px]"
                style={{ color: 'rgba(255,255,255,0.85)' }}
              >
                <Clock size={12} style={{ color: '#c8a38e' }} />
                {v}
              </span>
            )}
          />
        </div>
      </div>
    </div>
  );
}

/* ── Participants editor ───────────────────────────────────────────────── */
function ParticipantsEditor({
  participants,
  totalSeats,
  clubUsers,
  tournamentId,
  teamBattle,
  bossEvent,
  finalDraw,
  pairingEnabled,
  pairingPlayerId,
  addOpen,
  linkingNickname,
  pickerUsers,
  onToggleAdd,
  onPickUser,
  onAddGuestNick,
  onToggleArrived,
  onToggleStackBoost,
  onBoostAllArrived,
  onBindGuest,
  onRemove,
  onDistributeTeams,
  distributeNote,
  onAssignBosses,
  onToggleBoss,
  onClearBoss,
  onStartPairing,
  onPickPartner,
  onClearPartner,
  onShuffleDraw,
  shufflingDraw = false,
}: {
  participants: Participant[];
  totalSeats: number;
  clubUsers: MappedUser[];
  tournamentId: string;
  teamBattle: boolean;
  bossEvent: boolean;
  finalDraw: boolean;
  pairingEnabled: boolean;
  pairingPlayerId: string | null;
  addOpen: boolean;
  linkingNickname?: string;
  pickerUsers: MappedUser[];
  onToggleAdd: () => void;
  onPickUser: (user: MappedUser) => void;
  onAddGuestNick: (nickname: string) => void;
  onToggleArrived: (id: string) => void;
  onToggleStackBoost: (id: string) => void;
  onBoostAllArrived: () => void;
  onBindGuest: (id: string) => void;
  onRemove: (id: string) => void;
  onDistributeTeams: () => void;
  distributeNote: string | null;
  onAssignBosses: () => void;
  onToggleBoss: (id: string) => void;
  onClearBoss: (id: string) => void;
  onStartPairing: (id: string) => void;
  onPickPartner: (playerId: string, partnerId: string) => void;
  onClearPartner: (playerId: string) => void;
  onShuffleDraw?: () => void;
  shufflingDraw?: boolean;
}) {
  const { tournaments } = useTournaments();
  const seasonById = seasonPointsByUserId(clubUsers, tournaments);
  const withSeason = (player: Participant) => withClubSeasonRating(player, seasonById);
  const queueSplit = splitLobbyQueue(participants, pairingEnabled ? totalSeats : participants.length);
  const byNickname = <T extends { nickname: string }>(rows: T[]) =>
    [...rows].sort((a, b) => a.nickname.localeCompare(b.nickname, 'ru', { sensitivity: 'base' }));
  const fieldByRating = sortByRating(queueSplit.field.map(withSeason));
  const finalTableIds = new Set(fieldByRating.slice(0, 9).map((player) => player.id));
  const displayRows = [
    ...byNickname(fieldByRating).map((player, index) => ({
      player,
      queued: false,
      seatIndex: index,
      finalTable: finalTableIds.has(player.id),
    })),
    ...byNickname(queueSplit.queue.map(withSeason)).map((player, index) => ({
      player,
      queued: true,
      seatIndex: index,
      finalTable: false,
    })),
  ];
  const emailById = new Map(clubUsers.map((user) => [user.id, user.email]));
  const pairingPlayer = pairingPlayerId
    ? participants.find((player) => player.id === pairingPlayerId)
    : undefined;
  const arrivedOthers = pairingPlayer
    ? participants.filter((player) => player.id !== pairingPlayer.id && isArrivedPlayer(player))
    : [];
  const partnerChoices = arrivedOthers.filter(
    (player) => !findTeamPartner(participants, player, tournamentId),
  );
  const bosses = bossPlayers(participants);
  const arrivedCount = participants.filter(isArrivedPlayer).length;
  const neededBosses = bossQuota(arrivedCount);

  return (
    <div className="rounded-2xl overflow-hidden" style={CARD_STYLE}>
      <div className="px-5 pt-4 pb-3 space-y-3">
        <AddTournamentPlayerButton
          label={linkingNickname ? `Привязать «${linkingNickname}»` : '+ Добавить игрока'}
          onClick={onToggleAdd}
        />
        <TournamentPlayerPicker
          open={addOpen}
          users={pickerUsers}
          linkingNickname={linkingNickname}
          onPickUser={onPickUser}
          onAddGuestNick={linkingNickname ? undefined : onAddGuestNick}
        />
        {bossEvent ? (
          <button
            type="button"
            onClick={onAssignBosses}
            className="w-full rounded-xl px-3 py-2.5 text-[12px] font-800 active:scale-[0.98]"
            style={{
              background: 'rgba(239,68,68,0.14)',
              border: '1px solid rgba(239,68,68,0.45)',
              color: '#fecaca',
            }}
          >
            Добить BOSS-ов случайно
            <span className="ml-2 font-600 opacity-80">
              ({bosses.length}/{neededBosses}, от 2 · дальше 2 на 9)
            </span>
          </button>
        ) : null}
        {bossEvent ? (
          <p className="text-[11px] font-600 leading-snug px-0.5" style={{ color: '#A39B98' }}>
            Корона у игрока — выбрать или снять BOSS вручную
          </p>
        ) : null}
        {teamBattle && pairingEnabled ? (
          <button
            type="button"
            onClick={onDistributeTeams}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[14px] font-700 active:scale-[0.98] transition-transform"
            style={{
              background: 'rgba(217,153,98,0.12)',
              border: '1px solid rgba(217,153,98,0.4)',
              color: '#F2D8A7',
            }}
          >
            <Users size={16} strokeWidth={2.4} />
            <span className="flex flex-col items-center leading-tight">
              <span>Распределить команды</span>
              {distributeNote ? (
                <span className="text-[11px] font-700" style={{ color: '#86efac' }}>
                  {distributeNote}
                </span>
              ) : null}
            </span>
          </button>
        ) : null}
      </div>

      <div
        className="px-3 py-3"
        style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}
      >
        <h3 className={SECTION_TITLE} style={{ color: '#F2D8A7' }}>
          Участники ({participants.length}/{totalSeats})
        </h3>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="text-[11px] font-600 leading-snug" style={{ color: '#8ED0C4' }}>
            Слайдер справа от галки — +50% к стартовому стеку
          </p>
          {arrivedCount > 0 ? (
            <button
              type="button"
              onClick={onBoostAllArrived}
              className="shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-800 uppercase tracking-[0.06em] active:scale-95"
              style={{
                background: 'rgba(217,153,98,0.16)',
                border: '1px solid rgba(217,153,98,0.4)',
                color: '#D99962',
              }}
            >
              Всем +50%
            </button>
          ) : null}
        </div>
      </div>

      {finalDraw ? (
        <div className="px-5 pb-4">
          <FinalDrawBoard
            players={participants}
            canShuffle={Boolean(onShuffleDraw)}
            shuffling={shufflingDraw}
            onShuffle={onShuffleDraw}
          />
        </div>
      ) : null}

      {bossEvent && bosses.length > 0 ? (
        <div className="px-3 pb-3 space-y-2">
          <p className="px-2 text-[10px] font-700 uppercase tracking-[0.15em]" style={{ color: '#f87171' }}>
            BOSS ({bosses.length})
          </p>
          {bosses.map((p) => {
            const uid = sanitizeParticipantUserId(p.userId ?? p.id);
            const email = ((uid && emailById.get(uid)) || '').trim();
            return (
              <div
                key={`boss-${p.id}`}
                className="tma-opaque flex items-center gap-2 pl-2.5 pr-1.5 py-2.5 overflow-hidden rounded-xl"
                style={lobbyArrivedRowStyle({
                  idx: 0,
                  arrived: isArrivedPlayer(p),
                  pairingThis: false,
                  isBoss: true,
                })}
              >
                <PlayerAvatar playerId={p.id} nickname={p.nickname} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-700 truncate text-white">{p.nickname}</p>
                  {email ? (
                    <p className="text-[11px] text-white/70 truncate">{email}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => onClearBoss(p.id)}
                  aria-label={`Убрать ${p.nickname} из BOSS`}
                  className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center"
                  style={{
                    background: 'rgba(239,68,68,0.14)',
                    border: '1px solid rgba(239,68,68,0.4)',
                  }}
                >
                  <X size={14} strokeWidth={2.4} style={{ color: '#f87171' }} />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}

      {displayRows.length === 0 ? (
        <p className="px-5 py-4 text-[13px] font-500" style={{ color: '#6B6360' }}>
          Участники не добавлены
        </p>
      ) : (
        <div>
          {displayRows.map(({ player: p, queued, seatIndex, finalTable }) => {
            const idx = queued ? seatIndex : seatIndex;
            const isFinalTable = finalTable;
            const arrived = isArrivedPlayer(p);
            const unboundGuest = isUnboundGuestSeat(p);
            const uid = sanitizeParticipantUserId(p.userId ?? p.id);
            const email = unboundGuest ? '' : ((uid && emailById.get(uid)) || '').trim();
            const partner = teamBattle ? findTeamPartner(participants, p, tournamentId) : undefined;
            const pairingThis = pairingPlayerId === p.id;

            return (
              <div key={p.id}>
              {queued && seatIndex === 0 ? (
                <div
                  className="px-5 pt-3 pb-1 text-[10px] font-700 uppercase tracking-[0.15em]"
                  style={{ color: '#D99962', borderTop: '1px solid rgba(255,255,255,0.06)' }}
                >
                  Очередь
                </div>
              ) : null}
              <div
                className="tma-opaque flex items-center gap-2 pl-2.5 pr-1.5 py-2.5 overflow-hidden"
                style={lobbyArrivedRowStyle({
                  idx,
                  arrived,
                  pairingThis,
                  isBoss: bossEvent && p.isBoss === true,
                })}
              >
                <FlatHit
                  onClick={() => onToggleArrived(p.id)}
                  aria-pressed={arrived}
                  aria-label={arrived ? `Снять отметку: ${p.nickname} пришёл` : `Отметить: ${p.nickname} пришёл`}
                  className="w-8 h-8 rounded-lg overflow-hidden flex items-center justify-center shrink-0 active:scale-95"
                  style={lobbyArrivedHitStyle(arrived)}
                >
                  <Check
                    size={16}
                    strokeWidth={2.8}
                    style={{ color: arrived ? TMA_FILL.arrivedBar : TMA_FILL.checkIdle }}
                  />
                </FlatHit>

                <FlatHit
                  onClick={() => onToggleStackBoost(p.id)}
                  aria-pressed={p.stackBoost === true}
                  aria-label={
                    p.stackBoost
                      ? `Убрать повышенный стек: ${p.nickname}`
                      : `Повышенный стек: ${p.nickname}`
                  }
                  className="relative h-9 w-5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: p.stackBoost ? '#D99962' : 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(142,208,196,0.55)',
                  }}
                >
                  <span
                    className="pointer-events-none absolute left-0.5 h-3.5 w-3.5 rounded-full transition-[top] duration-150"
                    style={{
                      background: '#F4F1EC',
                      top: p.stackBoost ? 2 : 18,
                      boxShadow: '0 1px 2px rgba(0,0,0,0.35)',
                    }}
                  />
                </FlatHit>

                <span
                  className="text-[11px] font-700 w-4 text-right shrink-0"
                  style={{ color: isFinalTable ? '#D99962' : '#ffffff' }}
                >
                  {queued ? '—' : idx + 1}
                </span>

                <PlayerAvatar playerId={p.id} nickname={p.nickname} size="sm" />

                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-600 truncate text-white">{p.nickname}</p>
                  {queued ? (
                    <p className="text-[11px] truncate" style={{ color: '#F2D8A7' }}>
                      В очереди
                    </p>
                  ) : null}
                  <FinalDrawNickLine enabled={finalDraw} box={p.drawBox} />
                  {email ? (
                    <p className="text-[11px] text-white/80 truncate">{email}</p>
                  ) : unboundGuest ? (
                    <p className="text-[11px] truncate" style={{ color: '#D99962' }}>
                      Ник без аккаунта
                    </p>
                  ) : null}
                  {partner ? (
                    <p className="text-[11px] mt-0.5 truncate" style={{ color: '#D99962' }}>
                      {partner.nickname}
                    </p>
                  ) : null}
                </div>

                {bossEvent ? (
                  <button
                    type="button"
                    onClick={() => onToggleBoss(p.id)}
                    disabled={!arrived && p.isBoss !== true}
                    aria-pressed={p.isBoss === true}
                    aria-label={
                      p.isBoss
                        ? `Убрать ${p.nickname} из BOSS`
                        : `Сделать ${p.nickname} BOSS`
                    }
                    title={
                      arrived || p.isBoss
                        ? p.isBoss
                          ? 'Снять BOSS'
                          : 'Назначить BOSS'
                        : 'Сначала отметьте, что игрок пришёл'
                    }
                    className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center active:scale-95 disabled:opacity-40"
                    style={{
                      background:
                        p.isBoss === true ? 'rgba(239,68,68,0.22)' : 'rgba(239,68,68,0.08)',
                      border: `1px solid ${
                        p.isBoss === true ? 'rgba(239,68,68,0.55)' : 'rgba(239,68,68,0.28)'
                      }`,
                    }}
                  >
                    <Crown
                      size={14}
                      strokeWidth={2.4}
                      style={{ color: p.isBoss === true ? '#f87171' : '#A39B98' }}
                    />
                  </button>
                ) : null}

                {teamBattle && pairingEnabled ? (
                  <button
                    type="button"
                    onClick={() => onStartPairing(p.id)}
                    disabled={!arrived}
                    aria-label={`Выбрать пару для ${p.nickname}`}
                    title={arrived ? 'Выбрать или сменить сокомандника' : 'Сначала отметьте, что игрок пришёл'}
                    className="shrink-0 h-7 px-2 rounded-lg flex items-center justify-center gap-1 active:scale-95 disabled:opacity-40"
                    style={{
                      background: pairingThis ? 'rgba(217,153,98,0.28)' : 'rgba(217,153,98,0.12)',
                      border: '1px solid rgba(217,153,98,0.35)',
                    }}
                  >
                    <UserPlus size={13} strokeWidth={2.4} style={{ color: '#D99962' }} />
                    <span className="text-[10px] font-800 uppercase tracking-[0.06em]" style={{ color: '#D99962' }}>
                      Пара
                    </span>
                  </button>
                ) : null}

                {unboundGuest ? (
                  <button
                    type="button"
                    onClick={() => onBindGuest(p.id)}
                    aria-label={`Привязать ${p.nickname} к пользователю`}
                    className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center active:scale-95"
                    style={{
                      background: 'rgba(217,153,98,0.12)',
                      border: '1px solid rgba(217,153,98,0.35)',
                    }}
                  >
                    <Link2 size={13} strokeWidth={2.4} style={{ color: '#D99962' }} />
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => onRemove(p.id)}
                  aria-label={`Удалить ${p.nickname}`}
                  className="ml-auto shrink-0 w-7 h-7 rounded-lg flex items-center justify-center active:scale-95 transition-transform"
                  style={{
                    background: 'rgba(239,68,68,0.12)',
                    border: '1px solid rgba(239,68,68,0.35)',
                  }}
                >
                  <X size={13} strokeWidth={2.6} style={{ color: '#f87171' }} />
                </button>
              </div>
              {pairingThis && pairingPlayer ? (
                <div
                  className="mx-5 mb-3 rounded-xl p-3 space-y-2"
                  style={{ background: '#231A16', border: '1px solid rgba(217,153,98,0.35)' }}
                >
                  <p className="text-[11px] font-600" style={{ color: '#A39B98' }}>
                    Пара для «{pairingPlayer.nickname}»
                  </p>
                  {pairingPlayer.teamPartnerId ? (
                    <button
                      type="button"
                      onClick={() => onClearPartner(pairingPlayer.id)}
                      className="w-full text-left px-3 py-2 rounded-lg text-[13px] font-600"
                      style={{ background: 'rgba(239,68,68,0.12)', color: '#f87171' }}
                    >
                      Без пары
                    </button>
                  ) : null}
                  {partnerChoices.length === 0 ? (
                    <p className="text-[12px] px-1" style={{ color: '#6B6360' }}>
                      {arrivedOthers.length === 0
                        ? 'Нет других игроков из кассы'
                        : 'Остальные уже в парах'}
                    </p>
                  ) : (
                    partnerChoices.map((candidate) => (
                      <button
                        key={candidate.id}
                        type="button"
                        onClick={() => onPickPartner(pairingPlayer.id, candidate.id)}
                        className="w-full text-left px-3 py-2 rounded-lg text-[13px] font-600 text-white"
                        style={{
                          background:
                            pairingPlayer.teamPartnerId === candidate.id
                              ? 'rgba(217,153,98,0.22)'
                              : 'rgba(255,255,255,0.04)',
                        }}
                      >
                        {candidate.nickname}
                      </button>
                    ))
                  )}
                </div>
              ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── Editor body ────────────────────────────────────────────────────────── */
function Editor({ tournament }: { tournament: Tournament }) {
  const navigate = useNavigate();
  const {
    tournaments,
    updateTournament,
    duplicateTournament,
    deleteTournament,
    refreshParticipants,
    unlockCopyOverlay,
  } = useTournaments();
  const { clubUsers } = useUser();
  const { transactions, addCharge, addTicket, voidTransaction, purgePlayerCharges, refreshFinance } = useFinance();
  const { openTimerForTournament } = useBindPokerTimer();
  const [timerChoiceOpen, setTimerChoiceOpen] = useState(false);
  const entryGuard = useRef(new Set<string>());
  /** Pending roster for BOSS taps while saves are in flight (avoids quota races). */
  const rosterRef = useRef(tournament.participants);
  useEffect(() => {
    rosterRef.current = tournament.participants;
  }, [tournament.participants]);

  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [pairingPlayerId, setPairingPlayerId] = useState<string | null>(null);
  const [distributeNote, setDistributeNote] = useState<string | null>(null);
  const [squadSaving, setSquadSaving] = useState(false);
  const [drawShuffling, setDrawShuffling] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isFinished = hasFinished(tournament);
  const squadEvent = isSquadScoreEvent(tournament);
  const teamBattle = isTeamBattleEvent(tournament) && !squadEvent;
  const occupiedSeats = tournament.participants.length;
  const copyPlayerCount = countOccupiedLobbySeats(
    tournament.participants,
    clubUserIdSet(clubUsers),
  );
  const takenIds = new Set(tournament.participants.map((p) => p.id));
  const takenNicks = new Set(tournament.participants.map((p) => p.nickname.toLowerCase()));
  const seatedUserIds = new Set(
    tournament.participants.flatMap((p) => {
      const uid = sanitizeParticipantUserId(p.userId ?? p.id);
      return uid ? [uid] : [];
    }),
  );
  const availablePlayers = clubUsers.filter(
    (user) => !takenIds.has(user.id) && !seatedUserIds.has(user.id) && !takenNicks.has(user.nickname.toLowerCase()),
  );
  const bindCandidates = clubUsers.filter(
    (user) => !takenIds.has(user.id) && !seatedUserIds.has(user.id),
  );
  const linkingPlayer = linkingId
    ? tournament.participants.find((p) => p.id === linkingId)
    : undefined;
  const pickerUsers = linkingId ? bindCandidates : availablePlayers;

  // Revoke the temporary object URL when it is replaced or the editor unmounts
  useEffect(() => {
    if (!photoPreview?.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(photoPreview);
  }, [photoPreview]);

  const patch = (p: Partial<Tournament>) => updateTournament(tournament.id, p);

  const shuffleDraw = () => {
    if (drawShuffling || !isFinalDrawEvent(tournament)) return;
    setDrawShuffling(true);
    void patch({
      participants: alignBustOutPlaces(withShuffledFinalDraw(tournament.participants), tournament),
    }).finally(() => setDrawShuffling(false));
  };

  const ensureArrivalEntry = (userId: string | null | undefined) => {
    const uid = ledgerChargeId(userId ?? '');
    if (!uid) return;
    const key = `${tournament.id}:${uid}`;
    if (entryGuard.current.has(key)) return;
    const hasEntry = transactions.some(
      (tx) =>
        tx.tournamentId === tournament.id &&
        tx.userId === uid &&
        !tx.voidedAt &&
        (tx.type === 'buy-in' || tx.type === 'ticket'),
    );
    if (hasEntry) return;
    entryGuard.current.add(key);
    if (isFreerollEvent(tournament)) addTicket(tournament.id, uid, 'Фриролл');
    else addCharge(tournament.id, uid, 'buy-in');
    window.setTimeout(() => entryGuard.current.delete(key), 5000);
  };

  const dropLoneArrivalEntry = (userId: string | null | undefined, reason: string) => {
    const charge = loneArrivalCharge(transactions, tournament, userId);
    if (charge) void voidTransaction(charge.id, reason);
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file || photoBusy) return;
    const preview = URL.createObjectURL(file);
    setPhotoPreview(preview);
    setPhotoBusy(true);
    void fileToTournamentImageUrl(file)
      .then((imageUrl) => patch({ imageUrl }))
      .catch((error: unknown) => {
        window.alert(error instanceof Error ? error.message : 'Не удалось сохранить фото');
      })
      .finally(() => {
        setPhotoPreview(null);
        setPhotoBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      });
  };

  const addParticipant = (id: string, nickname: string, options?: { guest?: boolean }) => {
    const guest = options?.guest === true;
    if (linkingId && !guest) {
      const guestSeat = tournament.participants.find((p) => p.id === linkingId);
      const user = clubUsers.find((row) => row.id === id);
      if (!guestSeat || !user) return;
      const rebound = tournament.participants.map((p) =>
        p.id === linkingId
          ? {
              ...p,
              id: user.id,
              userId: user.id,
              nickname: user.nickname,
              equippedAvatar: user.equippedAvatar,
            }
          : p,
      );
      const guestKey = guestSeatKey(guestSeat.id);
      const hadEntry = transactions.some(
        (tx) =>
          tx.tournamentId === tournament.id &&
          tx.userId === guestKey &&
          !tx.voidedAt &&
          (tx.type === 'buy-in' || tx.type === 'ticket'),
      );
      void patch({
        participants: rebindTeamPartnerIdentity(rebound, linkingId, user.id),
      }).then((saved) => {
        if (!saved) return;
        if (isArrivedPlayer(guestSeat) && !hadEntry) ensureArrivalEntry(user.id);
        return refreshFinance();
      });
      setLinkingId(null);
      setAddOpen(false);
      return;
    }
    if (
      tournament.participants.some(
        (p) =>
          p.id === id ||
          sanitizeParticipantUserId(p.userId ?? '') === id ||
          p.nickname.trim().toLowerCase() === nickname.trim().toLowerCase(),
      )
    ) {
      return;
    }
    const seasonById = seasonPointsByUserId(clubUsers, tournaments);
    // Bust-out places follow the cashier field size, so a late entry re-opens
    // the bottom place as soon as the new seat is checked in.
    const nextParticipants = alignBustOutPlaces(
      [
        ...tournament.participants,
        {
          id,
          nickname: nickname.trim(),
          rating: guest ? 0 : (seasonById.get(id) ?? 0),
          userId: guest ? null : id,
          arrived: false,
        },
      ],
      tournament,
    );
    void patch({ participants: nextParticipants });
    setAddOpen(false);
  };

  const addGuestByNickname = (raw: string) => {
    const nickname = normalizeGuestNickname(raw);
    if (!nickname) {
      window.alert(`Введите ник игрока (от 2 до ${GUEST_NICKNAME_MAX} символов)`);
      return;
    }
    const existingClub = clubUsers.find(
      (user) => user.nickname.trim().toLowerCase() === nickname.toLowerCase(),
    );
    if (existingClub) {
      addParticipant(existingClub.id, existingClub.nickname);
      return;
    }
    if (
      tournament.participants.some(
        (p) => p.nickname.trim().toLowerCase() === nickname.toLowerCase(),
      )
    ) {
      window.alert('Игрок с таким ником уже в турнире');
      return;
    }
    const id = guestParticipantId(
      nickname,
      tournament.participants.map((p) => p.id),
    );
    addParticipant(id, nickname, { guest: true });
  };

  const toggleArrived = (id: string) => {
    const source = rosterRef.current;
    const player = source.find((p) => p.id === id);
    if (!player) return;
    const arrived = isArrivedPlayer(player);
    if (arrived && typeof player.place === 'number') {
      window.alert('Нельзя снять отметку: игрок уже выбыл в кассе');
      return;
    }
    const toggled = source.map((p) => {
      if (p.id !== id) return p;
      return arrived ? { ...p, arrived: false, drawBox: undefined } : { ...p, arrived: true };
    });
    const next = alignBustOutPlaces(
      arrived ? setTeamPartner(toggled, id, null, tournament.id) : toggled,
      tournament,
    );
    rosterRef.current = next;
    void patch({ participants: next });
    if (arrived) dropLoneArrivalEntry(player.userId ?? player.id, 'Снята отметка «пришёл»');
    else ensureArrivalEntry(player.userId ?? player.id);
  };

  const boostAllArrived = () => {
    const next = tournament.participants.map((player) =>
      isArrivedPlayer(player) ? { ...player, stackBoost: true } : player,
    );
    void patch({ participants: next });
  };

  const toggleStackBoost = (id: string) => {
    const player = tournament.participants.find((p) => p.id === id);
    if (!player) return;
    void patch({
      participants: tournament.participants.map((p) =>
        p.id === id ? { ...p, stackBoost: p.stackBoost !== true } : p,
      ),
    });
  };

  const assignBosses = () => {
    const field = rosterRef.current;
    const arrived = field.filter(isArrivedPlayer).length;
    const quota = bossQuota(arrived);
    if (quota <= 0) {
      window.alert('Отметьте пришедших игроков, чтобы выбрать BOSS-ов');
      return;
    }
    const current = bossPlayers(field).length;
    if (current >= quota) {
      window.alert('Слоты BOSS уже заполнены. Уберите босса крестиком, затем нажмите снова.');
      return;
    }
    const next = assignRandomBosses(field);
    rosterRef.current = next;
    void patch({ participants: next });
  };

  const removeBoss = (id: string) => {
    const next = clearBossFlag(rosterRef.current, id);
    rosterRef.current = next;
    void patch({ participants: next });
  };

  const toggleBoss = (id: string) => {
    const result = toggleBossFlag(rosterRef.current, id);
    if (!result.ok) {
      if (result.reason === 'not-arrived') {
        window.alert('Сначала отметьте, что игрок пришёл');
      } else if (result.reason === 'quota-full') {
        window.alert('Слоты BOSS заполнены. Снимите корону у другого игрока или доберите поле.');
      }
      return;
    }
    rosterRef.current = result.participants;
    void patch({ participants: result.participants });
  };

  const removeParticipant = (id: string) => {
    const player = tournament.participants.find((p) => p.id === id);
    if (!player) return;
    if (!window.confirm(removeTournamentPlayerConfirm(player.nickname, tournament.title))) return;
    const payerId = player.userId ?? player.id;
    void purgePlayerCharges(tournament.id, payerId).then((ok) => {
      if (!ok) return;
      if (pairingPlayerId === id) setPairingPlayerId(null);
      patch({
        participants: alignBustOutPlaces(
          removeSeatKeepingTeams(tournament.participants, id, tournament.id),
          tournament,
        ),
      });
    });
  };

  const distributeTeams = () => {
    const arrived = tournament.participants.filter(isArrivedPlayer);
    if (arrived.length < 2) {
      window.alert('Отметьте в кассе хотя бы двух игроков');
      return;
    }
    const free = arrived.filter((player) => !player.teamPartnerId?.trim());
    if (free.length < 2) {
      setDistributeNote('Готово, уже распределено');
      return;
    }
    if (!window.confirm('Случайно распределить пары среди игроков без команды? У кого сокомандник уже стоит, тех не трогаем.')) {
      return;
    }
    void patch({
      participants: assignRandomTeamPairs(tournament.participants, tournament.id),
    });
    setDistributeNote('Готово, уже распределено');
  };

  const pickPartner = (playerId: string, partnerId: string) => {
    void patch({
      participants: setTeamPartner(tournament.participants, playerId, partnerId, tournament.id),
    });
    setPairingPlayerId(null);
  };

  const clearPartner = (playerId: string) => {
    void patch({
      participants: setTeamPartner(tournament.participants, playerId, null, tournament.id),
    });
    setPairingPlayerId(null);
  };

  const handleCopy = async (includeParticipants: boolean) => {
    if (copying) return;
    setCopying(true);
    const newId = await duplicateTournament(tournament.id, { includeParticipants });
    setCopying(false);
    if (!newId) return;
    setCopyOpen(false);
    navigate(`/admin/tournaments/${newId}`);
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    const ok = await deleteTournament(tournament.id);
    setDeleting(false);
    if (!ok) return;
    setDeleteOpen(false);
    navigate('/admin/tournaments');
  };

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
      <button
        type="button"
        onClick={() => navigate('/admin/tournaments')}
        className="absolute top-2 left-2 z-50 w-10 h-10 rounded-full flex items-center justify-center"
        style={{
          background: 'rgba(28,20,16,0.78)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          border: '1px solid rgba(217,153,98,0.28)',
        }}
      >
        <ArrowLeft size={20} strokeWidth={2.2} style={{ color: '#D99962' }} />
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFileChange(e.target.files?.[0]);
          e.currentTarget.value = '';
        }}
      />

      <div
        className="flex-1 scrollable"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}
      >
        <EditableHero
          tournament={tournament}
          photoOverride={photoPreview}
          photoBusy={photoBusy}
          onPatch={patch}
          onPickPhoto={() => {
            if (!photoBusy) fileInputRef.current?.click();
          }}
        />

        <div className="px-5 pt-4 space-y-5">
          {/* Seats — occupied is always derived from the participant list */}
          <div className="rounded-2xl p-4 space-y-3" style={CARD_STYLE}>
            <h3 className={SECTION_TITLE} style={{ color: '#F2D8A7' }}>
              Места
            </h3>
            <div className="flex items-center gap-4">
              <div className="flex-1">
                <p className="text-[11px] font-600 mb-1" style={{ color: '#A39B98' }}>
                  Всего
                </p>
                <EditableText
                  value={String(tournament.totalSeats)}
                  onSave={(v) => patch({ totalSeats: Number(v) || DEFAULT_TOTAL_SEATS })}
                  type="number"
                  renderValue={(v) => (
                    <span className="text-white font-800 text-[18px]">{v}</span>
                  )}
                />
              </div>
              <div className="flex-1">
                <p className="text-[11px] font-600 mb-1" style={{ color: '#A39B98' }}>
                  Занято
                </p>
                <span className="text-white font-800 text-[18px]">{occupiedSeats}</span>
                <p className="text-[10px] font-500 mt-0.5" style={{ color: '#6B6360' }}>
                  по списку участников
                </p>
              </div>
            </div>
          </div>

          {/* Guarantee */}
          <div className="relative rounded-2xl overflow-hidden">
            <div
              className="absolute inset-0 opacity-[0.12]"
              style={{ background: 'linear-gradient(to right, #D99962, #F2D8A7)' }}
            />
            <div
              className="relative flex items-center gap-4 px-5 py-4 rounded-2xl"
              style={{ border: '1px solid rgba(242,216,167,0.32)' }}
            >
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: 'linear-gradient(to right, #D99962, #F2D8A7)' }}
              >
                <Star size={20} fill="currentColor" style={{ color: '#0A0908' }} />
              </div>
              <div className="flex-1 min-w-0">
                <p
                  className="text-[11px] font-600 uppercase tracking-[0.12em] mb-0.5"
                  style={{ color: '#A39B98' }}
                >
                  Гарантия очков
                </p>
                <EditableText
                  value={String(tournament.guarantee)}
                  onSave={(v) => patch({ guarantee: Number(v) || 0 })}
                  type="number"
                  renderValue={(v) => (
                    <span className="text-white font-900 text-[24px] tracking-wide leading-tight">
                      {Number(v).toLocaleString('ru-RU')}
                    </span>
                  )}
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl p-4 space-y-4" style={CARD_STYLE}>
            <FormatSelect
              value={eventFormatOf(tournament)}
              disabled={isFinished}
              onChange={(format) => {
                if (eventFormatOf(tournament) === 'mystery' && format !== 'mystery') {
                  const confirmed = window.confirm(
                    'Вы действительно хотите изменить формат турнира? Все данные Mystery будут удалены.\n\nБудут удалены: набор конвертов и настройки, результаты вытягивания, история результатов Mystery, дополнительные очки Mystery, закрытие регистрации и настройки вытягивания.\n\nВосстановить эти данные будет нельзя. Касса, входы и ребаи сохранятся.',
                  );
                  if (!confirmed) return;
                }
                if (format === 'final') {
                  void patch({
                    features: withFinalFormatFeature(tournament.features),
                    eventFormat: 'regular',
                    isBounty: false,
                  });
                  return;
                }
                void patch({
                  features: withoutFinalFormatFeature(tournament.features),
                  eventFormat: format,
                  isBounty:
                    format === 'knockout' ||
                    (format === 'boss' && /bounty/i.test(tournament.title)),
                });
              }}
            />
            <BlindStructurePicker
              structureId={tournament.blindStructureId}
              structureName={tournament.blindStructure}
              onChange={(next) => patch(next)}
            />
            {!isFinished && (
              <button
                type="button"
                onClick={() => setTimerChoiceOpen(true)}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[14px] font-700 text-[#0A0908] active:scale-[0.98] transition-transform"
                style={{
                  background: 'linear-gradient(to right, #8C4C27, #D99962)',
                  boxShadow: '0 0 16px rgba(217,153,98,0.28)',
                }}
              >
                <Timer size={16} strokeWidth={2.4} />
                Запустить таймер
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate(`/admin/finance/tournaments/${tournament.id}`)}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[14px] font-700 active:scale-[0.98] transition-transform"
              style={{
                background: 'rgba(217,153,98,0.12)',
                border: '1px solid rgba(217,153,98,0.4)',
                color: '#F2D8A7',
              }}
            >
              <Wallet size={16} strokeWidth={2.4} />
              Касса турнира
            </button>
            {eventFormatOf(tournament) === 'mystery' ? (
              <button
                type="button"
                onClick={() => navigate(`/admin/tournaments/${tournament.id}/mystery`)}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[14px] font-700 active:scale-[0.98] transition-transform"
                style={{
                  background: 'rgba(217,153,98,0.12)',
                  border: '1px solid rgba(217,153,98,0.4)',
                  color: '#F2D8A7',
                }}
              >
                Конверты
              </button>
            ) : null}
          </div>

          {/* Info */}
          <div className="rounded-2xl p-5 space-y-5" style={CARD_STYLE}>
            <section>
              <h3 className={`${SECTION_TITLE} mb-3`} style={{ color: '#F2D8A7' }}>
                О турнире
              </h3>
              <EditableText
                value={tournament.about}
                onSave={(v) => patch({ about: v })}
                multiline
                rows={6}
                placeholder="Расскажите об этом турнире"
                renderValue={(v) => (
                  <p
                    className="text-[13px] font-400 leading-relaxed whitespace-pre-wrap break-words"
                    style={{ color: v ? '#A39B98' : '#6B6360' }}
                  >
                    {v || 'Описание не заполнено'}
                  </p>
                )}
              />
            </section>

            <div style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />

            <section>
              <h3 className={`${SECTION_TITLE} mb-3`} style={{ color: '#F2D8A7' }}>
                Особенности (пунктами)
              </h3>
              <div className="space-y-5">
                <StackFeatureFields
                  features={tournament.features}
                  fallbackStart={tournament.stackSize}
                  onChange={(features) => {
                    const starting = stackDraftFromFeatures(features).starting;
                    patch({
                      features,
                      ...(starting ? { stackSize: starting } : {}),
                    });
                  }}
                />
                <FeatureListEditor
                  features={tournament.features.filter(
                    (line) =>
                      line !== FINAL_FORMAT_FEATURE &&
                      !parseStackFeatureLine(line) &&
                      !isLegacyStartingStackLine(line),
                  )}
                  onChange={(features) => {
                    const next = featuresWithStackDraft(
                      features,
                      stackDraftFromFeatures(tournament.features, tournament.stackSize),
                    );
                    void patch({
                      features: tournament.features.includes(FINAL_FORMAT_FEATURE)
                        ? withFinalFormatFeature(next)
                        : next,
                    });
                  }}
                />
              </div>
            </section>

            <div style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />

            <section>
              <h3 className={`${SECTION_TITLE} mb-3`} style={{ color: '#F2D8A7' }}>
                Адрес
              </h3>
              <EditableText
                value={tournament.address}
                onSave={(v) => patch({ address: v })}
                placeholder="Адрес проведения"
                renderValue={(v) => (
                  <p className="text-[13px] font-400" style={{ color: '#A39B98' }}>
                    {v || 'Адрес не указан'}
                  </p>
                )}
              />
            </section>
          </div>

          <ParticipantsEditor
            participants={tournament.participants}
            totalSeats={tournament.totalSeats}
            clubUsers={clubUsers}
            tournamentId={tournament.id}
            teamBattle={teamBattle}
            bossEvent={isBossEvent(tournament)}
            finalDraw={isFinalDrawEvent(tournament)}
            pairingEnabled={!isFinished}
            pairingPlayerId={pairingPlayerId}
            addOpen={addOpen}
            linkingNickname={linkingPlayer?.nickname}
            pickerUsers={pickerUsers}
            onToggleAdd={() => {
              setAddOpen((open) => {
                const next = !open;
                if (!next) setLinkingId(null);
                return next;
              });
            }}
            onPickUser={(user) => addParticipant(user.id, user.nickname)}
            onAddGuestNick={addGuestByNickname}
            onToggleArrived={toggleArrived}
            onShuffleDraw={shuffleDraw}
            shufflingDraw={drawShuffling}
            onToggleStackBoost={toggleStackBoost}
            onBoostAllArrived={boostAllArrived}
            onBindGuest={(id) => {
              setLinkingId(id);
              setAddOpen(true);
            }}
            onRemove={removeParticipant}
            onDistributeTeams={distributeTeams}
            distributeNote={distributeNote}
            onAssignBosses={assignBosses}
            onToggleBoss={toggleBoss}
            onClearBoss={removeBoss}
            onStartPairing={(id) => setPairingPlayerId((current) => (current === id ? null : id))}
            onPickPartner={pickPartner}
            onClearPartner={clearPartner}
          />

          {squadEvent ? (
            <SquadScoreBoard
              key={tournament.participants
                .map((player) => `${player.id}:${player.squadNo ?? ''}:${player.squadPoints ?? ''}`)
                .join('|')}
              tournament={tournament}
              players={tournament.participants}
              editable
              saving={squadSaving}
              onSave={async (rows) => {
                setSquadSaving(true);
                try {
                  await saveSquadScores(
                    tournament.id,
                    rows.map((row) => ({
                      seat_id: participantRowId(tournament.id, row.id),
                      squad_no: row.squadNo,
                      squad_points: row.points,
                    })),
                  );
                  await refreshParticipants(tournament.id);
                } catch (error) {
                  window.alert(error instanceof Error ? error.message : 'Не удалось сохранить команды');
                } finally {
                  setSquadSaving(false);
                }
              }}
            />
          ) : null}

          <button
            type="button"
            onClick={() => setCopyOpen(true)}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-[15px] font-700 text-white bg-[#463129] active:scale-[0.98] transition-transform"
            style={{ border: '1px solid #D99962' }}
          >
            Скопировать турнир
          </button>

          <button
            type="button"
            onClick={() => {
              const hide = tournament.hidden !== true;
              const ok = window.confirm(
                hide
                  ? 'Скрыть турнир из списка игроков? Состав, касса и история сохранятся. Игроки не увидят его в текущих и прошедших.'
                  : 'Вернуть турнир в общий список игроков?',
              );
              if (!ok) return;
              void (async () => {
                const shown = await patch({ hidden: hide });
                // Copies keep overlay off while hidden; turning the night public restores it.
                if (shown && !hide && tournament.overlayPerHead === 0) {
                  void unlockCopyOverlay(tournament.id);
                }
              })();
            }}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-[15px] font-700 text-white active:scale-[0.98] transition-transform"
            style={{ background: '#463129', border: '1px solid #D99962' }}
          >
            {tournament.hidden ? <Eye size={16} strokeWidth={2.4} /> : <EyeOff size={16} strokeWidth={2.4} />}
            {tournament.hidden ? 'Показать турнир' : 'Скрыть турнир'}
          </button>

          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-[15px] font-700 text-white active:scale-[0.98] transition-transform"
            style={{ background: 'rgba(127,29,29,0.35)', border: '1px solid rgba(248,113,113,0.45)' }}
          >
            <Trash2 size={16} strokeWidth={2.4} />
            Удалить турнир
          </button>
        </div>
      </div>

      {timerChoiceOpen ? (
        <TimerRoleModal
          title="Таймер"
          body="Открыть как основной или дополнительный таймер?"
          primaryLabel="Основной"
          secondaryLabel="Дополнительный"
          onPrimary={() => {
            setTimerChoiceOpen(false);
            openTimerForTournament(tournament.id, 'main');
          }}
          onSecondary={() => {
            setTimerChoiceOpen(false);
            openTimerForTournament(tournament.id, 'side');
          }}
          onClose={() => setTimerChoiceOpen(false)}
        />
      ) : null}
      <CopyTournamentModal
        open={copyOpen}
        busy={copying}
        playerCount={copyPlayerCount}
        onClose={() => {
          if (!copying) setCopyOpen(false);
        }}
        onCopyWithPlayers={() => void handleCopy(true)}
        onCopyWithoutPlayers={() => void handleCopy(false)}
      />
      <DeleteTournamentModal
        open={deleteOpen}
        busy={deleting}
        closed={isFinished}
        title={tournament.title}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}

export function AdminTournamentEditor() {
  const { id } = useParams<{ id: string }>();
  const { tournaments, isLoading, loadError, fetchTournaments, refreshParticipants } = useTournaments();
  const tournament = tournaments.find((t) => t.id === id);

  useEffect(() => {
    // Wait until the tournament row exists — a hard reload otherwise drops the roster
    // when participants return before club_tournament_snapshot.
    // While this lobby stays open, pull other phones' checkmarks every few seconds.
    if (!id || !tournament) return;
    let closed = false;
    let current: Promise<boolean> | null = null;
    const pull = () => {
      if (closed || current || document.visibilityState === 'hidden') return;
      const request = refreshParticipants(id);
      current = request;
      void request.finally(() => {
        if (current === request) current = null;
      });
    };
    pull();
    const timer = window.setInterval(pull, 2_500);
    const onVisible = () => {
      if (document.visibilityState === 'visible') pull();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      closed = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, tournament?.id, refreshParticipants]);
  if (!tournament && isLoading) {
    return (
      <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
        <ScreenLoading label="Загрузка турнира…" />
      </div>
    );
  }
  if (!tournament && loadError) {
    return (
      <div className="absolute inset-0 z-40 flex flex-col bg-[#110b09]">
        <FetchErrorCard message={loadError} onRetry={() => void fetchTournaments()} />
      </div>
    );
  }
  if (!tournament) return <Navigate to="/admin/tournaments" replace />;

  return <Editor tournament={tournament} />;
}
