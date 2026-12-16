import { supabase, logSupabaseError } from './supabase';
import { withRequestDeadline } from './network';
import {
  participantFromJoinedRow,
  participantRowId,
  participantToRow,
  sanitizeParticipantUserId,
  tournamentFromRow,
  tournamentToRow,
  unwrapParticipantSeatKey,
  type JoinedParticipantRow,
  type ParticipantRow,
  type TournamentRow,
} from './supabaseMap';
import type { Participant, Tournament } from '../types/tournament';
import { getClubDirectory } from './clubDirectory';
import { replaceParticipants, type ParticipantCommandRow } from './participantCommands';
import {
  createTournamentCommand,
  deleteTournamentCommand,
  updateTournamentCommand,
  type TournamentChanges,
  type TournamentValues,
} from './tournamentCommands';
import { alignBustOutPlaces } from './bustOutPlaces';
import {
  findRosterSeat,
  localRosterEditsLost,
  rebaseParticipantRoster,
  rosterSeatKey,
} from './participantRoster';

/** Nested user preview. Rating lives on `participants`, not `users`. */
const PARTICIPANT_SELECT_WITH_USER = '*, users (nickname, equipped_avatar, equipped_char)';

function asTournamentRow(data: unknown): TournamentRow | null {
  if (!data || typeof data !== 'object' || !('id' in data)) return null;
  return data as TournamentRow;
}

/** The API returns at most 1000 rows per request, so a full read walks the table page by page. */
export const PARTICIPANT_PAGE_SIZE = 1000;

async function selectParticipantPages(
  columns: string,
  tournamentId?: string,
): Promise<{ rows: JoinedParticipantRow[]; error: { message?: string } | null }> {
  const rows: JoinedParticipantRow[] = [];
  for (let from = 0; ; from += PARTICIPANT_PAGE_SIZE) {
    let query = supabase
      .from('participants')
      .select(columns)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PARTICIPANT_PAGE_SIZE - 1);
    if (tournamentId) query = query.eq('tournament_id', tournamentId);
    const { data, error } = await query;
    if (error || !data) return { rows: [], error: error ?? { message: 'empty response' } };
    rows.push(...(data as unknown as JoinedParticipantRow[]));
    if (data.length < PARTICIPANT_PAGE_SIZE) return { rows, error: null };
  }
}

async function selectParticipants(tournamentId?: string): Promise<JoinedParticipantRow[]> {
  const plain = await selectParticipantPages('*', tournamentId);
  if (!plain.error) return plain.rows;
  logSupabaseError(plain.error, 'participants');
  throw new Error(plain.error.message || 'Не удалось загрузить участников');
}

/** Avatars and the account nickname. The seat list does not wait for this join. */
export async function fetchParticipantFaces(tournamentId: string): Promise<Participant[] | null> {
  try {
    const joined = await withRequestDeadline(
      selectParticipantPages(PARTICIPANT_SELECT_WITH_USER, tournamentId),
      12_000,
    );
    if (joined.error || joined.rows.length === 0) return null;
    return joined.rows.map(participantFromJoinedRow);
  } catch (error) {
    console.error(error);
    return null;
  }
}

function groupParticipants(rows: JoinedParticipantRow[]): Map<string, Participant[]> {
  const grouped = new Map<string, Participant[]>();
  for (const row of rows) {
    const list = grouped.get(row.tournament_id) ?? [];
    list.push(participantFromJoinedRow(row));
    grouped.set(row.tournament_id, list);
  }
  return grouped;
}

/** Throws when the read fails, so a bad network never replaces loaded rosters with empty ones. */
export async function fetchParticipantsByTournament(): Promise<Map<string, Participant[]>> {
  return groupParticipants(await selectParticipants());
}

export async function fetchTournaments(): Promise<Tournament[]> {
  const { data, error } = await withRequestDeadline(
    supabase.rpc('club_tournament_snapshot'),
    15_000,
  );

  if (error || !Array.isArray(data)) {
    logSupabaseError(error, 'tournaments');
    throw new Error(error?.message || 'Не удалось загрузить турниры');
  }

  return data.flatMap((item) => {
    const row = asTournamentRow(item);
    if (!row) return [];
    return [tournamentFromRow(row, [])];
  });
}

export async function fetchParticipants(tournamentId: string): Promise<Participant[]> {
  return (await withRequestDeadline(selectParticipants(tournamentId), 8_000))
    .map(participantFromJoinedRow);
}

