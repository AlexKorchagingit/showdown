export const WINTER_THEME_ROW_ID = 'winter-theme';

export function parseWinterOn(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false;
  return (payload as { on?: unknown }).on === true;
}
