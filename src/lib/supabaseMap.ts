import type { ActionLog } from '../types/auditLog';
import type { Transaction, TransactionStatus, TransactionType } from '../types/finance';
import type { Participant, Tournament, TournamentDealer, TournamentStaffMember } from '../types/tournament';
import type { PendingNotification, UserData } from './userStorage';
import { avatarUrlForChar, DEFAULT_BG_ID, DEFAULT_CHARACTER_ID } from '../data/shopItems';
import { drawBoxFromRow, readSeatTag, writeSeatTag } from './finalDraw';
import { asset } from './assets';
import { hasAdminRole, isClubRole, type ClubRole } from './roles';
import { parseFinishForecasts } from './finishForecastLog';
import { clockFromStored } from './playedClock';

/** Postgres `users` row. */
export type UserRow = {
  role?: ClubRole;
  id: string;
  email: string;
  nickname: string;
  is_admin: boolean;
  ruby_balance: number;
  agreements_accepted_at: string | null;
  birth_date: string;
  slogan: string;
  owned_items: string[];
  equipped_char: string;
  equipped_bg: string;
  equipped_avatar: string[];
  pending_notifications: PendingNotification[];
};

/** Postgres `tournaments` row (participants live in their own table). */
export type TournamentRow = {
  id: string;
  title: string;
  image_url: string;
  address: string;
  start_date: string;
  start_time: string;
  total_seats: number;
  guarantee: number;
  overlay_base?: number | null;
  overlay_per_head?: number | null;
  played_start?: string | null;
  played_end?: string | null;
  finish_forecasts?: unknown;
  about: string;
  features: string[];
  late_reg_until: string;
  blind_structure: string;
  blind_structure_id: string | null;
  stack_size: number;
  level_duration: string;
  is_closed: boolean;
  is_bounty: boolean;
  event_format?: string | null;
  /** Admin-only tournaments stay out of the player-facing lists. */
  hidden?: boolean;
  results_entered: boolean;
  rubies_distributed: boolean;
  admin_secret_comment: string | null;
  staff: TournamentStaffMember[];
  dealers: TournamentDealer[];
};

/** Postgres `participants` row. */
export type ParticipantRow = {
  id: string;
  tournament_id: string;
  user_id: string | null;
  nickname: string;
  rating: number;
  place: number | null;
  knockouts: number;
  rubies_awarded: number | null;
  comment: string | null;
  arrived?: boolean;
  team_partner_id?: string | null;
  stack_boost?: boolean | null;
  is_boss?: boolean | null;
  squad_no?: number | null;
  squad_points?: number | null;
  roster_revision?: number | null;
  created_at?: string | null;
  draw_box?: number | null;
};

/** Postgres `transactions` row. */
export type TransactionRow = {
  id: string;
  date: string;
  tournament_id: string;
  user_id: string;
  type: TransactionType;
  amount: number;
  status: TransactionStatus;
  comment: string;
  is_dealer: boolean;
  dealer_hours: number;
  updated_at: string | null;
  voided_at?: string | null;
  void_reason?: string | null;
};

/** Postgres `logs` row. */
export type LogRow = {
  id: string;
  timestamp: string;
  admin_id: string | null;
  admin_email: string;
  admin_name: string;
  action_type: string;
  target_user_id: string | null;
  target_user_email: string | null;
  target_user_name: string | null;
  target_tournament_id: string | null;
  target_tournament_name: string | null;
  details: string | null;
};

/** Club account as the UI already expects it (camelCase + UserData fields). */
export type MappedUser = UserData & {
  role?: ClubRole;
  id: string;
  email: string;
  isAdmin: boolean;
  rubyBalance: number;
  equippedAvatar: string;
};

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  if (typeof value !== 'string') return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string');
      }
    } catch {
      return [];
    }
  }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map((item) => item.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);
  }
  return [];
}

function asIso(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function asNotifications(value: unknown): PendingNotification[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Partial<PendingNotification>;
    const amount = Number(row.amount);
    if (typeof row.id !== 'string' || typeof row.message !== 'string') return [];
    if (!Number.isFinite(amount) || amount === 0) return [];
    return [{ id: row.id, message: row.message, amount }];
  });
}

export function equippedAvatarFromRow(row: Pick<UserRow, 'equipped_char' | 'equipped_avatar'>): string {
  const first = row.equipped_avatar?.[0];
  if (first && (first.startsWith('http') || first.startsWith('/') || first.includes('/avatars/'))) {
    return asset(first);
  }
  return avatarUrlForChar(row.equipped_char || first || DEFAULT_CHARACTER_ID);
}

