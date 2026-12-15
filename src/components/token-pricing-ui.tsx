// 文字 AI 用量計價的使用者介面共用件：只顯示點數（預估／實際／「X 點起」），
// 不顯示費率或用量單位（Wei 2026-12-15 指示：後台自己配）。
// 預估點數由伺服器端 /api/ai/estimate 計算（已套用活動與會員折扣）。
"use client";
import { useEffect, useState } from "react";

export interface TokenEstimate {
  estimatedPoints: number;
  minPoints: number;
  memberNote: string | null;
}

/** 最低點數（列表「X 點起」用）；公開設定讀不到時用預設 10。 */
export function useAiTokenMinPoints(): number {
  const [minPoints, setMinPoints] = useState(10);
  useEffect(() => {
    fetch("/api/features/public")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const m = Number(d?.aiTokenPricing?.minPoints);
        if (Number.isFinite(m) && m >= 0) setMinPoints(m);
      })
      .catch(() => {});
  }, []);
  return minPoints;
}

/**
 * 執行前預估點數：payload 變化時 debounce 向伺服器端估算。
 * payload 為 null（尚未輸入）或估算失敗時回 null，介面改顯示「X 點起」。
 */
export function useTokenEstimate(payload: Record<string, unknown> | null): TokenEstimate | null {
  const [estimate, setEstimate] = useState<TokenEstimate | null>(null);
  const key = payload ? JSON.stringify(payload) : "";
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch("/api/ai/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: key,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d || typeof d.estimatedPoints !== "number") return;
          setEstimate({
            estimatedPoints: d.estimatedPoints,
            minPoints: typeof d.minPoints === "number" ? d.minPoints : 10,
            memberNote: d.memberNote ?? null,
          });
        })
        .catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);
  return key ? estimate : null;
}

/** 執行前價格說明：預估點數 + 依實際用量計算（不寫費率）。 */
export function TokenEstimateLine({
  estimate,
  minPoints,
  balance,
}: {
  estimate: TokenEstimate | null;
  minPoints: number;
  balance?: number | null;
}) {
  return (
    <p className="text-xs font-medium text-[#475569]" data-testid="token-estimate">
      {estimate
        ? `預估約 ${estimate.estimatedPoints} 點，依實際用量計算，成功才扣點。`
        : `依實際用量計算，${minPoints} 點起，成功才扣點。`}
      {estimate?.memberNote ? ` ${estimate.memberNote}` : ""}
      {typeof balance === "number" ? ` 目前餘額 ${balance} 點。` : ""}
    </p>
  );
}

/** 完成後實際扣點說明。 */
export function ActualPointsLine({ points }: { points: number }) {
  return (
    <p className="text-xs font-bold text-emerald-700" data-testid="actual-points">
      本次實際扣除 {points} 點。
    </p>
  );
}
