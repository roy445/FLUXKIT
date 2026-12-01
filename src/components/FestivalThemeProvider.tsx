// Visitor-facing festival theme state (header picker + auto schedule).
// Resolves the effective theme from three inputs, in priority order:
//   1. the visitor's choice (localStorage, default "auto")
//   2. the admin-set server theme from /api/festival (auto mode only)
//   3. the date-based schedule (Halloween Oct 1–31, Christmas Dec 1–26)
// The resolved key is exposed via context AND as a `data-festival`
// attribute on a wrapper div (display: contents, so it adds no box) —
// globals.css scopes the Christmas/Halloween palette overrides to it.
// The campaign banner keeps its own server config (promo codes are real
// and tied to the actual festival), so the picker drives decorations,
// the timed code layer and the palette only — never the banner promos.
//
// SSR/hydration: the first render uses choice "auto" + no server theme,
// so server and client both resolve from the date rule — no mismatch.
// localStorage / the /api/festival fetch only refine it after mount.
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
  FESTIVAL_THEMES,
  FESTIVAL_CHOICE_STORAGE_KEY,
  parseFestivalChoice,
  resolveFestivalTheme,
  type FestivalThemeChoice,
  type FestivalThemeConfig,
  type FestivalThemeKey,
} from "@/lib/festival";

interface FestivalThemeContextValue {
  themeKey: FestivalThemeKey;
  config: FestivalThemeConfig;
  choice: FestivalThemeChoice;
  setChoice: (choice: FestivalThemeChoice) => void;
}

const FestivalThemeContext = createContext<FestivalThemeContextValue>({
  themeKey: "default",
  config: FESTIVAL_THEMES.default,
  choice: "auto",
  setChoice: () => {},
});

export function useFestivalTheme(): FestivalThemeContextValue {
  return useContext(FestivalThemeContext);
}

export function FestivalThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<FestivalThemeChoice>("auto");
  const [serverTheme, setServerTheme] = useState<FestivalThemeKey | null>(null);

  useEffect(() => {
    // The stored choice can only be read on the client after mount: the
    // server has no localStorage, so reading it during render would make
    // the first client render differ from the SSR HTML (hydration
    // mismatch). The post-mount sync is intentional; React bails out
    // when the stored value is already "auto", so it re-renders at most
    // once, only when a non-auto choice was stored.
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setChoiceState(parseFestivalChoice(window.localStorage.getItem(FESTIVAL_CHOICE_STORAGE_KEY)));
    } catch {
      // storage unavailable (private mode, etc.) — stay on "auto".
    }
    fetch("/api/festival")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const key = d?.currentTheme as FestivalThemeKey | undefined;
        if (key && FESTIVAL_THEMES[key]) setServerTheme(key);
      })
      .catch(() => {
        // No database / offline — the date rule still resolves a theme.
      });
  }, []);

  const themeKey = useMemo(
    () => resolveFestivalTheme(choice, serverTheme, new Date()),
    [choice, serverTheme],
  );
  const config = FESTIVAL_THEMES[themeKey];

  const setChoice = (next: FestivalThemeChoice) => {
    setChoiceState(next);
    try {
      window.localStorage.setItem(FESTIVAL_CHOICE_STORAGE_KEY, next);
    } catch {
      // ignore storage failures — the in-memory choice still applies.
    }
  };

  const value = useMemo(
    () => ({ themeKey, config, choice, setChoice }),
    [themeKey, config, choice],
  );

  return (
    <FestivalThemeContext.Provider value={value}>
      <div data-festival={themeKey} className="contents">
        {children}
      </div>
    </FestivalThemeContext.Provider>
  );
}
