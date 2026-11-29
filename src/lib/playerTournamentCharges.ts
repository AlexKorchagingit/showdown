import { ledgerChargeId } from './guestPlayer';
import type { Transaction } from '../types/finance';

/** Every cashier row for one seat in one tournament (active or already voided). */
export function playerTournamentCharges(
  transactions: readonly Transaction[],
  tournamentId: string,
  userId: string | null | undefined,
): Transaction[] {
  const uid = ledgerChargeId(userId ?? '');
  if (!uid || !tournamentId.trim()) return [];
  return transactions.filter(
    (tx) => tx.tournamentId === tournamentId && tx.userId === uid,
  );
}