function tournamentValues(tournament: Tournament): TournamentValues {
  const row=tournamentToRow(tournament);
  return {title:row.title,image_url:row.image_url,address:row.address,start_date:row.start_date,
    start_time:row.start_time,total_seats:row.total_seats,guarantee:row.guarantee,about:row.about,
    features:row.features,late_reg_until:row.late_reg_until,blind_structure:row.blind_structure,
    blind_structure_id:row.blind_structure_id,stack_size:row.stack_size,level_duration:row.level_duration,
    is_bounty:row.is_bounty,admin_secret_comment:row.admin_secret_comment,
    ...(tournament.hidden ? { hidden: true } : {}),
    ...(tournament.eventFormat ? { event_format: tournament.eventFormat } : {})};
}

function tournamentChanges(patch: Partial<Tournament>): TournamentChanges {
  const changes:TournamentChanges={};
  if('title' in patch)changes.title=patch.title!;
  if('imageUrl' in patch)changes.image_url=patch.imageUrl!;
  if('address' in patch)changes.address=patch.address!;
  if('startDate' in patch)changes.start_date=patch.startDate!.slice(0,10);
  if('startTime' in patch)changes.start_time=patch.startTime!;
  if('totalSeats' in patch)changes.total_seats=patch.totalSeats!;
  if('guarantee' in patch)changes.guarantee=patch.guarantee!;
  if('about' in patch)changes.about=patch.about!;
  if('features' in patch)changes.features=[...(patch.features??[])];
  if('lateRegUntil' in patch)changes.late_reg_until=patch.lateRegUntil!;
  if('blindStructure' in patch)changes.blind_structure=patch.blindStructure!;
  if('blindStructureId' in patch)changes.blind_structure_id=patch.blindStructureId??null;
  if('stackSize' in patch)changes.stack_size=patch.stackSize!;
  if('levelDuration' in patch)changes.level_duration=patch.levelDuration!;
  if('isBounty' in patch)changes.is_bounty=patch.isBounty===true;
  if('eventFormat' in patch && patch.eventFormat)changes.event_format=patch.eventFormat;
  if('hidden' in patch)changes.hidden=patch.hidden===true;
  if('adminSecretComment' in patch)changes.admin_secret_comment=patch.adminSecretComment??null;
  return changes;
}

export async function insertTournament(tournament: Tournament,actorId:string): Promise<Tournament> {
  if ((tournament.dealers?.length ?? 0) || (tournament.staff?.length ?? 0)) {
    throw new Error('Сначала создайте турнир, затем добавьте персонал серверной командой');
  }
  const saved=await createTournamentCommand(actorId,tournamentValues(tournament));
  return tournamentFromRow(saved.tournament,[]);
}

export async function updateTournamentRow(tournamentId:string,patch:Partial<Tournament>,actorId:string): Promise<Tournament> {
  const saved=await updateTournamentCommand(actorId,tournamentId,tournamentChanges(patch));
  return tournamentFromRow(saved.tournament,[]);
}

export async function deleteTournamentRow(tournamentId:string,actorId:string): Promise<void> {
  await deleteTournamentCommand(actorId,tournamentId);
}

let knownUserIdsCache: { at: number; ids: Set<string> } | null = null;
const KNOWN_USER_IDS_TTL_MS = 30_000;

async function fetchKnownUserIds(): Promise<Set<string>> {
  const cached = knownUserIdsCache;
  if (cached && Date.now() - cached.at < KNOWN_USER_IDS_TTL_MS) return cached.ids;
  const { data, error } = await supabase.from('users').select('id');
  if (error) {
    logSupabaseError(error, 'users id list');
    return new Set(getClubDirectory().map((user) => user.id));
  }
  const ids = new Set(
    (data ?? []).flatMap((row) => (typeof row.id === 'string' && row.id.trim() ? [row.id] : [])),
  );
  knownUserIdsCache = { at: Date.now(), ids };
  return ids;
}

function bindKnownUserId(candidate: string | null | undefined, realIds: Set<string>): string | null {
  const sanitized = sanitizeParticipantUserId(candidate);
  if (!sanitized) return null;
  return realIds.has(sanitized) ? sanitized : null;
}

function allocateSeatKey(
  tournamentId: string,
  player: Participant,
  boundUserId: string | null,
  used: Set<string>,
  index: number,
): string {
  const preferred = boundUserId || unwrapParticipantSeatKey(tournamentId, player.id);
  let key = preferred && !preferred.includes(':') && !used.has(preferred) ? preferred : '';
  if (!key) key = boundUserId && !used.has(boundUserId) ? boundUserId : `g-${index + 1}`;
  while (used.has(key)) key = `g-${index + 1}-${used.size}`;
  used.add(key);
  return key;
}

