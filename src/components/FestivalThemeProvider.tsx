// Festival theme state — admin-only.
// Resolves the effective theme from two inputs, in priority order:
//   1. the admin-set server theme from /api/festival
//   2. the date-based schedule (Halloween Oct 1–31, Christmas Dec 1–26)
// Visitors cannot change the theme: the header picker was removed
// 2026-12-01 and any stored visitor choice in localStorage is ignored
// (the stale key is deleted on mount so it can never override admin).
// The resolved key is exposed via context AND as a `data-festival`
// attribute on a wrapper div (display: contents, so it adds no box) —
// globals.css scopes the Christmas/Halloween palette overrides to it.
// The campaign banner keeps its own server config (promo codes are real
// and tied to the actual festival), so the admin theme drives
// decorations, the timed code layer and the palette only — never the
// banner promos directly.
//
// SSR/hydration: the first render uses no server theme, so server and
// client both resolve from the date rule — no mismatch. The
// /api/festival fetch only refines it after mount.
"use client";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  FESTIVAL_CHOICE_STORAGE_KEY,
  FESTIVAL_THEMES,
  parseScheduleOverrides,
  resolveFestivalTheme,
  type FestivalScheduleOverrides,
  type FestivalThemeConfig,
  type FestivalThemeKey,
} from "@/lib/festival";

interface FestivalThemeContextValue {
  themeKey: FestivalThemeKey;
  config: FestivalThemeConfig;
}

const FestivalThemeContext = createContext<FestivalThemeContextValue>({
  themeKey: "default",
  config: FESTIVAL_THEMES.default,
});

export function useFestivalTheme(): FestivalThemeContextValue {
  return useContext(FestivalThemeContext);
}

export function FestivalThemeProvider({ children }: { children: ReactNode }) {
  const [serverTheme, setServerTheme] = useState<FestivalThemeKey | null>(null);
  // 管理員在後台自訂的排程窗口（沒有就用預設窗口）。日期一律用訪客
  // 本地日期算，和 SSR 首屏的日期規則一致。
  const [scheduleOverrides, setScheduleOverrides] = useState<FestivalScheduleOverrides>({});
  // 排程管理正在進行中的主題（/api/festival 算好回傳）：手動指定贏它，
  // 它贏日期自動排程。沒有排程時為 null，不動既有機制。
  const [scheduledTheme, setScheduledTheme] = useState<FestivalThemeKey | null>(null);

  useEffect(() => {
    // Clean up the retired visitor-choice key: a stale stored choice must
    // never override the admin theme. (The key is only removed, never read.)
    try {
      window.localStorage.removeItem(FESTIVAL_CHOICE_STORAGE_KEY);
    } catch {
      // storage unavailable (private mode, etc.) — nothing to clean.
    }
    fetch("/api/festival")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const key = d?.currentTheme as FestivalThemeKey | undefined;
        if (key && FESTIVAL_THEMES[key]) setServerTheme(key);
        setScheduleOverrides(parseScheduleOverrides(d?.scheduleOverrides));
        const scheduled = d?.scheduledTheme as FestivalThemeKey | undefined;
        if (scheduled && FESTIVAL_THEMES[scheduled]) setScheduledTheme(scheduled);
      })
      .catch(() => {
        // No database / offline — the date rule still resolves a theme.
      });
  }, []);

  const themeKey = useMemo(
    () => resolveFestivalTheme(serverTheme, new Date(), scheduleOverrides, scheduledTheme),
    [serverTheme, scheduleOverrides, scheduledTheme],
  );
  const config = FESTIVAL_THEMES[themeKey];

  // Mirror the theme onto <html> as well: the whole-page background
  // (html/body rules in globals.css) needs the attribute on an ancestor
  // of <body>, which the wrapper div's data-festival cannot select.
  // The wrapper keeps its own attribute for SSR (no flash for the
  // descendant overrides); this effect only adds the <html> copy.
  useEffect(() => {
    document.documentElement.dataset.festival = themeKey;
    return () => {
      delete document.documentElement.dataset.festival;
    };
  }, [themeKey]);

  const value = useMemo(() => ({ themeKey, config }), [themeKey, config]);

  return (
    <FestivalThemeContext.Provider value={value}>
      <div data-festival={themeKey} className="contents">
        {children}
      </div>
    </FestivalThemeContext.Provider>
  );
}
