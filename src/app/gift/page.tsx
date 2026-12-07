"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Gift, Lock } from "lucide-react";
import GiftClaim from "@/components/GiftClaim";
import { giftVisualForTheme } from "@/lib/gift-variant";
import { useFestivalTheme } from "@/components/FestivalThemeProvider";

interface GiftStatus {
  active: boolean;
  message1: string;
  message2: string;
  loggedIn: boolean;
  claimed: boolean;
  claim: {
    choice: string;
    rewardLabel: string;
    pointsAwarded: number;
    planSlug: string | null;
    planDays: number | null;
    createdAt: string;
  } | null;
}

export default function GiftPage() {
  const [status, setStatus] = useState<GiftStatus | null>(null);
  const [error, setError] = useState("");
  // 本次造訪內剛領完：GiftClaim 還在顯示開獎結果，頁面狀態已同步為已領取，
  // 讓重播動畫後、或離開再回來的已領取畫面都一致（灰色「已領取」按鈕）。
  const [claimedThisSession, setClaimedThisSession] = useState(false);
  // 標題與物品依已解析的節慶主題而定（聖誕禮物／萬聖節禮物／新春紅包）。
  const { themeKey } = useFestivalTheme();
  const v = giftVisualForTheme(themeKey);

  useEffect(() => {
    fetch("/api/gift")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setError("載入失敗，請重新整理頁面再試"));
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="text-center">
        <p className={`inline-flex items-center gap-1.5 rounded-full ${v.eyebrowClass} px-3.5 py-1 text-xs font-black tracking-widest`}>
          <Gift className="h-4 w-4" /> {v.eyebrow}
        </p>
        <h1 className="mt-3 text-3xl font-black text-[#0F172A]">{v.title}</h1>
        <p className="mt-2 text-sm font-medium text-[#475569]">Wei 送給大家的{v.title}，登入帳號即可領取，每個帳號限領一次。</p>
      </div>

      <div className="mt-8">
        {error && (
          <p className="rounded-2xl bg-[#FEE2E2] px-4 py-3 text-center text-sm font-bold text-[#B91C1C]">{error}</p>
        )}
        {!status && !error && (
          <p className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-10 text-center text-sm font-bold text-[#64748B]">
            載入中…
          </p>
        )}
        {status && !status.loggedIn && (
          <div className="rounded-3xl border-2 border-[#FDE68A] bg-white p-8 text-center shadow-sm">
            <Lock className="mx-auto h-10 w-10 text-[#D97706]" />
            <h2 className="mt-4 text-xl font-black text-[#0F172A]">請先登入才能領禮物</h2>
            <p className="mt-2 text-sm font-medium text-[#64748B]">{v.title}只送給登入的會員，登入後回到這裡領取。</p>
            <Link
              href="/login"
              className="mt-6 inline-block rounded-2xl bg-[#0284C7] px-8 py-3 text-sm font-black text-white transition hover:bg-[#0369A1]"
            >
              前往登入
            </Link>
          </div>
        )}
        {status && status.loggedIn && !status.active && (
          <div className={`rounded-3xl border-2 ${v.cardBorder} bg-white p-8 text-center shadow-sm`}>
            <p className="text-5xl" aria-hidden>{v.itemEmoji}</p>
            <h2 className="mt-4 text-xl font-black text-[#0F172A]">{v.title}還沒發送</h2>
            <p className="mt-2 text-sm font-medium text-[#64748B]">Wei 還在準備{v.itemName}，發送後這裡就會出現領取動畫，敬請期待！</p>
          </div>
        )}
        {status && status.loggedIn && status.active && status.claimed && status.claim && !claimedThisSession && (
          <div className={`rounded-3xl border-2 ${v.cardBorder} bg-white p-8 text-center shadow-sm`}>
            <p className="text-5xl" aria-hidden>{v.itemEmoji}</p>
            <h2 className="mt-4 text-xl font-black text-[#0F172A]">你已經領過{v.title}了</h2>
            <p className="mt-2 text-lg font-black text-[#B45309]">{status.claim.rewardLabel}</p>
            <p className="mt-1 text-sm font-medium text-[#64748B]">
              {status.claim.choice === "fixed" ? "固定禮物" : "拚機率"} ·{" "}
              {new Date(status.claim.createdAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })} 領取
            </p>
            <button
              disabled
              aria-disabled="true"
              className="mt-6 w-full cursor-not-allowed rounded-2xl bg-[#94A3B8] py-3 text-sm font-black text-white"
            >
              已領取
            </button>
            <Link
              href="/dashboard"
              className="mt-3 inline-block text-sm font-black text-[#0284C7] hover:underline"
            >
              前往會員總覽查看
            </Link>
          </div>
        )}
        {status && status.loggedIn && status.active && (!status.claimed || claimedThisSession) && (
          <GiftClaim
            message1={status.message1}
            message2={status.message2}
            onClaimed={(reward, choice) => {
              // 領取成功立刻同步頁面狀態（不用重新整理），GiftClaim 仍顯示開獎結果；
              // 之後重播動畫時 GiftClaim 內部已鎖死，開始／二選一按鈕維持灰色 disabled。
              setClaimedThisSession(true);
              setStatus((s) =>
                s
                  ? {
                      ...s,
                      claimed: true,
                      claim: {
                        choice,
                        rewardLabel: reward.label,
                        pointsAwarded: reward.points,
                        planSlug: reward.planSlug,
                        planDays: reward.planDays,
                        createdAt: new Date().toISOString(),
                      },
                    }
                  : s,
              );
            }}
          />
        )}
      </div>
    </div>
  );
}
