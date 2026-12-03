// 頁尾主題指示（P8a）：顯示目前生效的節慶主題與結束日，例如
// 「目前主題：聖誕節（至 12/26）」。與橫幅的倒數藥丸互補不重複：
// 倒數是「還剩幾天」，這裡是主題＋結束日。沒有節慶主題時不顯示。
// 資料來自 /api/festival（與橫幅同一來源）：進行中的窗口用倒數的
// end 日期；手動指定、沒有排程窗口的節慶只顯示主題名。
"use client";
import { useEffect, useState } from "react";
import {
  FESTIVAL_SHORT_NAMES,
  type FestivalCountdown,
  type FestivalThemeKey,
} from "@/lib/festival";

function formatEnd(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}`;
}

export function ThemeIndicator() {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/festival")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        const countdown = data.countdown as FestivalCountdown | null;
        if (countdown?.state === "active") {
          setText(`目前主題：${countdown.label}（至 ${formatEnd(countdown.end)}）`);
        } else if (data.effectiveTheme && data.effectiveTheme !== "default") {
          const key = data.effectiveTheme as FestivalThemeKey;
          setText(`目前主題：${FESTIVAL_SHORT_NAMES[key] ?? data.effectiveTheme}`);
        }
      })
      .catch(() => {});
  }, []);

  if (!text) return null;
  return <p className="mt-2 text-xs font-bold text-[#64748B]">{text}</p>;
}
