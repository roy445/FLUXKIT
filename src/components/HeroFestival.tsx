// Festival treatment for the homepage hero — visual only, no copy
// changes to the hero itself, no behaviour change.
// Rendered from the hero section in src/app/page.tsx, inside the
// provider, so the theme comes from context (admin server theme or the
// date schedule). Default theme renders nothing: the hero stays exactly
// as it is when no festival is active.
//
// Three pieces, all behind or beside the hero content — never over it:
//   1. HeroFestivalBadge — a small festive pill ("🎄 聖誕限定" etc.)
//      next to the ALL-IN-ONE pill, in the theme accent colour.
//   2. HeroFestivalSnow — gentle snowfall confined to the hero, for
//      themes with snow (Christmas). It lives INSIDE the hero section
//      (absolute inset-0, overflow hidden by the section), behind the
//      hero content: the page-wide snow sits at -z-10 behind the page,
//      so it never shows through the hero's white background — the hero
//      needs its own flakes. Same seeded field as the page snow, fewer
//      flakes, same keyframes. The container carries .fest-decorations
//      so the whole layer hides under prefers-reduced-motion.
//   3. HeroFestivalGlow — a third glow wash at the hero's bottom-left,
//      in the festival's third palette colour (Christmas red, Halloween
//      purple, LNY deep red). The two existing glows already remap to
//      the theme's first two colours; this completes the triad.
// No Christmas trees: they were removed 2026-12-03 at Wei's request
// (ugly) and must not come back here either.
"use client";
import { useFestivalTheme } from "./FestivalThemeProvider";
import type { FestivalThemeKey } from "@/lib/festival";

// Deterministic snowfall (seeded, so server and client render the same
// flakes — no Math.random() at render time). Different seed from the
// page-wide snow so the two fields do not mirror each other.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const HERO_SNOWFLAKES = (() => {
  const rand = mulberry32(20261204);
  return Array.from({ length: 16 }, () => ({
    left: Math.round(rand() * 96 + 2),
    size: Math.round(10 + rand() * 12),
    fall: Math.round(11 + rand() * 10),
    delay: Math.round(rand() * 14 * 10) / 10,
    sway: Math.round((2.4 + rand() * 2.4) * 10) / 10,
  }));
})();

const BADGE_EMOJI: Partial<Record<FestivalThemeKey, string>> = {
  christmas: "🎄",
  halloween: "🎃",
  lunar_new_year: "🏮",
  black_friday: "⚡",
  double_10: "🇹🇼",
  double_11: "🛍️",
  new_year: "🎆",
};

// Third glow colour per theme (the first two glows already remap via
// the token overrides in globals.css). Falls back to the theme accent
// colour at low opacity for themes without an entry.
const GLOW_COLORS: Partial<Record<FestivalThemeKey, string>> = {
  christmas: "rgba(220, 38, 38, 0.12)",
  halloween: "rgba(124, 58, 237, 0.14)",
  lunar_new_year: "rgba(127, 29, 29, 0.12)",
};

export function HeroFestivalBadge() {
  const { themeKey, config } = useFestivalTheme();
  if (themeKey === "default") return null;
  return (
    <span
      data-hero-fest-badge
      className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-black text-white shadow-xs"
      style={{ backgroundColor: config.accentColor }}
    >
      <span aria-hidden="true">{BADGE_EMOJI[themeKey] ?? "✦"}</span>
      {config.tag}
    </span>
  );
}

export function HeroFestivalSnow() {
  const { config } = useFestivalTheme();
  if (!config.hasSnow) return null;
  return (
    <div
      className="fest-decorations pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden="true"
    >
      {HERO_SNOWFLAKES.map((f, i) => (
        <span
          key={i}
          className="fest-snow"
          style={{ left: `${f.left}%`, animationDuration: `${f.fall}s`, animationDelay: `${f.delay}s` }}
        >
          <span className="fest-snow-sway" style={{ fontSize: f.size, animationDuration: `${f.sway}s` }}>
            ❄
          </span>
        </span>
      ))}
    </div>
  );
}

export function HeroFestivalGlow() {
  const { themeKey, config } = useFestivalTheme();
  if (themeKey === "default") return null;
  const color = GLOW_COLORS[themeKey] ?? `${config.accentColor}1F`;
  return (
    <div
      className="hero-fest-glow pointer-events-none absolute -bottom-10 left-[-4%] h-72 w-72 rounded-full blur-[120px]"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}