export function userToRow(user: {
  id: string;
  email: string;
  nickname: string;
  isAdmin?: boolean;
  coins?: number;
  rubyBalance?: number;
  agreementsAcceptedAt?: string;
  birthDate?: string;
  slogan?: string;
  ownedItems?: string[];
  equippedChar?: string;
  equippedBg?: string;
  equippedAvatar?: string | string[];
  pendingNotifications?: PendingNotification[];
}): UserRow {
  const equippedChar = user.equippedChar || DEFAULT_CHARACTER_ID;
  const equippedBg = user.equippedBg || DEFAULT_BG_ID;
  const avatarList = Array.isArray(user.equippedAvatar)
    ? user.equippedAvatar
    : [user.equippedAvatar || avatarUrlForChar(equippedChar), equippedChar, equippedBg].filter(
        (item): item is string => Boolean(item),
      );

  return {
    id: user.id,
    email: user.email.trim().toLowerCase(),
    nickname: user.nickname,
    is_admin: user.isAdmin === true,
    ruby_balance: Math.max(0, Math.trunc(user.rubyBalance ?? user.coins ?? 1500)),
    agreements_accepted_at: asIso(user.agreementsAcceptedAt) ?? null,
    birth_date: user.birthDate ?? '',
    slogan: user.slogan ?? '',
    owned_items: user.ownedItems?.length ? [...user.ownedItems] : [DEFAULT_CHARACTER_ID, DEFAULT_BG_ID],
    equipped_char: equippedChar,
    equipped_bg: equippedBg,
    equipped_avatar: avatarList,
    pending_notifications: user.pendingNotifications ?? [],
  };
}

export function userFromRow(row: UserRow): MappedUser {
  const coins = asNumber(row.ruby_balance, 1500);
  return {
    id: row.id,
    email: row.email,
    nickname: row.nickname,
    role: isClubRole(row.role) ? row.role : undefined,
    isAdmin: hasAdminRole(row.role),
    rubyBalance: coins,
    coins,
    birthDate: asString(row.birth_date),
    slogan: asString(row.slogan),
    ownedItems: asStringArray(row.owned_items),
    equippedChar: asString(row.equipped_char, DEFAULT_CHARACTER_ID),
    equippedBg: asString(row.equipped_bg, DEFAULT_BG_ID),
    equippedAvatar: equippedAvatarFromRow(row),
    pendingNotifications: asNotifications(row.pending_notifications),
    agreementsAcceptedAt: asIso(row.agreements_accepted_at),
  };
}

export function tournamentToRow(tournament: Tournament): TournamentRow {
  return {
    id: tournament.id,
    title: tournament.title,
    image_url: tournament.imageUrl,
    address: tournament.address,
    start_date: tournament.startDate.slice(0, 10),
    start_time: tournament.startTime,
    total_seats: tournament.totalSeats,
    guarantee: tournament.guarantee,
    about: tournament.about,
    features: [...tournament.features],
    late_reg_until: tournament.lateRegUntil,
    blind_structure: tournament.blindStructure,
    blind_structure_id: tournament.blindStructureId ?? null,
    stack_size: tournament.stackSize,
    level_duration: tournament.levelDuration,
    is_closed: tournament.isClosed === true,
    is_bounty: tournament.isBounty === true,
    event_format: tournament.eventFormat,
    hidden: tournament.hidden === true,
    results_entered: tournament.resultsEntered === true,
    rubies_distributed: tournament.rubiesDistributed === true,
    admin_secret_comment: tournament.adminSecretComment ?? null,
    staff: tournament.staff ?? [],
    dealers: tournament.dealers ?? [],
  };
}

