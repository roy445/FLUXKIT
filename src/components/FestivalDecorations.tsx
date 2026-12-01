// Festival decorations — visual only, no copy, no behaviour change.
// Rendered from the root layout on every page (inside
// FestivalThemeProvider, so the theme comes from context — the header
// picker, the admin-set server theme, or the date schedule).
// Christmas / Halloween use the WEIYUEN.DEV treatment: inline-SVG trees,
// CSS falling snow, twinkling string lights, moon, bats, pumpkins,
// cobwebs. The other festivals keep their existing emoji decorations.
// All decorative: pointer-events-none, aria-hidden, fixed inside a
// clipped container (body already uses overflow-x: hidden, so nothing
// here can widen the page). CSS/SVG only, no new images, no new
// dependencies; animations use transform/opacity only. The whole layer
// is hidden under prefers-reduced-motion (see globals.css).
// The decorations sit at z-30, under the sticky header (z-50) and under
// the announcement banner (relative z-40, opaque gradient) — they never
// cover banner text, header text, tool workspaces, buttons, inputs or
// results. The string lights are NOT fixed over the top of the viewport
// any more (that draped them across the banner): they now hang below the
// sticky header, rendered by FestivalBelowHeader in the root layout.
// No text of any kind is rendered here.
//
// NOTE: there used to be a timed "mystery code" chip (FestivalCodeLayer.tsx
// + src/lib/festival-code.ts). Removed 2026-12-01: the mystery code was
// never meant to be decorative fake lines — the real limited-time redeem
// code now shows inside the campaign banner itself (CampaignBanner +
// src/lib/redeem.ts). Do not re-add a decorative chip.
"use client";
import { useFestivalTheme } from "./FestivalThemeProvider";
import type { FestivalThemeConfig } from "@/lib/festival";

// Deterministic snowflake field (seeded, so server and client render the
// same flakes — no Math.random() at render time).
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
const SNOWFLAKES = (() => {
  const rand = mulberry32(20261201);
  return Array.from({ length: 22 }, () => ({
    left: Math.round(rand() * 96 + 2),
    size: Math.round(10 + rand() * 12),
    fall: Math.round(9 + rand() * 9),
    delay: Math.round(rand() * 12 * 10) / 10,
    sway: Math.round((2.4 + rand() * 2.4) * 10) / 10,
  }));
})();

// Inline-SVG evergreen tree: layered green tiers, cranberry + gold
// ornaments, gold star. No external files.
function ChristmasTree({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 170" className={className} aria-hidden="true" focusable="false">
      <polygon points="60,4 66,16 54,16" fill="#D4AF37" />
      <polygon points="60,18 88,62 32,62" fill="#2E9E63" />
      <polygon points="60,48 96,100 24,100" fill="#27875A" />
      <polygon points="60,82 104,138 16,138" fill="#1E7A4C" />
      <rect x="52" y="138" width="16" height="22" rx="2" fill="#7A4A2B" />
      <circle cx="48" cy="52" r="4" fill="#C0392B" />
      <circle cx="70" cy="58" r="4" fill="#D4AF37" />
      <circle cx="58" cy="88" r="4" fill="#C0392B" />
      <circle cx="80" cy="94" r="4" fill="#D4AF37" />
      <circle cx="42" cy="96" r="4" fill="#F5F0E6" />
      <circle cx="64" cy="122" r="4" fill="#D4AF37" />
      <circle cx="88" cy="126" r="4" fill="#C0392B" />
      <circle cx="36" cy="126" r="4" fill="#C0392B" />
    </svg>
  );
}

