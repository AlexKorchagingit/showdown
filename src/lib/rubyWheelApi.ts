import { supabase, logSupabaseError } from './supabase';
import { withRequestDeadline } from './network';
import { parseRubyWheelState, type RubyWheelState } from './rubyWheel';

const MISSING_API_CODES = new Set(['PGRST202', '404', '42883']);

export class RubyWheelUnavailableError extends Error {
  constructor() {
    super('Хранилище колеса ещё не создано на сервере.');
  }
}

function isMissingApi(error: { code?: string | null; message?: string | null }): boolean {
  if (MISSING_API_CODES.has(String(error.code ?? ''))) return true;
  const message = (error.message ?? '').toLowerCase();
  return message.includes('club_ruby_wheel_snapshot') || message.includes('club_save_ruby_wheel');
}

export async function loadRubyWheelSnapshot(): Promise<RubyWheelState> {
  const { data, error } = await withRequestDeadline(supabase.rpc('club_ruby_wheel_snapshot'), 15_000);
  if (error) {
    logSupabaseError(error, 'ruby wheel');
    if (isMissingApi(error)) throw new RubyWheelUnavailableError();
    throw new Error('Не удалось загрузить колесо. Проверьте связь и повторите.');
  }
  return parseRubyWheelState(data);
}

export async function saveRubyWheelSnapshot(state: RubyWheelState): Promise<RubyWheelState> {
  const { data, error } = await withRequestDeadline(
    supabase.rpc('club_save_ruby_wheel', { p_snapshot: state }),
    15_000,
  );
  if (error) {
    logSupabaseError(error, 'save ruby wheel');
    if (isMissingApi(error)) throw new RubyWheelUnavailableError();
    throw new Error(error.message || 'Не удалось сохранить колесо');
  }
  return parseRubyWheelState(data);
}
