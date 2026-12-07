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
  Snowflake,
  Timer,
} from "lucide-react";
import { RedeemModal } from "./RedeemModal";
import { FESTIVAL_THEMES, type FestivalThemeConfig, type FestivalCountdown } from "@/lib/festival";
import { taipeiDateString } from "@/lib/taipei";
import { TOOLS } from "@/lib/tools";
import {
  BIRTHDAY_DAY_MAX_USES,
  BIRTHDAY_MONTH_POINTS,
  isBirthdayMonth,
  isBirthdayToday,
  isMemberDayString,
} from "@/lib/membership";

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

// 橫幅燈串顏色：各節慶三色循環，只在三個排程節慶主題時出現在橫幅頂緣
// （聖誕紅 / 金 / 綠；萬聖橘 / 紫 / 琥珀；春節紅 / 金 / 橙）。
const LIGHT_COLORS: Record<string, string[]> = {
  christmas: ["#FCA5A5", "#FCD34D", "#86EFAC"],
  halloween: ["#FB923C", "#C084FC", "#FCD34D"],
  lunar_new_year: ["#FCA5A5", "#FCD34D", "#FB923C"],
};
const LIGHT_COUNT = 22;

export function CampaignBanner() {
  const [festival, setFestival] = useState<FestivalThemeConfig>(FESTIVAL_THEMES.default);
  const [items, setItems] = useState<BannerItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [redeemOpen, setRedeemOpen] = useState(false);
  // 手機版跑馬燈：按住（touch-hold）時暫停，方便慢慢讀完整段文字。
  const [marqueePaused, setMarqueePaused] = useState(false);
  // 管理員指定的橫幅限時代碼（真的能兌換的才有值，否則為 null）。
  const [featuredCode, setFeaturedCode] = useState<{ code: string; credits: number } | null>(null);
  // 節慶倒數（/api/festival 依目前生效主題的排程窗口算出）：進行中是
  // 「還剩 X 天」，未開始是「還有 X 天」；沒有窗口的節慶不顯示。
  const [countdown, setCountdown] = useState<FestivalCountdown | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/festival").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/campaigns").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      // 生日資訊：401 = 未登入，沒有生日 slide 也不出錯；
      // 另一位 worker 負責 /api/birthday，這裡只讀、不假設它的回傳形狀。
      fetch("/api/birthday").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      // 排程管理正在進行中的橫幅／公告（時間到自動出現、時間過自動消失）；
      // 讀不到就當作沒有排程，不影響既有輪播。
      fetch("/api/schedules/active").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([festData, campData, birthdayData, meData, schedData]) => {
        const festConfig = festData?.config || FESTIVAL_THEMES.default;
        setFestival(festConfig);
        setCountdown(festData?.countdown ?? null);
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

        // 1b. 會員日（台北日期 17 號）：插在永久點數之後。
        const taipeiDate = taipeiDateString();
        if (isMemberDayString(taipeiDate)) {
          list.push({
            id: "member-day",
            badge: "會員日",
            badgeColor: "bg-fuchsia-400 text-fuchsia-950 font-black",
            text: "今天 17 號是會員日！簽到雙倍＋全站工具 9/8/7 折",
            actionType: "link",
            actionText: "今日簽到領雙倍",
            actionHref: "/dashboard",
          });
        }

        // 1c. 生日（登入才有）：插在會員日之後（非會員日時接在永久點數之後）。
        // 回傳形狀由 /api/birthday 決定：布林欄位優先，沒有就用生日月/日自行算；
        // 點數優先用 API 給的，否則依方案查 BIRTHDAY_MONTH_POINTS。
        if (birthdayData) {
          const bMonth: number | undefined =
            birthdayData.birthMonth ?? birthdayData.birthdayMonth ?? birthdayData.month;
          const bDay: number | undefined =
            birthdayData.birthDay ?? birthdayData.birthdayDay ?? birthdayData.day;
          const isMonth: boolean =
            birthdayData.isBirthdayMonth ?? (typeof bMonth === "number" ? isBirthdayMonth(bMonth) : false);
          const isToday: boolean =
            birthdayData.isBirthdayToday ??
            birthdayData.isBirthday ??
            (typeof bMonth === "number" && typeof bDay === "number" ? isBirthdayToday(bMonth, bDay) : false);
          if (isToday || isMonth) {
            const planSlug: string | undefined = meData?.user?.planSlug;
            const points: number =
              birthdayData.points ??
              birthdayData.monthPoints ??
              birthdayData.birthdayPoints ??
              birthdayData.claimablePoints ??
              birthdayData.birthdayMonthPoints ??
              (planSlug ? (BIRTHDAY_MONTH_POINTS[planSlug] ?? 50) : 50);
            const usesLeft: number =
              birthdayData.usesLeft ??
              birthdayData.birthdayUsesLeft ??
              birthdayData.remainingUses ??
              birthdayData.birthdayDayUsesLeft ??
              BIRTHDAY_DAY_MAX_USES;
            if (isToday) {
              list.push({
                id: "birthday-today",
                badge: "生日快樂",
                badgeColor: "bg-rose-400 text-rose-950 font-black",
                text: `今天是你的生日！全站工具 10 點特惠，今日還剩 ${usesLeft} 次`,
                actionType: "link",
                actionText: "去用生日特惠",
                actionHref: "/tools",
              });
            } else if (!birthdayData.claimedThisYear) {
              // 今年已領過生日月禮物就不顯示「本月可領」，免得誤導。
              list.push({
                id: "birthday-month",
                badge: "生日月",
                badgeColor: "bg-rose-400 text-rose-950 font-black",
                text: `🎂 生日月快樂！本月可領 ${points} 點生日禮物`,
                actionType: "link",
                actionText: "去領生日禮物",
                actionHref: "/dashboard",
              });
            }
          }
        }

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

        // 2b. 排程管理的橫幅（時間到自動出現、時間過自動消失）：插在
        // 節慶特惠之後、免費試用之前，照開始時間排序。
        for (const b of schedData?.banners ?? []) {
          if (typeof b?.text !== "string" || !b.text) continue;
          list.push({
            id: `schedule-banner-${b.id}`,
            badge: typeof b.badge === "string" && b.badge ? b.badge : "活動快訊",
            badgeColor: "bg-sky-400 text-sky-950 font-black",
            text: b.text,
            actionType: "link",
            actionText: typeof b.actionText === "string" && b.actionText ? b.actionText : "查看詳情",
            actionHref: typeof b.actionHref === "string" && b.actionHref ? b.actionHref : "/announcements",
          });
        }

        // 2c. 排程上架的公告：同樣加入輪播，點進去看公告一覽。
        for (const a of schedData?.announcements ?? []) {
          if (typeof a?.title !== "string" || !a.title) continue;
          list.push({
            id: `schedule-announcement-${a.id}`,
            badge: "公告",
            badgeColor: "bg-blue-300 text-blue-950 font-black",
            text: a.title,
            actionType: "link",
            actionText: "查看公告",
            actionHref: "/announcements",
          });
        }

        // 3. 全站免費試用或折扣活動
        if (campData?.state?.isFreeTrial) {
          list.push({
            id: "free-trial-banner",
            badge: "全站免點數",
            badgeColor: "bg-emerald-400 text-emerald-950 font-black",
            text: `全站 ${TOOLS.length} 個專業工具限時免費試用進行中！所有功能 0 點任您使用！`,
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

  // 手機版跑馬燈是否正在捲動：<sm（Tailwind sm = 640px）且使用者沒有
  // 要求減弱動態。減弱動態時跑馬燈是靜態換行文字（見 globals.css），
  // 沒有捲動要等，直接用桌機同一套 4.8 秒輪播。
  const [marqueeActive, setMarqueeActive] = useState(false);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 639px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMarqueeActive(mobile.matches && !reduced.matches);
    update();
    mobile.addEventListener("change", update);
    reduced.addEventListener("change", update);
    return () => {
      mobile.removeEventListener("change", update);
      reduced.removeEventListener("change", update);
    };
  }, []);

  const advanceSlide = () => {
    if (items.length <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % items.length);
  };

  // 定時自動輪播：桌機（或減弱動態的手機）維持 4.8 秒；手機跑馬燈
  // 捲動中不用定時器，改由跑馬燈每捲完一圈（animationiteration）換
  // 下一張——28 秒動畫一圈正好是一份文字完整捲過，文字一定跑完才換。
  // 跑馬燈暫停（按住 / 滑過）時動畫時鐘也停住，換張跟著延後，不會跳走。
  useEffect(() => {
    if (!items.length || isPaused || dismissed || marqueeActive) return;
    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % items.length);
    }, 4800);
    return () => clearInterval(interval);
  }, [items.length, isPaused, dismissed, marqueeActive]);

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

  // 節慶倒數只跟著「節慶特惠」那張輪播（其他張不顯示）：進行中是
  // 「聖誕節還剩 4 天」，今天最後一天就寫「今天是最後一天」，
  // 未開始是「聖誕節還有 12 天」。
  const countdownText =
    current.id === "festival-promo" && countdown
      ? countdown.state === "active"
        ? countdown.daysLeft === 0
          ? `${countdown.label}今天是最後一天`
          : `${countdown.label}還剩 ${countdown.daysLeft} 天`
        : `${countdown.label}還有 ${countdown.daysUntilStart} 天`
      : null;

  // 手機跑馬燈：兌換碼那張把「限時代碼：XMAS2026」固定在左邊不捲走，
  // 只捲後半句「，趕緊把握機會輸入來領取禮物 ｜ 倒數」（P8b——跑馬燈
  // 開頭在左緣被切掉時，代碼永遠可讀）。其餘輪播維持整句跑馬燈。
  const isFestivalCodeSlide = current.id === "festival-promo" && featuredCode !== null;

  return (
    <>
      <div
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        // 手機版是扁長細條（約 44px）：訊息改跑馬燈單行慢慢捲動，
        // 兌換按鈕固定在旁邊不捲走；徽章在手機版隱藏（文字開頭就
        // 是「限時代碼：」不重複）。漸層用 banner-gradient-animated
        // 慢速流動（跟著當前節慶主題的配色走）。節慶燈串只貼在頂
        // 緣 6px 內，絕對定位、不佔高度、不蓋文字按鈕。頂部吃安
        // 全區（安裝版 PWA 的瀏海/狀態列）。桌機版面不變。
        className={`banner-gradient-animated relative z-40 bg-gradient-to-r ${festival.bannerGradient} px-3 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] text-center text-white shadow-md transition-colors duration-500 sm:px-4 sm:pb-3.5 sm:pt-[max(0.875rem,env(safe-area-inset-top))]`}
      >
        {/* 節慶燈串：三個排程節慶主題出現，貼頂緣、背景層、不可點；
            雪花圖示只在聖誕主題出現 */}
        {LIGHT_COLORS[festival.key] && (
          <div aria-hidden="true" className="banner-lights pointer-events-none absolute inset-x-0 top-0">
            <div className="h-px w-full bg-white/30" />
            <div className="flex justify-between px-3">
              {Array.from({ length: LIGHT_COUNT }, (_, i) => (
                <span
                  key={i}
                  className="animate-twinkle mt-[1px] h-[4px] w-[4px] shrink-0 rounded-full"
                  style={{ backgroundColor: LIGHT_COLORS[festival.key][i % LIGHT_COLORS[festival.key].length], animationDelay: `${(i % 6) * 0.45}s` }}
                />
              ))}
            </div>
            {festival.key === "christmas" && (
              <>
                <Snowflake className="animate-twinkle absolute left-[15%] top-[1px] h-2.5 w-2.5 text-white/70" style={{ animationDelay: "0.3s" }} />
                <Snowflake className="animate-twinkle absolute left-[48%] top-[1px] h-2.5 w-2.5 text-white/70" style={{ animationDelay: "1.1s" }} />
                <Snowflake className="animate-twinkle absolute left-[82%] top-[1px] h-2.5 w-2.5 text-white/70" style={{ animationDelay: "1.9s" }} />
              </>
            )}
          </div>
        )}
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
                className="flex min-w-0 flex-nowrap items-center justify-center gap-x-2 sm:gap-x-2.5"
              >
                {/* 徽章：桌機版才顯示；手機版文字開頭已有同樣資訊 */}
                <span
                  className={`hidden shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-black shadow-xs sm:inline-flex ${current.badgeColor}`}
                >
                  {current.badge}
                </span>

                {/* 手機版：跑馬燈單行（.animate-marquee 28 秒慢速循環，
                    滑過暫停、按住暫停；完整文字兩份無縫銜接，代碼
                    一定會完整出現，不截斷。按鈕在跑馬燈外面，不捲走。
                    減弱動態偏好時退回換行顯示，見 globals.css。
                    跑馬燈每捲完一圈才換下一張（onAnimationIteration），
                    文字一定跑完才換；按住暫停時動畫時鐘停住，換張跟著延後。
                    兌換碼那張：代碼固定在左邊（見 isFestivalCodeSlide），
                    跑馬燈只捲後半句＋倒數，代碼永遠可讀。 */}
                {isFestivalCodeSlide ? (
                  <>
                    <span className="shrink-0 text-xs font-black leading-snug tracking-wide drop-shadow-xs sm:hidden">
                      限時代碼：{featuredCode.code}
                    </span>
                    <div
                      className="banner-marquee min-w-0 flex-1 overflow-hidden sm:hidden"
                      onTouchStart={() => setMarqueePaused(true)}
                      onTouchEnd={() => setMarqueePaused(false)}
                      onTouchCancel={() => setMarqueePaused(false)}
                    >
                      <div
                        className={`banner-marquee-track animate-marquee flex w-max whitespace-nowrap ${marqueePaused ? "banner-marquee-paused" : ""}`}
                        onAnimationIteration={advanceSlide}
                      >
                        <span className="banner-marquee-text pr-10 text-xs font-black leading-snug tracking-wide drop-shadow-xs">
                          ，趕緊把握機會輸入來領取禮物
                          {countdownText ? ` ｜ ${countdownText}` : ""}
                        </span>
                        <span aria-hidden="true" className="banner-marquee-copy banner-marquee-text pr-10 text-xs font-black leading-snug tracking-wide drop-shadow-xs">
                          ，趕緊把握機會輸入來領取禮物
                          {countdownText ? ` ｜ ${countdownText}` : ""}
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div
                    className="banner-marquee min-w-0 flex-1 overflow-hidden sm:hidden"
                    onTouchStart={() => setMarqueePaused(true)}
                    onTouchEnd={() => setMarqueePaused(false)}
                    onTouchCancel={() => setMarqueePaused(false)}
                  >
                    <div
                      className={`banner-marquee-track animate-marquee flex w-max whitespace-nowrap ${marqueePaused ? "banner-marquee-paused" : ""}`}
                      onAnimationIteration={advanceSlide}
                    >
                      <span className="banner-marquee-text pr-10 text-xs font-black leading-snug tracking-wide drop-shadow-xs">
                        {current.text}
                        {countdownText ? ` ｜ ${countdownText}` : ""}
                      </span>
                      <span aria-hidden="true" className="banner-marquee-copy banner-marquee-text pr-10 text-xs font-black leading-snug tracking-wide drop-shadow-xs">
                        {current.text}
                        {countdownText ? ` ｜ ${countdownText}` : ""}
                      </span>
                    </div>
                  </div>
                )}

                {/* 桌機版：單行截斷（不變） */}
                <span className="hidden min-w-0 text-xs font-black leading-snug tracking-wide drop-shadow-xs sm:inline sm:truncate sm:text-sm">
                  {current.text}
                </span>

                {/* 桌機版節慶倒數藥丸：只在節慶特惠那張顯示，獨立元素、
                    不捲進跑馬燈、不蓋文字按鈕；手機版藏起來（手機用
                    上面跑馬燈裡的倒數文字）。 */}
                {countdownText && (
                  <span className="hidden shrink-0 items-center gap-1 rounded-full bg-white/25 px-2.5 py-1 text-xs font-black text-white shadow-xs sm:inline-flex">
                    <Timer className="h-3.5 w-3.5 text-amber-200" />
                    {countdownText}
                  </span>
                )}

                {current.actionType === "redeem" ? (
                  <button
                    onClick={() => handleAction(current)}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-black text-slate-900 shadow-md transition hover:bg-slate-100 hover:scale-105 sm:min-h-11 sm:px-3.5 sm:py-2 sm:text-xs lg:min-h-0 lg:py-1"
                  >
                    <Gift className="h-3.5 w-3.5 text-red-500" />
                    {/* 手機版只留「兌換」二字：固定代碼＋跑馬燈要留足寬度
                        （P8b），桌機版維持完整按鈕文字。 */}
                    <span className="sm:hidden">兌換</span>
                    <span className="hidden sm:inline">{current.actionText}</span>
                  </button>
                ) : (
                  <Link
                    href={current.actionHref || "/tools"}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-white/20 bg-white/25 px-2.5 py-1 text-[11px] font-black text-white transition hover:bg-white/35 hover:scale-105 sm:min-h-11 sm:px-3.5 sm:py-2 sm:text-xs lg:min-h-0 lg:py-1"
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
              className="flex min-h-8 min-w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/20 hover:text-white sm:min-h-11 sm:min-w-11"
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