function rowsForSeats(
  tournamentId: string,
  players: Participant[],
  resolveUserId: (player: Participant) => string | null,
  realIds: Set<string>,
): ParticipantRow[] {
  const used = new Set<string>();
  return players.map((player, index) => {
    const bound = bindKnownUserId(resolveUserId(player), realIds);
    const key = allocateSeatKey(tournamentId, player, bound, used, index);
    return participantToRow(tournamentId, { ...player, id: key }, bound);
  });
}

/**
 * True when a freshly fetched roster carries no visible change. Callers use it
 * to skip a state update: replacing the array on every 2.5s poll re-renders
 * every tournament consumer and re-runs their effects for nothing.
 */
export function participantListsEqual(left: Participant[], right: Participant[]): boolean {
  return (
    left.length === right.length &&
    left.every(
      (player, index) =>
        sameSeat(player, right[index]) &&
        (player.equippedAvatar ?? '') === (right[index].equippedAvatar ?? ''),
    )
  );
}

function sameSeat(left: Participant, right: Participant): boolean {
  return (
    left.id === right.id &&
    (left.userId ?? '') === (right.userId ?? '') &&
    left.nickname === right.nickname &&
    left.rating === right.rating &&
    left.place === right.place &&
    (left.knockouts ?? 0) === (right.knockouts ?? 0) &&
    left.rubiesAwarded === right.rubiesAwarded &&
    left.comment === right.comment &&
    (left.arrived === true) === (right.arrived === true) &&
    (left.teamPartnerId ?? '') === (right.teamPartnerId ?? '') &&
    (left.stackBoost === true) === (right.stackBoost === true) &&
    (left.isBoss === true) === (right.isBoss === true) &&
    (left.squadNo ?? 0) === (right.squadNo ?? 0) &&
    (left.squadPoints ?? 0) === (right.squadPoints ?? 0) &&
    (left.rosterRevision ?? 0) === (right.rosterRevision ?? 0) &&
    (left.drawBox ?? 0) === (right.drawBox ?? 0)
  );
}

export async function syncParticipantRows(
  tournamentId: string,
  previous: Participant[],
  next: Participant[],
  resolveUserId: (player: Participant) => string | null,
  actorId: string,
  options?: { isClosed?: boolean },
): Promise<Participant[]> {
  let baseline = previous;
  try {
    baseline = await fetchParticipants(tournamentId);
  } catch (error) {
    logSupabaseError(error instanceof Error ? error : { message: String(error) }, 'sync participants fetch');
  }

  const realIds = await fetchKnownUserIds();
  const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
  const desiredRoster = alignBustOutPlaces(rebased, { isClosed: options?.isClosed === true });
  const desired = rowsForSeats(tournamentId, desiredRoster, resolveUserId, realIds);
  const uiRemoved = previous.filter(
    (player) => !next.some((candidate) => rosterSeatKey(candidate, tournamentId) === rosterSeatKey(player, tournamentId)),
  );
  const uiAdded = next.filter(
    (player) => !previous.some((candidate) => rosterSeatKey(candidate, tournamentId) === rosterSeatKey(player, tournamentId)),
  );
  const rows: ParticipantCommandRow[] = desired.map((row, index) => {
    const player = desiredRoster[index]!;
    let source = findRosterSeat(baseline, player, tournamentId);
    if (
      !source &&
      uiAdded.length === 1 &&
      uiRemoved.length === 1 &&
      !uiRemoved[0]!.userId &&
      Boolean(player.userId) &&
      rosterSeatKey(player, tournamentId) === rosterSeatKey(uiAdded[0]!, tournamentId)
    ) {
      source = findRosterSeat(baseline, uiRemoved[0]!, tournamentId);
    }
    return {
      source_id: source ? participantRowId(tournamentId, source.id) : null,
      seat_id: row.id,
      user_id: row.user_id,
      nickname: row.nickname,
      place: row.place,
      knockouts: row.knockouts,
      comment: row.comment,
      arrived: row.arrived === true,
      team_partner_id: row.team_partner_id ?? player.teamPartnerId?.trim() ?? null,
      stack_boost: player.stackBoost === true,
      is_boss: player.isBoss === true,
      seen_revision: (() => {
        const editedFrom = findRosterSeat(previous, player, tournamentId);
        return typeof editedFrom?.rosterRevision === 'number' && editedFrom.rosterRevision > 0
          ? editedFrom.rosterRevision
          : null;
      })(),
    };
  });
  const saved = await replaceParticipants(actorId, tournamentId, rows);
  const savedRoster = await fetchParticipants(tournamentId);
  if (
    (saved.stale_seats ?? 0) > 0 &&
    localRosterEditsLost(tournamentId, previous, next, desiredRoster, savedRoster)
  ) {
    window.alert('Некоторые игроки уже изменены на другом экране. Их отметки и места оставлены как на сервере.');
  }

  return savedRoster;
}
