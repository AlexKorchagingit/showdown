import { supabase } from './supabase';

export type SavedTournamentOverlay = {
  guarantee: number;
  overlayBase?: number;
  /** Missing when the copy lock was cleared and the night inherits the series rate. */
  overlayPerHead?: number;
  guaranteeLocked: boolean;
};

export async function saveTournamentOverlay(
  tournamentId: string,
  base: number,
  /** `null` clears the copy lock so the night inherits the series rate. */
  perHead: number | null,
): Promise<SavedTournamentOverlay> {
  const { data, error } = await supabase.rpc('club_save_tournament_overlay', {
    p_tournament_id: tournamentId,
    p_base: base,
    p_per_head: perHead,
  });
  if (error || !data || typeof data !== 'object') {
    throw new Error(error?.message || 'Не удалось сохранить оверлей');
  }
  const row = data as {
    guarantee?: number;
    overlay_base?: number | null;
    overlay_per_head?: number | null;
    guarantee_locked?: boolean;
  };
  if (typeof row.guarantee !== 'number') {
    throw new Error('Сервер не подтвердил оверлей');
  }
  if (row.overlay_per_head != null && typeof row.overlay_per_head !== 'number') {
    throw new Error('Сервер не подтвердил оверлей');
  }
  if (
    typeof row.overlay_per_head === 'number'
    && row.overlay_per_head > 0
    && typeof row.overlay_base !== 'number'
  ) {
    throw new Error('Сервер не подтвердил оверлей');
  }
  return {
    guarantee: row.guarantee,
    overlayBase: typeof row.overlay_base === 'number' ? row.overlay_base : undefined,
    overlayPerHead:
      typeof row.overlay_per_head === 'number' ? row.overlay_per_head : undefined,
    guaranteeLocked: row.guarantee_locked === true,
  };
}
