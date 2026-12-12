import type { Participant } from '../types/tournament';
import { eventFormatOf, type FormatSource } from './eventFormat';

/** Legacy finals that drew seats before the dedicated format existed. */
export const FINAL_DRAW_EVENT_IDS = [
  't-21b2bdbf-3744-4db7-810c-dca678462101', // FINAL OF SEPTEMBER, 17 Oct 2026
  't-6835c66f-eb54-4a7d-8c0a-25eb44ebae21', // FINAL OF OCTOBER, 8 Nov 2026
] as const;

export const FINAL_DRAW_EVENT_ID = FINAL_DRAW_EVENT_IDS[0];

export const FINAL_DRAW_TABLES = 3;
export const FINAL_DRAW_SEATS_PER_TABLE = 9;
export const FINAL_DRAW_BOXES = FINAL_DRAW_TABLES * FINAL_DRAW_SEATS_PER_TABLE;

type FinalDrawSource = FormatSource & { id?: string };

/** Format «Финал», title «FINAL OF …», or a legacy monthly-final id. */
export function isFinalDrawEvent(tournament: FinalDrawSource | null | undefined): boolean {
  if (!tournament) return false;
  if (eventFormatOf(tournament) === 'final') return true;
  return Boolean(
    tournament.id && (FINAL_DRAW_EVENT_IDS as readonly string[]).includes(tournament.id),
  );
}

/** Box 1–9 are table 1, 10–18 table 2, 19–27 table 3. Seats on a table are 1–9. */
export function finalDrawSeat(box: number | null | undefined): { table: number; seat: number } | null {
  if (typeof box !== 'number' || !Number.isInteger(box) || box < 1 || box > FINAL_DRAW_BOXES) return null;
  return {
    table: Math.floor((box - 1) / FINAL_DRAW_SEATS_PER_TABLE) + 1,
    seat: ((box - 1) % FINAL_DRAW_SEATS_PER_TABLE) + 1,
  };
}

export function finalDrawBox(table: number, seat: number): number | null {
  if (!Number.isInteger(table) || !Number.isInteger(seat)) return null;
  if (table < 1 || table > FINAL_DRAW_TABLES) return null;
  if (seat < 1 || seat > FINAL_DRAW_SEATS_PER_TABLE) return null;
  return (table - 1) * FINAL_DRAW_SEATS_PER_TABLE + seat;
}

export function finalDrawLabel(box: number | null | undefined): string {
  const place = finalDrawSeat(box);
  if (!place) return '';
  return `Стол ${place.table} · место ${place.seat}`;
}

export function drawBoxFromRow(value: number | null | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > FINAL_DRAW_BOXES) {
    return undefined;
  }
  return value;
}

const SEAT_TAG = /⟦s:(\d{1,2})⟧/g;

/** Seat stored in the comment until the database trigger can write draw_box. */
export function readSeatTag(comment: string | null | undefined): { comment?: string; box?: number } {
  if (!comment) return {};
  let box: number | undefined;
  const cleaned = comment.replace(SEAT_TAG, (_match, raw: string) => {
    const parsed = drawBoxFromRow(Number(raw));
    if (parsed) box = parsed;
    return '';
  }).replace(/\s{2,}/g, ' ').trim();
  return { comment: cleaned || undefined, box };
}

export function writeSeatTag(comment: string | null | undefined, box: number | null | undefined): string | null {
  const clean = readSeatTag(comment).comment ?? '';
  const seat = drawBoxFromRow(box ?? undefined);
  if (!seat) return clean || null;
  return clean ? `${clean} ⟦s:${seat}⟧` : `⟦s:${seat}⟧`;
}

/** 9 or fewer stay on one table, 18 or fewer on two, everyone else on three. */
export function finalDrawTableCount(stillIn: number): number {
  if (stillIn <= FINAL_DRAW_SEATS_PER_TABLE) return 1;
  if (stillIn <= FINAL_DRAW_SEATS_PER_TABLE * 2) return 2;
  return FINAL_DRAW_TABLES;
}

export function finalDrawTablesLabel(tables: number): string {
  if (tables === 1) return '1 стол';
  return `${tables} стола`;
}

function heldFinalDrawBoxes(
  players: readonly { arrived?: boolean; place?: number; drawBox?: number }[],
): Set<number> {
  return new Set(
    players.flatMap((player) => (
      player.arrived === true && hasBustOutPlace(player.place) && drawBoxFromRow(player.drawBox)
        ? [player.drawBox!]
        : []
    )),
  );
}

/** How many boxes the next draw may use. Grows a table only when busted seats block the smaller room. */
export function finalDrawBoxLimit(
  players: readonly { arrived?: boolean; place?: number; drawBox?: number }[],
): number {
  const stillIn = players.filter((player) => isStillInFinalDraw(player)).length;
  const held = heldFinalDrawBoxes(players);
  let tables = finalDrawTableCount(stillIn);
  while (tables < FINAL_DRAW_TABLES) {
    const limit = tables * FINAL_DRAW_SEATS_PER_TABLE;
    let blocked = 0;
    for (const box of held) if (box <= limit) blocked += 1;
    if (limit - blocked >= stillIn) break;
    tables += 1;
  }
  return tables * FINAL_DRAW_SEATS_PER_TABLE;
}

