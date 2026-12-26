import { supabase } from './supabase';

export type MysteryDenominationStat = {
  denomination: number;
  total: number;
  remaining: number;
};

export type MysteryAdminParticipant = {
  id: string;
  nickname: string;
  user_id: string | null;
  entry_count: number;
  unit_count: number;
  used_attempts: number;
  remaining_attempts: number;
  points: number;
  results: number[];
  active_results: { id: string; denomination: number; created_at: string; entry_id: string }[];
  entries: { id: string; kind: 'entry' | 'rebuy'; busted: boolean; bust_reason: string | null }[];
};

export type MysteryAdminState = {
  tournament_id: string;
  state: string;
  registration_closed: boolean;
  drawing_enabled: boolean;
  drawing_started: boolean;
  first_draw_at: string | null;
  set_formed: boolean;
  entry_count: number;
  first_entry_count: number;
  rebuy_count: number;
  live_entry_count: number;
  envelope_count: number;
  point_budget: number;
  average: number;
  drawn_count: number;
  remaining_count: number;
  used_attempts: number;
  free_attempts: number;
  cashier_mismatch: boolean;
  frozen_mismatch: boolean;
  redraw: Record<string, boolean>;
  denominations: MysteryDenominationStat[];
  participants: MysteryAdminParticipant[];
};

export type MysteryPlayerResult = {
  id: string;
  denomination: number;
  created_at: string;
  can_redraw: boolean;
};

export type MysteryPlayerState = {
  tournament_id: string;
  state: string;
  registration_closed: boolean;
  drawing_enabled: boolean;
  participant_id: string | null;
  available_draws: number;
  blocked_reason: string | null;
  denominations: number[];
  points: number;
  results: MysteryPlayerResult[];
};

export type MysteryDrawResult = {
  result_id: string;
  attempt_id: string;
  denomination: number;
  can_redraw: boolean;
  points: number;
};

function rpcError(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

export async function loadMysteryAdminState(tournamentId: string): Promise<MysteryAdminState> {
  const { data, error } = await supabase.rpc('club_mystery_admin_state', { p_tournament_id: tournamentId });
  if (error) rpcError(error, 'Не удалось загрузить конверты');
  return data as MysteryAdminState;
}

export async function loadMysteryPlayerState(tournamentId: string): Promise<MysteryPlayerState> {
  const { data, error } = await supabase.rpc('club_mystery_player_state', { p_tournament_id: tournamentId });
  if (error) rpcError(error, 'Не удалось загрузить конверты');
  return data as MysteryPlayerState;
}

export async function loadMysteryTotals(tournamentId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('club_mystery_totals', { p_tournament_id: tournamentId });
  if (error || !Array.isArray(data)) return {};
  const totals: Record<string, number> = {};
  for (const row of data as { participant_id?: string; points?: number }[]) {
    if (row.participant_id) totals[row.participant_id] = Number(row.points) || 0;
  }
  return totals;
}

export async function closeMysteryRegistration(tournamentId: string, confirm: boolean): Promise<MysteryAdminState> {
  const { data, error } = await supabase.rpc('club_mystery_close_registration', {
    p_tournament_id: tournamentId,
    p_confirm: confirm,
  });
  if (error) rpcError(error, 'Не удалось закрыть регистрацию');
  return data as MysteryAdminState;
}

export async function rebuildMysterySet(tournamentId: string): Promise<MysteryAdminState> {
  const { data, error } = await supabase.rpc('club_mystery_rebuild', {
    p_tournament_id: tournamentId,
    p_confirm: true,
  });
  if (error) rpcError(error, 'Не удалось пересобрать конверты');
  return data as MysteryAdminState;
}

export async function setMysteryDrawing(tournamentId: string, enabled: boolean): Promise<MysteryAdminState> {
  const { data, error } = await supabase.rpc('club_mystery_set_drawing', {
    p_tournament_id: tournamentId,
    p_enabled: enabled,
  });
  if (error) rpcError(error, 'Не удалось изменить вытягивание');
  return data as MysteryAdminState;
}

export async function setMysteryRedraw(
  tournamentId: string,
  denomination: number,
  allowed: boolean,
): Promise<MysteryAdminState> {
  const { data, error } = await supabase.rpc('club_mystery_set_redraw', {
    p_tournament_id: tournamentId,
    p_denomination: denomination,
    p_allowed: allowed,
  });
  if (error) rpcError(error, 'Не удалось сохранить правило перетягивания');
  return data as MysteryAdminState;
}

export async function markMysteryBust(
  tournamentId: string,
  entryId: string,
  busted: boolean,
): Promise<MysteryAdminState> {
  const { data, error } = await supabase.rpc('club_mystery_mark_bust', {
    p_tournament_id: tournamentId,
    p_entry_id: entryId,
    p_busted: busted,
  });
  if (error) rpcError(error, 'Не удалось отметить стек');
  return data as MysteryAdminState;
}

export async function drawMysteryEnvelope(tournamentId: string, requestId: string): Promise<MysteryDrawResult> {
  const { data, error } = await supabase.rpc('club_mystery_draw', {
    p_tournament_id: tournamentId,
    p_request_id: requestId,
  });
  if (error) rpcError(error, 'Не удалось вытянуть конверт');
  return data as MysteryDrawResult;
}

export async function drawMysteryEnvelopeFor(
  tournamentId: string,
  participantId: string,
  requestId: string,
): Promise<MysteryDrawResult> {
  const { data, error } = await supabase.rpc('club_mystery_admin_draw', {
    p_tournament_id: tournamentId,
    p_participant_id: participantId,
    p_request_id: requestId,
  });
  if (error) rpcError(error, 'Не удалось вытянуть конверт');
  return data as MysteryDrawResult;
}

export async function redrawMysteryEnvelope(
  tournamentId: string,
  resultId: string,
  requestId: string,
  admin: boolean,
): Promise<MysteryDrawResult> {
  const { data, error } = await supabase.rpc(admin ? 'club_mystery_admin_redraw' : 'club_mystery_redraw', {
    p_tournament_id: tournamentId,
    p_result_id: resultId,
    p_request_id: requestId,
  });
  if (error) rpcError(error, 'Не удалось перетянуть конверт');
  return data as MysteryDrawResult;
}

export async function cancelMysteryResult(
  resultId: string,
  reason: string,
  requestId: string,
): Promise<MysteryAdminState> {
  const { data, error } = await supabase.rpc('club_mystery_cancel', {
    p_result_id: resultId,
    p_reason: reason,
    p_request_id: requestId,
  });
  if (error) rpcError(error, 'Не удалось отменить результат');
  return data as MysteryAdminState;
}
