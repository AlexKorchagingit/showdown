import { supabase, logSupabaseError } from './supabase';
import { withRequestDeadline } from './network';
import { WINTER_THEME_ROW_ID, parseWinterOn } from './winterTheme';

let readBlocked = false;

/** `null` when the server could not be asked, so a blip does not turn the theme off. */
export async function loadWinterTheme(): Promise<boolean | null> {
  if (readBlocked) return null;
  const { data, error } = await withRequestDeadline(
    supabase
      .from('timer_sessions')
      .select('payload')
      .eq('id', WINTER_THEME_ROW_ID)
      .maybeSingle(),
    12_000,
  );
  if (error) {
    if (error.code === '42501' || error.code === 'PGRST301') readBlocked = true;
    logSupabaseError(error, 'winter theme');
    return null;
  }
  readBlocked = false;
  return parseWinterOn(data?.payload);
}

export async function saveWinterTheme(on: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('club_set_winter_theme', { p_on: on });
  if (error) {
    logSupabaseError(error, 'save winter theme');
    throw new Error('Не удалось сохранить зимнюю тему');
  }
  readBlocked = false;
  return parseWinterOn(data);
}