export function tournamentFromRow(row: TournamentRow, participants: Participant[] = []): Tournament {
  return {
    id: row.id,
    title: row.title,
    imageUrl: asset(asString(row.image_url)),
    address: asString(row.address),
    startDate: asString(row.start_date),
    startTime: asString(row.start_time, '19:00'),
    totalSeats: asNumber(row.total_seats, 27),
    guarantee: asNumber(row.guarantee),
    overlayBase: row.overlay_base == null ? undefined : asNumber(row.overlay_base),
    overlayPerHead: row.overlay_per_head == null ? undefined : asNumber(row.overlay_per_head),
    playedStart: clockFromStored(row.played_start),
    playedEnd: clockFromStored(row.played_end),
    finishForecasts: parseFinishForecasts(row.finish_forecasts),
    about: asString(row.about),
    features: asStringArray(row.features),
    participants,
    rosterLoaded: participants.length > 0,
    occupiedCount: asNumber((row as TournamentRow & { occupied_count?: number }).occupied_count, participants.length),
    arrivedCount: asNumber((row as TournamentRow & { arrived_count?: number }).arrived_count, 0),
    lateRegUntil: asString(row.late_reg_until),
    blindStructure: asString(row.blind_structure),
    blindStructureId: row.blind_structure_id || undefined,
    stackSize: asNumber(row.stack_size, 30000),
    levelDuration: asString(row.level_duration),
    isClosed: asBoolean(row.is_closed),
    isBounty: asBoolean(row.is_bounty) || undefined,
    eventFormat:
      row.event_format === 'regular' ||
      row.event_format === 'knockout' ||
      row.event_format === 'freeroll' ||
      row.event_format === 'team' ||
      row.event_format === 'boss' ||
      row.event_format === 'final' ||
      row.event_format === 'mystery'
        ? row.event_format
        : undefined,
    hidden: asBoolean(row.hidden) || undefined,
    resultsEntered: asBoolean(row.results_entered) || undefined,
    rubiesDistributed: asBoolean(row.rubies_distributed) || undefined,
    adminSecretComment: row.admin_secret_comment || undefined,
    // Personnel comes only from its protected server projection, not legacy public JSON.
    staff: undefined,
    dealers: undefined,
  };
}

/** Only real `users.id` values may go into `participants.user_id`. */
export function sanitizeParticipantUserId(value?: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed || trimmed === 'me') return null;
  if (trimmed.includes(':')) return null;
  if (/^(mock-|guest-)/i.test(trimmed)) return null;
  return trimmed;
}

/**
 * PK suffix for a seat. Strips this event's prefix and leftover PKs from
 * other events (`triple-life:14`, `t-123:4`) so copies don't nest ids.
 */
export function unwrapParticipantSeatKey(tournamentId: string, playerId: string): string {
  let key = playerId.trim();
  if (!key) return playerId;
  const prefix = `${tournamentId}:`;
  if (key.startsWith(prefix)) key = key.slice(prefix.length);
  const colon = key.lastIndexOf(':');
  if (colon >= 0) {
    const tail = key.slice(colon + 1).trim();
    if (tail) key = tail;
  }
  return key || playerId;
}

function seatKey(tournamentId: string, playerId: string): string {
  return unwrapParticipantSeatKey(tournamentId, playerId);
}

/** Stable PK: one seated player per event (player ids repeat across tournaments). */
export function participantRowId(tournamentId: string, playerId: string): string {
  return `${tournamentId}:${seatKey(tournamentId, playerId)}`;
}

export function participantToRow(
  tournamentId: string,
  participant: Participant,
  userId: string | null = participant.id,
): ParticipantRow {
  const resolvedUserId = sanitizeParticipantUserId(userId);
  return {
    id: participantRowId(tournamentId, resolvedUserId || participant.id),
    tournament_id: tournamentId,
    user_id: resolvedUserId,
    nickname: participant.nickname,
    rating: participant.rating,
    place: typeof participant.place === 'number' ? participant.place : null,
    knockouts: participant.knockouts ?? 0,
    rubies_awarded: typeof participant.rubiesAwarded === 'number' ? participant.rubiesAwarded : null,
    comment: writeSeatTag(participant.comment, participant.drawBox),
    arrived: participant.arrived === true,
    team_partner_id: participant.teamPartnerId?.trim() || null,
    stack_boost: participant.stackBoost === true,
    is_boss: participant.isBoss === true,
  };
}

function squadNumberFromRow(value: number | null | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 6) return undefined;
  return value;
}

function squadPointsFromRow(value: number | null | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.floor(value);
}

export function participantFromRow(row: ParticipantRow): Participant {
  const bound = sanitizeParticipantUserId(row.user_id);
  const tagged = readSeatTag(row.comment);
  return {
    id: bound || unwrapParticipantSeatKey(row.tournament_id, row.id),
    userId: bound,
    nickname: row.nickname,
    rating: asNumber(row.rating),
    place: row.place ?? undefined,
    knockouts: row.knockouts || undefined,
    rubiesAwarded: row.rubies_awarded ?? undefined,
    comment: tagged.comment,
    arrived: row.arrived === true,
    teamPartnerId: row.team_partner_id?.trim() || undefined,
    stackBoost: row.stack_boost === true || undefined,
    isBoss: row.is_boss === true || undefined,
    squadNo: squadNumberFromRow(row.squad_no),
    squadPoints: squadPointsFromRow(row.squad_points),
    rosterRevision: typeof row.roster_revision === 'number' ? row.roster_revision : undefined,
    joinedAt: row.created_at?.trim() || undefined,
    drawBox: drawBoxFromRow(row.draw_box) ?? tagged.box,
  };
}