/** Fill arrived players who still have no box. Returns null when nothing changed. */
export function assignOpenFinalDrawBoxes<T extends { arrived?: boolean; drawBox?: number }>(
  players: readonly T[],
  random: () => number = Math.random,
): T[] | null {
  const used = new Set<number>();
  for (const player of players) {
    const box = drawBoxFromRow(player.drawBox);
    if (box) used.add(box);
  }
  const free: number[] = [];
  for (let box = 1; box <= FINAL_DRAW_BOXES; box += 1) {
    if (!used.has(box)) free.push(box);
  }
  for (let index = free.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(random() * (index + 1));
    const current = free[index]!;
    free[index] = free[swapWith]!;
    free[swapWith] = current;
  }
  let cursor = 0;
  let changed = false;
  const next = players.map((player) => {
    if (player.arrived !== true || drawBoxFromRow(player.drawBox)) return player;
    const box = free[cursor];
    if (box == null) return player;
    cursor += 1;
    changed = true;
    return { ...player, drawBox: box };
  });
  return changed ? next : null;
}

export function withShuffledFinalDraw<T extends { id: string; arrived?: boolean; place?: number; drawBox?: number }>(
  players: readonly T[],
  random: () => number = Math.random,
): T[] {
  const boxes = shuffleFinalDrawBoxes(players, random);
  return players.map((player) => {
    const box = boxes.get(player.id);
    return box == null ? player : { ...player, drawBox: box };
  });
}

function hasBustOutPlace(place: number | undefined): boolean {
  return typeof place === 'number' && place >= 1;
}

/** Still in the cashier: checked in, and not marked out. */
export function isStillInFinalDraw(player: { arrived?: boolean; place?: number }): boolean {
  return player.arrived === true && !hasBustOutPlace(player.place);
}

function shuffleList<T>(items: T[], random: () => number): void {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(random() * (index + 1));
    const current = items[index]!;
    items[index] = items[swapWith]!;
    items[swapWith] = current;
  }
}

/**
 * Still-in players per table, so the tables end within one seat of each other.
 * Seats kept by busted players already count toward that table.
 */
function balancedTableAdds(
  held: readonly number[],
  free: readonly number[],
  total: number,
  random: () => number,
): number[] {
  const added = held.map(() => 0);
  const occupancy = held.slice();
  let left = total;
  while (left > 0) {
    const open = added
      .map((count, index) => (free[index]! > count ? index : -1))
      .filter((index) => index >= 0);
    if (open.length === 0) break;
    const lowest = Math.min(...open.map((index) => occupancy[index]!));
    const floor = open.filter((index) => occupancy[index] === lowest);
    const pick = floor[Math.floor(random() * floor.length)]!;
    added[pick] += 1;
    occupancy[pick] += 1;
    left -= 1;
  }
  return added;
}

/**
 * A fresh random seat for cashier players who are still in.
 * Players already marked out keep their seats.
 * Open tables get as even a count as the free seats allow (6, 6 and 7, not 1, 1 and 15).
 */
export function shuffleFinalDrawBoxes<T extends { id: string; arrived?: boolean; place?: number; drawBox?: number }>(
  players: readonly T[],
  random: () => number = Math.random,
): Map<string, number> {
  const held = heldFinalDrawBoxes(players);
  const seated = players.filter((player) => isStillInFinalDraw(player));
  const limit = finalDrawBoxLimit(players);
  const tables = limit / FINAL_DRAW_SEATS_PER_TABLE;
  const freeByTable: number[][] = Array.from({ length: tables }, () => []);
  const heldCounts = Array.from({ length: tables }, () => 0);
  for (let box = 1; box <= limit; box += 1) {
    const table = Math.floor((box - 1) / FINAL_DRAW_SEATS_PER_TABLE);
    if (held.has(box)) heldCounts[table] += 1;
    else freeByTable[table]!.push(box);
  }
  for (const seats of freeByTable) shuffleList(seats, random);
  const adds = balancedTableAdds(
    heldCounts,
    freeByTable.map((seats) => seats.length),
    seated.length,
    random,
  );
  const boxes: number[] = [];
  freeByTable.forEach((seats, index) => {
    boxes.push(...seats.slice(0, adds[index]));
  });
  shuffleList(boxes, random);
  return new Map(seated.slice(0, boxes.length).map((player, index) => [player.id, boxes[index]!]));
}

/** Names already drawn, keyed by box. Unsigned and unseated players are skipped. */
export function finalDrawNames(players: readonly Pick<Participant, 'nickname' | 'drawBox' | 'arrived'>[]): Map<number, string> {
  const names = new Map<number, string>();
  for (const player of players) {
    if (player.arrived !== true) continue;
    const place = finalDrawSeat(player.drawBox);
    if (!place || player.drawBox == null) continue;
    names.set(player.drawBox, player.nickname);
  }
  return names;
}
