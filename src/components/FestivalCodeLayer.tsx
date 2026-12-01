// Timed mystery-code easter egg at the announcement strip — same
// behaviour as WEIYUEN.DEV. A short developer one-liner fades in at the
// top announcement strip every ~25–40 s (randomised), stays ~4–6 s, then
// fades out — one line at a time, never overlapping anything interactive.
// First line appears ~9 s after load so visitors notice it once without
// waiting a full cycle.
// Client component (timers + state). It lives in the root layout as a
// sibling of CampaignBanner inside a relative wrapper, positioned just
// below the banner strip (absolute, so it never shifts layout): it never
// covers the banner message or controls, and when the banner is
// dismissed or unconfigured the wrapper collapses and the chip pops out
// at the same top strip on its own. It is pointer-events-none,
// aria-hidden, and hidden entirely under prefers-reduced-motion
// (globals.css .fest-code-layer rule + the matchMedia guard below).
// Timing and lines live in src/lib/festival-code.ts — tune them there.
// Festive themes only (Christmas / Halloween).
"use client";
import { useEffect, useState } from "react";
import {
  FIRST_DELAY_MS,
  MAX_INTERVAL_MS,
  MAX_VISIBLE_MS,
  MIN_INTERVAL_MS,
  MIN_VISIBLE_MS,
  randomInRange,
  snippetsFor,
} from "@/lib/festival-code";
import { useFestivalTheme } from "./FestivalThemeProvider";

export function FestivalCodeLayer() {
  const { themeKey } = useFestivalTheme();
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);
  const snippets = snippetsFor(themeKey);

  useEffect(() => {
    if (themeKey !== "christmas" && themeKey !== "halloween") return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let showTimer: ReturnType<typeof setTimeout> | undefined;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const schedule = (delayMs: number) => {
      showTimer = setTimeout(() => {
        if (cancelled) return;
        setIndex((i) => (i + 1 + Math.floor(Math.random() * (snippets.length - 1))) % snippets.length);
        setVisible(true);
        hideTimer = setTimeout(() => {
          if (cancelled) return;
          setVisible(false);
          schedule(randomInRange(MIN_INTERVAL_MS, MAX_INTERVAL_MS));
        }, randomInRange(MIN_VISIBLE_MS, MAX_VISIBLE_MS));
      }, delayMs);
    };
    schedule(FIRST_DELAY_MS);
    return () => {
      cancelled = true;
      if (showTimer) clearTimeout(showTimer);
      if (hideTimer) clearTimeout(hideTimer);
    };
    // snippets.length is stable per theme; re-schedule if the theme changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey]);

  if (themeKey !== "christmas" && themeKey !== "halloween") return null;

  return (
    <div
      className={`fest-code-layer pointer-events-none absolute left-1/2 top-full z-[60] mt-1 w-max max-w-[92vw] -translate-x-1/2 rounded-full bg-[#1F2937]/85 px-3.5 py-1.5 font-mono text-[11px] text-[#E5E7EB] shadow-lg transition-opacity duration-700 sm:text-xs ${
        visible ? "opacity-90" : "opacity-0"
      }`}
      aria-hidden="true"
    >
      <span className="truncate">{snippets[index]}</span>
    </div>
  );
}