// Jack-o'-lantern: orange body with ridges, triangle eyes, jagged mouth.
function Pumpkin({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 100" className={className} aria-hidden="true" focusable="false">
      <path d="M58 8 Q 54 2 62 2 Q 66 8 60 14 Z" fill="#2E7D32" />
      <ellipse cx="60" cy="58" rx="52" ry="38" fill="#E86A17" />
      <path d="M38 24 Q 34 58 38 92 M60 20 Q 58 58 60 96 M82 24 Q 86 58 82 92" fill="none" stroke="#C85A10" strokeWidth="3" />
      <polygon points="42,46 54,46 48,58" fill="#3D2C1E" />
      <polygon points="66,46 78,46 72,58" fill="#3D2C1E" />
      <path d="M36 70 L 46 78 L 54 70 L 64 78 L 72 70 L 82 78 L 84 70 L 78 84 L 42 84 Z" fill="#3D2C1E" />
    </svg>
  );
}

// Flying bat silhouette (dark purple, wings flap via .fest-bat-flap).
function Bat({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 28" className={className} aria-hidden="true" focusable="false">
      <path
        d="M32 14 L 26 4 L 20 10 L 12 2 L 10 12 L 2 8 L 6 20 L 16 18 L 24 24 L 28 20 L 32 24 L 36 20 L 40 24 L 48 18 L 58 20 L 62 8 L 54 12 L 52 2 L 44 10 L 38 4 Z"
        fill="#2B2440"
      />
    </svg>
  );
}

// Corner cobweb: white fan lines, low opacity.
function Cobweb({ className, flip }: { className?: string; flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      style={flip ? { transform: "scaleX(-1)" } : undefined}
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="#FFFFFF" strokeWidth="1.4" opacity="0.55">
        <path d="M0 0 L 100 0 M0 0 L 0 100 M0 0 L 70 70 M0 0 L 100 34 M0 0 L 34 100" />
        <path d="M18 6 Q 30 20 12 30 M30 4 Q 48 22 26 44 M44 8 Q 62 30 44 58 M10 40 Q 26 52 40 66 M8 60 Q 24 70 44 84" />
      </g>
    </svg>
  );
}

