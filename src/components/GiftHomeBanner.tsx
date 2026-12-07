"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

/** 首頁節慶禮物橫幅：活動發送中才出現，未領取者導向 /gift，
 * 已領取者顯示灰色 disabled「已領取」按鈕＋已領獎勵。
 * 領取成功時 GiftClaim 會發 fluxkit:gift-claimed 事件，橫幅立即重抓狀態，不用重新整理。 */
export default function GiftHomeBanner() {
  const [gift, setGift] = useState<{ active: boolean; loggedIn: boolean; claimed: boolean; claim: { rewardLabel: string } | null } | null>(null);
  useEffect(() => {
    const load = () => {
      fetch("/api/gift")
        .then((r) => r.json())
        .then(setGift)
        .catch(() => {});
    };
    load();
    window.addEventListener("fluxkit:gift-claimed", load);
    return () => window.removeEventListener("fluxkit:gift-claimed", load);
  }, []);
  if (!gift?.active) return null;
  if (gift.claimed && gift.claim) {
    return (
      <section className="border-b-2 border-[#E2E8F0] bg-[#FFFBEB]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <p className="text-sm font-bold text-[#92400E]">🎁 節慶禮物已領取：{gift.claim.rewardLabel}</p>
          <button
            disabled
            aria-disabled="true"
            className="shrink-0 min-h-11 cursor-not-allowed rounded-xl bg-[#94A3B8] px-5 py-2.5 text-sm font-black text-white"
          >
            已領取
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="border-b-2 border-[#E2E8F0] bg-gradient-to-r from-[#FEF2F2] via-[#FFFBEB] to-[#FEF2F2]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div>
          <p className="text-base font-black text-[#DC2626]">🎁 節慶禮物來了！二選一，帶走你的禮物</p>
          <p className="mt-0.5 text-sm font-medium text-[#64748B]">
            固定禮物 100 點＋PRO 3 天，或拚機率抽永久 ULTIMATE 會員（0.01%）——登入帳號限領一次。
          </p>
        </div>
        <Link
          href="/gift"
          className="shrink-0 min-h-11 rounded-xl bg-[#DC2626] px-5 py-2.5 text-sm font-black text-white shadow-sm transition hover:bg-[#B91C1C]"
        >
          去領禮物
        </Link>
      </div>
    </section>
  );
}
