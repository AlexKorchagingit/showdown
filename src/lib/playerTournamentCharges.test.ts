import { describe, expect, it } from 'vitest';
import { playerTournamentCharges } from './playerTournamentCharges';
import type { Transaction } from '../types/finance';

function tx(partial: Partial<Transaction> & Pick<Transaction, 'id'>): Transaction {
  return {
    tournamentId: 'night',
    userId: 'alex',
    type: 'buy-in',
    amount: 1000,
    status: 'unpaid',
    date: '2026-11-30T12:00:00.000Z',
    comment: '',
    isDealer: false,
    dealerHours: 0,
    ...partial,
  };
}

describe('playerTournamentCharges', () => {
  it('returns every row for the seat in that tournament', () => {
    const rows = [
      tx({ id: 'a', type: 'buy-in' }),
      tx({ id: 'b', type: 'rebuy', amount: 1000 }),
      tx({ id: 'c', type: 'ticket', amount: 0, status: 'paid' }),
      tx({ id: 'd', tournamentId: 'other' }),
      tx({ id: 'e', userId: 'other' }),
    ];
    expect(playerTournamentCharges(rows, 'night', 'alex').map((row) => row.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('matches guest seats by guest key', () => {
    const rows = [tx({ id: 'g1', userId: 'guest-ivan', type: 'rebuy' })];
    expect(playerTournamentCharges(rows, 'night', 'night:guest-ivan').map((row) => row.id)).toEqual([
      'g1',
    ]);
  });

  it('returns nothing for a blank payer', () => {
    expect(playerTournamentCharges([tx({ id: 'a' })], 'night', '  ')).toEqual([]);
  });
});