function ChristmasDecor() {
  return (
    <>
      {/* Falling snow over the whole page. */}
      {SNOWFLAKES.map((f, i) => (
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
      {/* Christmas trees, bottom-left cluster (desktop only so they never
          cover footer links on a phone). */}
      <div className="absolute bottom-0 left-0 hidden md:block">
        <ChristmasTree className="h-44 w-32 lg:h-52 lg:w-40" />
      </div>
      <div className="absolute bottom-0 left-24 hidden lg:block">
        <ChristmasTree className="h-28 w-20" />
      </div>
      {/* One small tree bottom-right on wide screens only, clear of the
          dismiss-banner floating button (bottom-right, z-40). */}
      <div className="absolute bottom-0 right-40 hidden xl:block">
        <ChristmasTree className="h-24 w-[4.5rem]" />
      </div>
    </>
  );
}

// String lights + garland swag. Rendered BELOW the sticky header by
// FestivalBelowHeader (root layout), inside a zero-height relative
// wrapper — the garland hangs over the top of the page content without
// shifting layout, and never crosses the announcement banner or header.
// Previously this was fixed top-0 z-[60], which draped it across the
// banner text; that placement is gone.
export function ChristmasLights() {
  const bulbs = [
    { x: 60, y: 26, c: "#C0392B" },
    { x: 180, y: 40, c: "#D4AF37" },
    { x: 300, y: 26, c: "#1E7A4C" },
    { x: 420, y: 40, c: "#C0392B" },
    { x: 540, y: 26, c: "#D4AF37" },
    { x: 660, y: 40, c: "#1E7A4C" },
    { x: 780, y: 26, c: "#C0392B" },
    { x: 900, y: 40, c: "#D4AF37" },
    { x: 1020, y: 26, c: "#1E7A4C" },
    { x: 1140, y: 40, c: "#C0392B" },
    { x: 1260, y: 26, c: "#D4AF37" },
    { x: 1380, y: 40, c: "#1E7A4C" },
  ];
  return (
    // Garland swag hanging from the header's bottom edge. In-flow
    // (absolute inside FestivalBelowHeader's zero-height wrapper), so it
    // scrolls away with the page instead of floating over the banner.
    <div className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden" aria-hidden="true">
      <svg viewBox="0 0 1440 56" preserveAspectRatio="none" className="h-12 w-full sm:h-14">
        <path d="M0 2 Q 180 44 360 2 T 720 2 T 1080 2 T 1440 2" fill="none" stroke="#1E7A4C" strokeWidth="5" />
        {bulbs.map((b, i) => (
          <g key={i} className="fest-twinkle" style={{ animationDelay: `${(i % 4) * 0.4}s` }}>
            <circle cx={b.x} cy={b.y} r="10" fill={b.c} opacity="0.25" />
            <circle cx={b.x} cy={b.y} r="5" fill={b.c} />
          </g>
        ))}
      </svg>
    </div>
  );
}

function HalloweenDecor() {
  const bats = [
    { top: "12%", duration: 26, delay: 0 },
    { top: "20%", duration: 34, delay: 9 },
    { top: "8%", duration: 30, delay: 18 },
  ];
  return (
    <>
      {/* Pale moon, top-right, below the banner + sticky header. */}
      <div className="absolute right-6 top-28 h-16 w-16 rounded-full bg-[#FFE9A8] opacity-90 sm:right-10 sm:top-32 sm:h-20 sm:w-20">
        <span className="absolute left-3 top-4 h-3 w-3 rounded-full bg-[#F0D48A]" />
        <span className="absolute bottom-4 right-4 h-4 w-4 rounded-full bg-[#F0D48A]" />
      </div>
      {/* Cobwebs in the top corners. */}
      <Cobweb className="absolute left-0 top-0 h-24 w-24 opacity-70" />
      <Cobweb className="absolute right-0 top-0 h-24 w-24 opacity-70" flip />
      {/* Bats crossing the top of the page. */}
      {bats.map((b, i) => (
        <span
          key={i}
          className="fest-bat"
          style={{ right: "-8vw", top: b.top, animationDuration: `${b.duration}s`, animationDelay: `${b.delay}s` }}
        >
          <Bat className="fest-bat-flap h-7 w-16" />
        </span>
      ))}
      {/* Pumpkins, bottom corners (desktop only). */}
      <div className="absolute bottom-0 left-0 hidden md:block">
        <Pumpkin className="h-24 w-28 lg:h-28 lg:w-32" />
      </div>
      <div className="absolute bottom-0 right-40 hidden xl:block">
        <Pumpkin className="h-16 w-20" />
      </div>
    </>
  );
}

// Pre-existing decorations for the other festivals (emoji-based, kept
// as-is). They render from the same resolved theme config the banner
// already uses.
function LegacyFestivalDecor({ config }: { config: FestivalThemeConfig }) {
  return (
    <>
      {/* 1. 飄雪特效 (Snowflakes) */}
      {config.hasSnow && (
        <div className="absolute inset-0">
          {[...Array(26)].map((_, i) => {
            const left = (i * 3.8 + Math.sin(i) * 3) % 100;
            const delay = (i * 0.4) % 6;
            const duration = 4.5 + (i % 5);
            const size = 10 + (i % 14);
            const opacity = 0.4 + (i % 6) * 0.1;
            return (
              <span
                key={i}
                className="absolute text-white"
                style={{
                  left: `${left}%`,
                  top: "-20px",
                  fontSize: `${size}px`,
                  opacity,
                  animation: `snow-fall ${duration}s linear infinite`,
                  animationDelay: `${delay}s`,
                  filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.15))",
                }}
              >
                ❄
              </span>
            );
          })}
        </div>
      )}

      {/* 2. 新春燈籠與福字 (Lunar New Year) */}
      {config.hasLanterns && (
        <>
          <div className="absolute left-4 top-14 hidden md:flex flex-col items-center animate-wiggle">
            <span className="text-4xl filter drop-shadow-lg">🏮</span>
            <span className="rounded-full bg-red-600 text-amber-200 text-[10px] font-black px-1.5 py-0.5 mt-1 shadow-sm">
              迎春
            </span>
          </div>
          <div className="absolute right-4 top-14 hidden md:flex flex-col items-center animate-wiggle" style={{ animationDelay: "1s" }}>
            <span className="text-4xl filter drop-shadow-lg">🏮</span>
            <span className="rounded-full bg-red-600 text-amber-200 text-[10px] font-black px-1.5 py-0.5 mt-1 shadow-sm">
              納福
            </span>
          </div>
          <div className="absolute right-4 bottom-4 hidden md:block text-4xl animate-bounce-soft">
            🧧
          </div>
          <div className="absolute left-4 bottom-4 hidden md:block text-4xl animate-bounce-soft" style={{ animationDelay: "0.8s" }}>
            💰
          </div>
        </>
      )}

      {/* 4. 黑色星期五促銷霓虹光輝 (Black Friday) */}
      {config.key === "black_friday" && (
        <>
          <div className="absolute left-3 top-20 hidden md:block">
            <span className="rounded-2xl bg-black text-amber-400 font-black text-xs px-3 py-1.5 border border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.5)]">
              ⚡ 80% OFF
            </span>
          </div>
          <div className="absolute right-4 bottom-6 hidden md:block">
            <span className="rounded-2xl bg-black text-cyan-300 font-black text-xs px-3.5 py-1.5 border border-cyan-400 shadow-[0_0_15px_rgba(0,240,255,0.5)]">
              🔥 BLACK FRIDAY
            </span>
          </div>
        </>
      )}

      {/* 5. 跨年煙火與慶祝彩帶 (New Year / Confetti) */}
      {config.hasFireworks && (
        <>
          <div className="absolute left-8 top-16 hidden md:block text-3xl animate-twinkle">
            ✨
          </div>
          <div className="absolute right-10 top-20 hidden md:block text-4xl animate-twinkle" style={{ animationDelay: "1.4s" }}>
            🎆
          </div>
          <div className="absolute left-1/4 top-8 hidden lg:block text-2xl animate-twinkle" style={{ animationDelay: "0.7s" }}>
            ⭐
          </div>
        </>
      )}

      {/* 6. 雙十一購物節裝飾 */}
      {config.key === "double_11" && (
        <>
          <div className="absolute left-3 top-20 hidden md:block text-3xl animate-bounce-soft">
            🛍️
          </div>
          <div className="absolute right-4 bottom-4 hidden md:block">
            <span className="rounded-2xl bg-gradient-to-r from-pink-600 to-rose-600 text-white font-black text-xs px-3.5 py-1.5 shadow-lg">
              雙11狂歡 · 點數對折
            </span>
          </div>
        </>
      )}

      {/* 7. 雙十國慶彩帶 */}
      {config.key === "double_10" && (
        <>
          <div className="absolute left-4 top-16 hidden md:block text-3xl animate-wiggle">
            🇹🇼
          </div>
          <div className="absolute right-4 top-16 hidden md:block text-3xl animate-wiggle" style={{ animationDelay: "1s" }}>
            🎆
          </div>
        </>
      )}
    </>
  );
}

export function FestivalDecorations() {
  const { themeKey, config } = useFestivalTheme();
  if (themeKey === "default") return null;
  return (
    <>
      {/* Main layer: under the sticky header (z-50) and under the
          announcement banner (relative z-40, opaque gradient). The
          Christmas string lights live below the header instead — see
          FestivalBelowHeader. */}
      <div className="fest-decorations pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-hidden="true">
        {themeKey === "christmas" ? (
          <ChristmasDecor />
        ) : themeKey === "halloween" ? (
          <HalloweenDecor />
        ) : (
          <LegacyFestivalDecor config={config} />
        )}
      </div>
    </>
  );
}
