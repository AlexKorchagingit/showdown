import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { supabase } from '../lib/supabase';
import { WINTER_THEME_ROW_ID, parseWinterOn } from '../lib/winterTheme';
import { loadWinterTheme, saveWinterTheme } from '../lib/winterThemeApi';

const POLL_MS = 20_000;

type WinterThemeValue = {
  enabled: boolean;
  saving: boolean;
  setWinterTheme: (on: boolean) => Promise<boolean>;
};

const WinterThemeContext = createContext<WinterThemeValue | null>(null);

const OFF: WinterThemeValue = {
  enabled: false,
  saving: false,
  setWinterTheme: async () => false,
};

export function WinterThemeProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    const on = await loadWinterTheme();
    if (on != null) setEnabled(on);
  }, []);

  useEffect(() => {
    void refresh();
    const channel = supabase
      .channel('winter-theme')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'timer_sessions',
          filter: `id=eq.${WINTER_THEME_ROW_ID}`,
        },
        (event) => {
          const row = event.new as { payload?: unknown };
          if (row && typeof row === 'object') setEnabled(parseWinterOn(row.payload));
        },
      )
      .subscribe();
    const timer = window.setInterval(() => {
      void refresh();
    }, POLL_MS);
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  const setWinterTheme = useCallback(async (on: boolean) => {
    setSaving(true);
    try {
      setEnabled(await saveWinterTheme(on));
      return true;
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Не удалось сохранить зимнюю тему');
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const value = useMemo(
    () => ({ enabled, saving, setWinterTheme }),
    [enabled, saving, setWinterTheme],
  );

  return <WinterThemeContext.Provider value={value}>{children}</WinterThemeContext.Provider>;
}

export function useWinterTheme(): WinterThemeValue {
  return useContext(WinterThemeContext) ?? OFF;
}