/** Copy a seat into a new event: keep identity, drop finishing stats. */
export function resetCopiedParticipant(player: Participant): Participant {
  return {
    id: player.id,
    userId: player.userId,
    nickname: player.nickname,
    rating: player.rating,
    equippedAvatar: player.equippedAvatar,
    arrived: false,
    stackBoost: false,
    isBoss: false,
  };
}

export function transactionToRow(tx: Transaction): TransactionRow {
  return {
    id: tx.id,
    date: tx.date,
    tournament_id: tx.tournamentId,
    user_id: tx.userId,
    type: tx.type,
    amount: tx.amount,
    status: tx.status,
    comment: tx.comment,
    is_dealer: tx.isDealer,
    dealer_hours: tx.dealerHours,
    updated_at: tx.updatedAt ?? null,
  };
}

export function transactionFromRow(row: TransactionRow): Transaction {
  return {
    id: row.id,
    date: asString(row.date),
    tournamentId: row.tournament_id,
    userId: row.user_id,
    type: row.type,
    amount: asNumber(row.amount),
    status: row.status,
    comment: asString(row.comment),
    isDealer: asBoolean(row.is_dealer),
    dealerHours: asNumber(row.dealer_hours),
    updatedAt: row.updated_at || undefined,
    voidedAt: row.voided_at || undefined,
    voidReason: row.void_reason || undefined,
  };
}

function nullableFk(value?: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed || trimmed === 'me') return null;
  return trimmed;
}

export function logToRow(log: ActionLog): LogRow {
  return {
    id: log.id,
    timestamp: new Date(log.timestamp).toISOString(),
    admin_id: nullableFk(log.adminId),
    admin_email: log.adminEmail,
    admin_name: log.adminName,
    action_type: log.actionType,
    target_user_id: nullableFk(log.targetUserId),
    target_user_email: log.targetUserEmail ?? null,
    target_user_name: log.targetUserName ?? null,
    target_tournament_id: nullableFk(log.targetTournamentId),
    target_tournament_name: log.targetTournamentName ?? null,
    details: log.details ?? log.description ?? null,
  };
}

export function logFromRow(row: LogRow): ActionLog {
  const time = Date.parse(row.timestamp);
  return {
    id: row.id,
    timestamp: Number.isNaN(time) ? Date.now() : time,
    adminId: row.admin_id || '',
    adminEmail: row.admin_email,
    adminName: asString(row.admin_name),
    actionType: row.action_type,
    targetUserId: row.target_user_id || undefined,
    targetUserEmail: row.target_user_email || undefined,
    targetUserName: row.target_user_name || undefined,
    targetTournamentId: row.target_tournament_id || undefined,
    targetTournamentName: row.target_tournament_name || undefined,
    details: row.details || undefined,
  };
}

/** Nested `users(...)` payload from a participants JOIN. */
export type JoinedUserPreview = {
  nickname?: string | null;
  rating?: number | null;
  equipped_avatar?: string[] | string | null;
  equipped_char?: string | null;
};

export type JoinedParticipantRow = ParticipantRow & {
  users?: JoinedUserPreview | JoinedUserPreview[] | null;
};

function unwrapJoinedUser(value: JoinedParticipantRow['users']): JoinedUserPreview | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

export function participantFromJoinedRow(row: JoinedParticipantRow): Participant {
  const base = participantFromRow(row);
  const joined = unwrapJoinedUser(row.users);
  if (!joined) return base;
  const avatarList = Array.isArray(joined.equipped_avatar)
    ? joined.equipped_avatar
    : typeof joined.equipped_avatar === 'string' && joined.equipped_avatar
      ? [joined.equipped_avatar]
      : [];
  const avatarFromJoin =
    avatarList.find(
      (item) => item.startsWith('http') || item.startsWith('/') || item.includes('/avatars/'),
    ) ?? (joined.equipped_char ? avatarUrlForChar(joined.equipped_char) : undefined);
  return {
    ...base,
    nickname: joined.nickname?.trim() || base.nickname,
    rating: typeof joined.rating === 'number' ? joined.rating : base.rating,
    equippedAvatar: avatarFromJoin ? asset(avatarFromJoin) : base.equippedAvatar,
  };
}

export type JoinedTournamentRow = TournamentRow & {
  participants?: JoinedParticipantRow[] | null;
};

export function tournamentFromJoinedRow(row: JoinedTournamentRow): Tournament {
  const seated = Array.isArray(row.participants) ? row.participants.map(participantFromJoinedRow) : [];
  return tournamentFromRow(row, seated);
}

