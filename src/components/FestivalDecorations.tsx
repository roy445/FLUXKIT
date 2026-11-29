"use client";
import { useEffect, useState } from "react";
import { FESTIVAL_THEMES, type FestivalThemeConfig, type FestivalThemeKey } from "@/lib/festival";

export function FestivalDecorations() {
  const [theme, setTheme] = useState<FestivalThemeConfig | null>(null);

  useEffect(() => {
    fetch("/api/festival")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.config && setTheme(d.config))
      .catch(() => {});
  }, []);

  if (!theme || theme.key === "default") return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden select-none">
      {/* 1. 聖誕節飄雪特效 (Snowflakes) */}
      {theme.hasSnow && (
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

      {/* 聖誕角落裝飾：聖誕樹與鈴鐺 */}
      {theme.key === "christmas" && (
        <>
          <div className="absolute left-2 bottom-3 hidden md:block text-4xl filter drop-shadow-md animate-bounce-soft">
            🎄
          </div>
          <div className="absolute right-3 top-20 hidden md:block text-3xl filter drop-shadow-md animate-wiggle">
            🔔
          </div>
        </>
      )}

      {/* 2. 新春燈籠與福字 (Lunar New Year) */}
      {theme.hasLanterns && (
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

      {/* 3. 萬聖節蝙蝠與南瓜 (Halloween) */}
      {theme.hasBats && (
        <>
          <div className="absolute left-6 top-20 hidden md:block text-3xl animate-float">
            🦇
          </div>
          <div className="absolute right-12 top-24 hidden md:block text-2xl animate-float2" style={{ animationDelay: "1.2s" }}>
            🦇
          </div>
          <div className="absolute left-3 bottom-3 hidden md:block text-4xl animate-bounce-soft">
            🎃
          </div>
          <div className="absolute right-4 bottom-3 hidden md:block text-4xl animate-wiggle">
            👻
          </div>
        </>
      )}

      {/* 4. 黑色星期五促銷霓虹光輝 (Black Friday) */}
      {theme.key === "black_friday" && (
        <>
          <div className="absolute left-3 top-20 hidden md:block">
            <span className="rounded-2xl bg-black text-amber-400 font-black text-xs px-3 py-1.5 border border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.5)]">
              ⚡ 80% OFF
            </span>
          </div>
          <div className="absolute right-4 bottom-6 hidden md:block">
            <span className="rounded-2xl bg-black text-cyan-300 font-black text-xs px-3 py-1.5 border border-cyan-400 shadow-[0_0_15px_rgba(0,240,255,0.5)]">
              🔥 BLACK FRIDAY
            </span>
          </div>
        </>
      )}

      {/* 5. 跨年煙火與慶祝彩帶 (New Year / Confetti) */}
      {theme.hasFireworks && (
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
      {theme.key === "double_11" && (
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
      {theme.key === "double_10" && (
        <>
          <div className="absolute left-4 top-16 hidden md:block text-3xl animate-wiggle">
            🇹🇼
          </div>
          <div className="absolute right-4 top-16 hidden md:block text-3xl animate-wiggle" style={{ animationDelay: "1s" }}>
            🎆
          </div>
        </>
      )}
    </div>
  );
}
