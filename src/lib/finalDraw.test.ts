import { describe, expect, it } from 'vitest';
import { participantFromRow, participantToRow } from './supabaseMap';
import {
  FINAL_DRAW_BOXES,
  FINAL_DRAW_EVENT_ID,
  FINAL_DRAW_EVENT_IDS,
  FINAL_DRAW_SEATS_PER_TABLE,
  FINAL_DRAW_TABLES,
  assignOpenFinalDrawBoxes,
  drawBoxFromRow,
  finalDrawBoxLimit,
  finalDrawTableCount,
  finalDrawBox,
  finalDrawLabel,
  finalDrawNames,
  finalDrawSeat,
  isFinalDrawEvent,
  shuffleFinalDrawBoxes,
  withShuffledFinalDraw,
} from './finalDraw';

describe('final draw seats', () => {
  it('recognises the final format, legacy ids, and FINAL OF titles', () => {
    expect(isFinalDrawEvent({ id: FINAL_DRAW_EVENT_ID })).toBe(true);
    expect(isFinalDrawEvent({ id: FINAL_DRAW_EVENT_IDS[1] })).toBe(true);
    expect(isFinalDrawEvent({ id: 't-other', eventFormat: 'final' })).toBe(true);
    expect(isFinalDrawEvent({ id: 't-nov', title: 'FINAL OF NOVEMBER' })).toBe(true);
    expect(isFinalDrawEvent({ id: 't-other' })).toBe(false);
    expect(isFinalDrawEvent(null)).toBe(false);
  });

  it('maps 27 boxes onto 3 tables of 9 without overlap', () => {
    const seen = new Set<string>();
    for (let box = 1; box <= FINAL_DRAW_BOXES; box += 1) {
      const place = finalDrawSeat(box);
      expect(place).not.toBeNull();
      expect(finalDrawBox(place!.table, place!.seat)).toBe(box);
      seen.add(`${place!.table}-${place!.seat}`);
    }
    expect(seen.size).toBe(FINAL_DRAW_TABLES * FINAL_DRAW_SEATS_PER_TABLE);
    expect(finalDrawSeat(1)).toEqual({ table: 1, seat: 1 });
    expect(finalDrawSeat(9)).toEqual({ table: 1, seat: 9 });
    expect(finalDrawSeat(10)).toEqual({ table: 2, seat: 1 });
    expect(finalDrawSeat(27)).toEqual({ table: 3, seat: 9 });
    expect(finalDrawSeat(0)).toBeNull();
    expect(finalDrawSeat(28)).toBeNull();
    expect(finalDrawLabel(10)).toBe('Стол 2 · место 1');
    expect(finalDrawLabel(undefined)).toBe('');
  });

  it('shows a drawn name only for an arrived player', () => {
    const names = finalDrawNames([
      { nickname: 'Аня', arrived: true, drawBox: 1 },
      { nickname: 'Боря', arrived: false, drawBox: 2 },
      { nickname: 'Вера', arrived: true, drawBox: 99 },
      { nickname: 'Глеб', arrived: true },
    ]);
    expect([...names.entries()]).toEqual([[1, 'Аня']]);
    expect(drawBoxFromRow(27)).toBe(27);
    expect(drawBoxFromRow(1.5)).toBeUndefined();
  });

  it('uses one table for 9, two for 18, and three after that', () => {
    expect(finalDrawTableCount(0)).toBe(1);
    expect(finalDrawTableCount(9)).toBe(1);
    expect(finalDrawTableCount(10)).toBe(2);
    expect(finalDrawTableCount(18)).toBe(2);
    expect(finalDrawTableCount(19)).toBe(3);
    const nine = Array.from({ length: 9 }, (_, index) => ({ id: String(index), arrived: true }));
    const ten = Array.from({ length: 10 }, (_, index) => ({ id: String(index), arrived: true }));
    const eighteen = Array.from({ length: 18 }, (_, index) => ({ id: String(index), arrived: true }));
    const nineteen = Array.from({ length: 19 }, (_, index) => ({ id: String(index), arrived: true }));
    expect(finalDrawBoxLimit(nine)).toBe(9);
    expect(finalDrawBoxLimit(ten)).toBe(18);
    expect(finalDrawBoxLimit(eighteen)).toBe(18);
    expect(finalDrawBoxLimit(nineteen)).toBe(27);
    for (const box of shuffleFinalDrawBoxes(nine, () => 0).values()) expect(box).toBeLessThanOrEqual(9);
    for (const box of shuffleFinalDrawBoxes(ten, () => 0).values()) expect(box).toBeLessThanOrEqual(18);
    for (const box of shuffleFinalDrawBoxes(eighteen, () => 0).values()) expect(box).toBeLessThanOrEqual(18);
    expect(shuffleFinalDrawBoxes(nineteen, () => 0).size).toBe(19);
  });

  it('splits a shuffle into nearly equal tables', () => {
    const countsOf = (boxes: Iterable<number>) => {
      const counts = [0, 0, 0];
      for (const box of boxes) {
        const seat = finalDrawSeat(box);
        expect(seat).not.toBeNull();
        counts[seat!.table - 1] += 1;
      }
      return counts;
    };
    const nineteen = Array.from({ length: 19 }, (_, index) => ({ id: String(index), arrived: true }));
    for (const random of [() => 0, () => 0.999, () => 0.3]) {
      const counts = countsOf(shuffleFinalDrawBoxes(nineteen, random).values());
      expect(counts.reduce((sum, count) => sum + count, 0)).toBe(19);
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    }
    const ten = Array.from({ length: 10 }, (_, index) => ({ id: `t-${index}`, arrived: true }));
    const tenCounts = countsOf(shuffleFinalDrawBoxes(ten, () => 0.2).values());
    expect(tenCounts[2]).toBe(0);
    expect(Math.abs(tenCounts[0]! - tenCounts[1]!)).toBeLessThanOrEqual(1);

    const withBusted = [
      ...Array.from({ length: 15 }, (_, index) => ({ id: `in-${index}`, arrived: true })),
      { id: 'out-1', arrived: true, place: 20, drawBox: 1 },
      { id: 'out-2', arrived: true, place: 21, drawBox: 2 },
      { id: 'out-3', arrived: true, place: 22, drawBox: 3 },
    ];
    const moving = countsOf(shuffleFinalDrawBoxes(withBusted, () => 0).values());
    expect(moving[0]! + 3).toBe(9);
    expect(moving[1]).toBe(9);
    expect(moving[2]).toBe(0);
  });

  it('reshuffles only players who are still in and leaves busted seats alone', () => {
    const players = [
      { id: 'a', arrived: true },
      { id: 'b', arrived: true, place: 8, drawBox: 1 },
      { id: 'c', arrived: false },
      { id: 'd', arrived: true },
    ];
    const boxes = shuffleFinalDrawBoxes(players, () => 0.999);
    expect([...boxes.keys()]).toEqual(['a', 'd']);
    expect(boxes.has('b')).toBe(false);
    expect(boxes.get('a')).not.toBe(1);
    expect(boxes.get('d')).not.toBe(1);
    expect(new Set(boxes.values()).size).toBe(2);
    expect([...boxes.values()].every((box) => box <= 9)).toBe(true);
    const again = withShuffledFinalDraw(players, () => 0.1);
    expect(again.find((player) => player.id === 'b')?.drawBox).toBe(1);
    expect(again.find((player) => player.id === 'c')?.drawBox).toBeUndefined();
  });

  it('reads the server box and treats a new box as a roster change', () => {
    const player = participantFromRow({
      id: 't:user',
      tournament_id: 't',
      user_id: 'user',
      nickname: 'Аня',
      rating: 0,
      place: null,
      knockouts: 0,
      rubies_awarded: null,
      comment: null,
      arrived: true,
      draw_box: 10,
    });
    expect(player.drawBox).toBe(10);
  });

  it('keeps a seat in the comment when the draw column is empty', () => {
    const row = participantToRow('t', {
      id: 'user',
      nickname: 'Аня',
      rating: 0,
      comment: 'касса',
      arrived: true,
      drawBox: 12,
    });
    expect(row.comment).toBe('касса ⟦s:12⟧');
    const player = participantFromRow({
      id: 't:user',
      tournament_id: 't',
      user_id: 'user',
      nickname: 'Аня',
      rating: 0,
      place: null,
      knockouts: 0,
      rubies_awarded: null,
      comment: row.comment,
      arrived: true,
      draw_box: null,
    });
    expect(player.drawBox).toBe(12);
    expect(player.comment).toBe('касса');
  });

  it('fills only arrived players who have no seat', () => {
    const next = assignOpenFinalDrawBoxes([
      { id: 'a', arrived: true, drawBox: 1 },
      { id: 'b', arrived: true },
      { id: 'c', arrived: false },
    ], () => 0);
    expect(next?.find((player) => player.id === 'a')?.drawBox).toBe(1);
    const filled = next?.find((player) => player.id === 'b')?.drawBox;
    expect(filled).toBeGreaterThan(1);
    expect(filled).toBeLessThanOrEqual(27);
    expect(next?.find((player) => player.id === 'c')?.drawBox).toBeUndefined();
    expect(assignOpenFinalDrawBoxes([{ id: 'a', arrived: true, drawBox: 1 }])).toBeNull();
  });
});
