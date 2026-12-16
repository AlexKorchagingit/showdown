import { describe, expect, it } from 'vitest';
import { alignBustOutPlaces } from './bustOutPlaces';
import { localRosterEditsLost, rebaseParticipantRoster, rosterSeatKey } from './participantRoster';
import type { Participant } from '../types/tournament';

function player(id: string, patch: Partial<Participant> = {}): Participant {
  return { id, nickname: id, rating: 0, arrived: true, ...patch };
}

const tournamentId = 't-live';

describe('rebaseParticipantRoster', () => {
  it('deletes one cashier seat without dropping server-only players or bust-outs', () => {
    const previous = [
      player('keep', { place: 10 }),
      player('gone'),
      player('still'),
    ];
    const next = previous.filter((row) => row.id !== 'gone');
    const baseline = [
      player('keep', { place: 12, arrived: true }),
      player('gone'),
      player('still', { arrived: true }),
      player('late-reg', { arrived: false }),
      player('also-busted', { place: 11 }),
    ];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    expect(rebased.map((row) => row.id).sort()).toEqual(
      ['also-busted', 'keep', 'late-reg', 'still'].sort(),
    );
    expect(rebased.find((row) => row.id === 'keep')?.place).toBe(12);
    expect(rebased.find((row) => row.id === 'also-busted')?.place).toBe(11);
    expect(rebased.find((row) => row.id === 'late-reg')?.arrived).toBe(false);
    const aligned = alignBustOutPlaces(rebased, { isClosed: false });
    expect(aligned.find((row) => row.id === 'keep')?.place).toBe(3);
    expect(aligned.find((row) => row.id === 'also-busted')?.place).toBe(2);
  });

  it('does not un-arrive or un-place players when a stale screen only deletes one seat', () => {
    const previous = [
      player('a'),
      player('b', { place: 8, arrived: false }),
      player('c', { arrived: false }),
    ];
    const next = [player('a'), player('b', { place: 8, arrived: false })];
    const baseline = [
      player('a', { arrived: true }),
      player('b', { place: 9, arrived: true }),
      player('c', { arrived: true }),
    ];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    expect(rebased).toHaveLength(2);
    expect(rebased.find((row) => row.id === 'a')?.arrived).toBe(true);
    expect(rebased.find((row) => row.id === 'b')).toMatchObject({ place: 9, arrived: true });
  });

  it('keeps a guest bind as remove+add so the seat can reuse the old row', () => {
    const previous = [player('guest-ivan', { userId: null, arrived: true })];
    const next = [player('user-1', { userId: 'user-1', arrived: true, nickname: 'Ivan', place: 7 })];
    const baseline = [player('guest-ivan', { userId: null, arrived: true, place: 7 })];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    expect(rebased).toHaveLength(1);
    expect(rebased[0]).toMatchObject({ id: 'user-1', userId: 'user-1', nickname: 'Ivan', place: 7 });
  });

  it('does not treat another phone\'s check as a lost local edit', () => {
    const previous = [player('mine', { arrived: false }), player('theirs', { arrived: false })];
    const next = [player('mine', { arrived: true }), player('theirs', { arrived: false })];
    const desired = [player('mine', { arrived: true }), player('theirs', { arrived: true })];
    const saved = [player('mine', { arrived: true }), player('theirs', { arrived: true })];
    expect(localRosterEditsLost(tournamentId, previous, next, desired, saved)).toBe(false);
    const rejected = [player('mine', { arrived: false }), player('theirs', { arrived: true })];
    expect(localRosterEditsLost(tournamentId, previous, next, desired, rejected)).toBe(true);
  });

  it('keeps an unsaved arrival and still shows a check from another phone', () => {
    const confirmed = [
      player('mine', { arrived: false }),
      player('theirs', { arrived: false }),
    ];
    const latest = [
      player('mine', { arrived: true }),
      player('theirs', { arrived: false }),
    ];
    const remote = [
      player('mine', { arrived: false, comment: 'сервер' }),
      player('theirs', { arrived: true }),
    ];
    const shown = rebaseParticipantRoster(tournamentId, confirmed, latest, remote);
    expect(shown.find((row) => row.id === 'mine')).toMatchObject({
      arrived: true,
      comment: 'сервер',
    });
    expect(shown.find((row) => row.id === 'theirs')?.arrived).toBe(true);
  });

  it('applies an arrived tick from the lobby onto the live row', () => {
    const previous = [player('a', { arrived: false }), player('b', { arrived: true, place: 4 })];
    const next = [player('a', { arrived: true }), player('b', { arrived: true, place: 4 })];
    const baseline = [
      player('a', { arrived: false, comment: 'должен' }),
      player('b', { arrived: true, place: 5 }),
    ];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    expect(rebased.find((row) => row.id === 'a')).toMatchObject({
      arrived: true,
      comment: 'должен',
    });
    expect(rebased.find((row) => row.id === 'b')?.place).toBe(5);
  });

  it('keeps a newly drawn seat when rebasing onto the server roster', () => {
    const previous = [player('a', { arrived: true })];
    const next = [player('a', { arrived: true, drawBox: 4 })];
    const baseline = [player('a', { arrived: true, comment: 'касса' })];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    expect(rebased[0]).toMatchObject({ drawBox: 4, comment: 'касса', arrived: true });
  });

  it('keeps an early-stack switch when the roster is saved over the live list', () => {
    const previous = [player('a', { arrived: true, stackBoost: false })];
    const next = [player('a', { arrived: true, stackBoost: true })];
    const baseline = [player('a', { arrived: true, stackBoost: false, comment: 'касса' })];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    expect(rebased.find((row) => row.id === 'a')).toMatchObject({
      stackBoost: true,
      comment: 'касса',
    });
  });

  it('keeps a boss flag when the roster is saved over the live list', () => {
    const previous = [player('a', { arrived: true, isBoss: false })];
    const next = [player('a', { arrived: true, isBoss: true })];
    const baseline = [player('a', { arrived: true, isBoss: false, comment: 'касса' })];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    expect(rebased.find((row) => row.id === 'a')).toMatchObject({
      isBoss: true,
      comment: 'касса',
    });
  });

  it('does not let concurrent boss taps stack past the quota', () => {
    const field = [
      player('a', { arrived: true }),
      player('b', { arrived: true }),
      player('c', { arrived: true }),
    ];
    // First save already put A on the live list.
    const baseline = [
      player('a', { arrived: true, isBoss: true }),
      player('b', { arrived: true }),
      player('c', { arrived: true }),
    ];
    // Stale client still thinks nobody was a boss, then marks B and C.
    const previous = field;
    const next = [
      player('a', { arrived: true }),
      player('b', { arrived: true, isBoss: true }),
      player('c', { arrived: true, isBoss: true }),
    ];
    const rebased = rebaseParticipantRoster(tournamentId, previous, next, baseline);
    const bosses = rebased.filter((row) => row.isBoss === true).map((row) => row.id);
    expect(bosses).toEqual(['a', 'b']);
  });

  it('matches bound seats by user id even when client ids differ in shape', () => {
    expect(
      rosterSeatKey({ id: `${tournamentId}:u1`, userId: 'u1' }, tournamentId),
    ).toBe(rosterSeatKey({ id: 'u1', userId: 'u1' }, tournamentId));
  });
});
