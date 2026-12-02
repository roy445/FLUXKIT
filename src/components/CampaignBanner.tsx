"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sparkles,
  ArrowRight,
  X,
  ChevronLeft,
  ChevronRight,
  Gift,
  Ticket,
} from "lucide-react";
import { RedeemModal } from "./RedeemModal";
import { FESTIVAL_THEMES, type FestivalThemeConfig } from "@/lib/festival";

interface BannerItem {
  id: string;
  badge: string;
  badgeColor: string;
  text: string;
  actionType: "redeem" | "link";
  actionText: string;
  actionHref?: string;
  code?: string;
}

export function CampaignBanner() {
  const [festival, setFestival] = useState<FestivalThemeConfig>(FESTIVAL_THEMES.default);
  const [items, setItems] = useState<BannerItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [redeemOpen, setRedeemOpen] = useState(false);
  // 管理員指定的橫幅限時代碼（真的能兌換的才有值，否則為 null）。
  const [featuredCode, setFeaturedCode] = useState<{ code: string; credits: number } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/festival").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/campaigns").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([festData, campData]) => {
        const festConfig = festData?.config || FESTIVAL_THEMES.default;
        setFestival(festConfig);
        // 橫幅限時代碼：只顯示管理員指定且目前真的能兌換的代碼；
        // 沒有代碼時為 null，該行隱藏，橫幅顯示一般節慶文案。
        const featured = campData?.featuredCode ?? null;
        setFeaturedCode(featured);

        const list: BannerItem[] = [];

        // 1. 點數累積無期限官方核心承諾 (字體加大、高對比醒目)
        list.push({
          id: "permanent-points",
          badge: "官方保證",
          badgeColor: "bg-cyan-400 text-slate-950 font-black",
          text: "FLUXKIT 點數永久累積不歸零！隨時隨地無期限使用，絕不扣除過期點數",
          actionType: "link",
          actionText: "查看方案與會員說明",
          actionHref: "/pricing",
        });

        // 2. 當前節慶特惠廣宣：有橫幅限時代碼時，直接顯示真的能兌換的
        // 代碼「限時代碼：XXX，趕緊把握機會輸入來領取禮物」；沒有代碼
        // 時顯示一般節慶文案，不顯示假代碼。
        list.push({
          id: "festival-promo",
          badge: featured ? "限時代碼" : festConfig.tag || "節慶特惠",
          badgeColor: "bg-amber-300 text-amber-950 font-black",
          text: featured
            ? `限時代碼：${featured.code}，趕緊把握機會輸入來領取禮物`
            : `🎉【${festConfig.name}】大促狂歡進行中！持有專屬兌換代碼即可兌換活動贈點！`,
          actionType: "redeem",
          actionText: "輸入流通代碼兌換",
        });

        // 3. 全站免費試用或折扣活動
        if (campData?.state?.isFreeTrial) {
          list.push({
            id: "free-trial-banner",
            badge: "全站免點數",
            badgeColor: "bg-emerald-400 text-emerald-950 font-black",
            text: "全站 50+ 專業工具限時免費試用進行中！所有功能 0 點任您使用！",
            actionType: "link",
            actionText: "立即免費體驗",
            actionHref: "/tools",
          });
        } else if (campData?.state?.discountPercent > 0) {
          list.push({
            id: "discount-banner",
            badge: "限時封頂",
            badgeColor: "bg-rose-500 text-white font-black",
            text: `全站點數限時 ${100 - campData.state.discountPercent} 折特惠結算中！`,
            actionType: "link",
            actionText: "前往工作區使用",
            actionHref: "/tools",
          });
        }

        // 4. 每日打卡簽到
        list.push({
          id: "daily-checkin",
          badge: "天天打卡",
          badgeColor: "bg-emerald-400 text-emerald-950 font-black",
          text: "每天回來會員總覽簽到打卡，依方案領 10／20／50 點！點數永久有效，天天累積創作資金",
          actionType: "link",
          actionText: "今日簽到領點數",
          actionHref: "/dashboard",
        });

        // 5. 邀請好友送點
        list.push({
          id: "referral-reward",
          badge: "好友邀請",
          badgeColor: "bg-purple-300 text-purple-950 font-black",
          text: "邀請好友註冊 FLUXKIT，雙方立得 20 點無上限累計！",
          actionType: "link",
          actionText: "複製專屬邀請碼",
          actionHref: "/dashboard",
        });

        setItems(list);
      })
      .catch(() => {});
  }, []);

  // 定時自動輪播
  useEffect(() => {
    if (!items.length || isPaused || dismissed) return;
    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % items.length);
    }, 4800);
    return () => clearInterval(interval);
  }, [items.length, isPaused, dismissed]);

  const handleAction = (item: BannerItem) => {
    if (item.actionType === "redeem") {
      setRedeemOpen(true);
    }
  };

  const nextItem = () => {
    if (!items.length) return;
    setCurrentIndex((prev) => (prev + 1) % items.length);
  };

  const prevItem = () => {
    if (!items.length) return;
    setCurrentIndex((prev) => (prev - 1 + items.length) % items.length);
  };

  if (dismissed) {
    return (
      <>
        <button
          onClick={() => setDismissed(false)}
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-40 flex min-h-11 items-center gap-2 rounded-full border-2 border-white bg-gradient-to-r from-[#0284C7] to-[#7C3AED] px-4 py-2.5 text-xs font-black text-white shadow-2xl hover:scale-105 transition"
          title="開啟活動廣告與兌換碼"
        >
          <Sparkles className="h-4 w-4 text-cyan-200 animate-spin-slow" />
          <span>最新特惠 &amp; 序號兌換</span>
        </button>

        <RedeemModal
          key={featuredCode?.code ?? ""}
          isOpen={redeemOpen}
          onClose={() => setRedeemOpen(false)}
          initialCode={featuredCode?.code ?? ""}
        />
      </>
    );
  }

  if (!items.length) return null;
  const current = items[currentIndex];

  return (
    <>
      <div
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        // 手機版：公告不再是固定 h-7 單行截斷（360px 只剩「FLUX…」），
        // 改成可換行、最多兩行，訊息完整可讀；頂部吃安全區（安裝版
        // PWA 的瀏海/狀態列），桌機行為不變。
        className={`relative z-40 bg-gradient-to-r ${festival.bannerGradient} px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-center text-white shadow-md transition-colors duration-500 sm:px-4 sm:pb-3.5 sm:pt-[max(0.875rem,env(safe-area-inset-top))]`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-3">
          {/* 左側：切換箭頭 */}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            <button
              onClick={prevItem}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-white/90 hover:bg-white/20 hover:text-white transition"
              aria-label="上一則"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={nextItem}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-white/90 hover:bg-white/20 hover:text-white transition"
              aria-label="下一則"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* 中央：輪播訊息 — 手機可換行兩行，桌機維持單行截斷 */}
          <div className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -14 }}
                transition={{ duration: 0.3 }}
                className="flex min-w-0 flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5"
              >
                <span
                  className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-black shadow-xs ${current.badgeColor}`}
                >
                  {current.badge}
                </span>

                <span className="min-w-0 text-xs font-black leading-snug tracking-wide drop-shadow-xs line-clamp-2 sm:truncate sm:text-sm">
                  {current.text}
                </span>

                {current.actionType === "redeem" ? (
                  <button
                    onClick={() => handleAction(current)}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-white px-3.5 py-2 text-xs font-black text-slate-900 shadow-md transition hover:bg-slate-100 hover:scale-105 lg:min-h-0 lg:py-1"
                  >
                    <Gift className="h-3.5 w-3.5 text-red-500" />
                    <span>{current.actionText}</span>
                  </button>
                ) : (
                  <Link
                    href={current.actionHref || "/tools"}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-white/20 bg-white/25 px-3.5 py-2 text-xs font-black text-white transition hover:bg-white/35 hover:scale-105 lg:min-h-0 lg:py-1"
                  >
                    <span>{current.actionText}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* 右側：輸入流通代碼按鈕 + 關閉 */}
          <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
            <button
              onClick={() => setRedeemOpen(true)}
              className="hidden min-h-11 items-center gap-1.5 rounded-full border border-white/30 bg-white/25 px-3.5 py-2.5 text-xs font-black text-white shadow-xs transition hover:bg-white/35 md:inline-flex"
            >
              <Ticket className="h-3.5 w-3.5 text-cyan-200" />
              <span>輸入流通代碼</span>
            </button>

            <button
              onClick={() => setDismissed(true)}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-white/80 transition hover:bg-white/20 hover:text-white"
              aria-label="收起橫幅"
              title="收起橫幅"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <RedeemModal
        key={featuredCode?.code ?? ""}
        isOpen={redeemOpen}
        onClose={() => setRedeemOpen(false)}
        initialCode={featuredCode?.code ?? ""}
      />
    </>
  );
}
