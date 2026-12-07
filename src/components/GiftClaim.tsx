"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { Sparkles, Dices, ShieldCheck, PartyPopper, RotateCcw } from "lucide-react";
import { FIXED_GIFT, GIFT_CHANCE_TIERS, formatOdds } from "@/lib/gift";
import { giftVisualForTheme } from "@/lib/gift-variant";
import { useFestivalTheme } from "./FestivalThemeProvider";
import { playDing, playPop, playThud, playWhoosh } from "@/lib/gift-sound";

type Stage = "start" | "msg1" | "msg2" | "falling" | "revealed" | "choose" | "claiming" | "result";

export interface GiftReward {
  label: string;
  points: number;
  planSlug: string | null;
  planDays: number | null;
}

interface Props {
  message1: string;
  message2: string;
  /** 預覽模式：完整播放動畫，但不呼叫領取 API，選擇按鈕僅展示 */
  preview?: boolean;
  /** 領取成功後回呼：父層立即把狀態標為已領取，不用等重新整理 */
  onClaimed?: (reward: GiftReward, choice: "fixed" | "chance") => void;
}

function planText(planSlug: string | null, planDays: number | null): string {
  if (!planSlug) return "";
  const name = planSlug === "ultimate" ? "ULTIMATE 會員" : "PRO 會員";
  if (planDays === null) return `永久${name}`;
  return `${name} ${planDays} 天`;
}

export default function GiftClaim({ message1, message2, preview = false, onClaimed }: Props) {
  const reduceMotion = useReducedMotion();
  // 掉落物品依已解析的節慶主題而定（聖誕禮物盒／萬聖南瓜／新春紅包），
  // 獎勵表與兩段話不受節慶影響。
  const { themeKey } = useFestivalTheme();
  const v = giftVisualForTheme(themeKey);
  const [stage, setStage] = useState<Stage>("start");
  const [choice, setChoice] = useState<"fixed" | "chance" | null>(null);
  const [reward, setReward] = useState<GiftReward | null>(null);
  // 領過就鎖死：即使按「再看一次動畫」重播，開始／二選一按鈕也維持灰色 disabled，
  // 不能再進領取流程（伺服器端同時以唯一索引擋下重複領取）。
  const [claimedReward, setClaimedReward] = useState<GiftReward | null>(null);
  const [error, setError] = useState("");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };

  function startFall() {
    playWhoosh();
    setStage("falling");
    const landMs = reduceMotion ? 100 : 1100;
    later(() => {
      playThud();
      playDing();
      setStage("revealed");
      later(() => setStage("choose"), reduceMotion ? 300 : 2200);
    }, landMs);
  }

  async function claim(c: "fixed" | "chance") {
    if (preview) return;
    // 已領過：前端直接擋下，不再打 API；伺服器端同時會回 409。
    if (claimedReward) return;
    setChoice(c);
    setError("");
    setStage("claiming");
    playPop();
    try {
      const res = await fetch("/api/gift/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice: c }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error ?? "領取失敗，請稍後再試");
        setStage("choose");
        return;
      }
      setReward(d.reward as GiftReward);
      setClaimedReward(d.reward as GiftReward);
      playDing();
      setStage("result");
      // 通知其他已掛載的禮物入口（首頁橫幅、會員總覽）立即更新為已領取，
      // 不用等重新整理；父層 /gift 也同步把狀態標為已領取。
      window.dispatchEvent(new CustomEvent("fluxkit:gift-claimed", { detail: { reward: d.reward } }));
      onClaimed?.(d.reward as GiftReward, c);
    } catch {
      setError("網路錯誤，請稍後再試");
      setStage("choose");
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      {stage === "start" && (
        <div className={`rounded-3xl border-2 ${v.cardBorder} bg-white p-8 text-center shadow-sm`}>
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, -10, 0], rotate: [0, -3, 3, 0] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
            className={`mx-auto flex h-24 w-24 items-center justify-center rounded-3xl ${v.cardTint} text-6xl`}
            aria-hidden
          >
            {v.itemEmoji}
          </motion.div>
          <h2 className="mt-5 text-2xl font-black text-[#0F172A]">{v.title}來了！</h2>
          <p className="mt-2 text-sm font-medium text-[#64748B]">
            {claimedReward
              ? `你已經領過了：${claimedReward.label}`
              : preview
                ? "這是後台預覽：完整動畫，不會真的發放禮物。"
                : "登入帳號即可領取，每個帳號限領一次。"}
          </p>
          {claimedReward ? (
            <button
              disabled
              aria-disabled="true"
              className="mt-6 w-full cursor-not-allowed rounded-2xl bg-[#94A3B8] py-3 text-base font-black text-white"
            >
              已領取
            </button>
          ) : (
            <button
              onClick={() => {
                playPop();
                setStage("msg1");
              }}
              className={`mt-6 w-full rounded-2xl ${v.accentButton} py-3 text-base font-black text-white shadow-sm transition`}
            >
              開始領取
            </button>
          )}
        </div>
      )}

      {(stage === "msg1" || stage === "msg2") && (
        <div className={`rounded-3xl border-2 ${v.cardBorder} bg-white p-8 text-center shadow-sm`}>
          <motion.div
            key={stage}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <span className={`inline-block rounded-full ${v.labelChip} px-3 py-1 text-xs font-black`}>
              {stage === "msg1" ? "第一段話" : "第二段話"}
            </span>
            <p className="mt-5 text-xl font-black leading-relaxed text-[#0F172A]">
              {stage === "msg1" ? message1 : message2}
            </p>
            <button
              onClick={() => {
                playPop();
                if (stage === "msg1") setStage("msg2");
                else startFall();
              }}
              className={`mt-8 w-full rounded-2xl ${v.accentButton} py-3 text-base font-black text-white shadow-sm transition`}
            >
              {stage === "msg1" ? "繼續" : `看看我的${v.itemName}`}
            </button>
          </motion.div>
        </div>
      )}

      {(stage === "falling" || stage === "revealed") && (
        <div className={`relative overflow-hidden rounded-3xl border-2 ${v.cardBorder} ${v.stageGradient} p-8 text-center shadow-sm`}>
          {/* 光：漸漸變大 */}
          <motion.div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ background: v.glow }}
            initial={{ scale: 0.2, opacity: 0 }}
            animate={stage === "revealed" ? { scale: 1.8, opacity: 1 } : { scale: 0.4, opacity: 0.4 }}
            transition={{ duration: reduceMotion ? 0.2 : 1.8, ease: "easeOut" }}
          />
          {/* 禮物從天上掉下來 */}
          <motion.div
            aria-hidden
            className="relative mx-auto flex h-28 w-28 items-center justify-center text-8xl drop-shadow-[0_10px_16px_rgba(0,0,0,0.45)]"
            initial={{ y: reduceMotion ? 0 : -420, rotate: -8 }}
            animate={{ y: 0, rotate: 0 }}
            transition={reduceMotion ? { duration: 0.1 } : { type: "spring", stiffness: 120, damping: 11 }}
          >
            {v.itemEmoji}
          </motion.div>
          <p className="relative mt-6 text-lg font-black text-white">
            {stage === "falling" ? v.fallingText : v.revealedText}
          </p>
          <p className="relative mt-1 text-sm font-medium text-[#FDE68A]">
            {stage === "falling" ? "接好囉！" : "打開它，選一個帶回家"}
          </p>
        </div>
      )}

      {stage === "choose" && (
        <div>
          <div className={`rounded-3xl border-2 ${v.cardBorder} bg-white p-6 shadow-sm sm:p-8`}>
            <h2 className="text-center text-xl font-black text-[#0F172A]">二選一，你要哪一個？</h2>
            <p className="mt-1 text-center text-sm font-medium text-[#64748B]">
              {claimedReward ? `你已經領過了：${claimedReward.label}` : "選下去就不能改了，選好再按。"}
            </p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <button
                onClick={() => claim("fixed")}
                disabled={preview || claimedReward !== null}
                aria-disabled={claimedReward !== null}
                className={`rounded-2xl border-2 p-5 text-left transition hover:shadow-md disabled:cursor-not-allowed disabled:opacity-70 ${
                  claimedReward ? "border-[#CBD5E1] bg-[#F1F5F9]" : "border-[#0284C7] bg-[#F0F9FF]"
                }`}
              >
                <span className="flex items-center gap-2 font-black text-[#0369A1]">
                  <ShieldCheck className="h-5 w-5" /> 固定禮物
                </span>
                <span className="mt-2 block text-lg font-black text-[#0F172A]">{FIXED_GIFT.label}</span>
                <span className="mt-1 block text-xs font-medium text-[#64748B]">穩穩拿到，不用賭運氣。</span>
                {!preview && (
                  <span
                    className={`mt-4 block rounded-xl py-2.5 text-center text-sm font-black text-white ${
                      claimedReward ? "cursor-not-allowed bg-[#94A3B8]" : "bg-[#0284C7]"
                    }`}
                  >
                    {claimedReward ? "已領取" : "就選這個"}
                  </span>
                )}
              </button>
              <button
                onClick={() => claim("chance")}
                disabled={preview || claimedReward !== null}
                aria-disabled={claimedReward !== null}
                className={`rounded-2xl border-2 p-5 text-left transition hover:shadow-md disabled:cursor-not-allowed disabled:opacity-70 ${
                  claimedReward ? "border-[#CBD5E1] bg-[#F1F5F9]" : "border-[#D97706] bg-[#FFFBEB]"
                }`}
              >
                <span className="flex items-center gap-2 font-black text-[#B45309]">
                  <Dices className="h-5 w-5" /> 拚機率
                </span>
                <span className="mt-2 block text-lg font-black text-[#0F172A]">抽一個驚喜</span>
                <span className="mt-1 block text-xs font-medium text-[#64748B]">可能只拿 50 點，也可能中永久 ULTIMATE 會員。</span>
                {!preview && (
                  <span
                    className={`mt-4 block rounded-xl py-2.5 text-center text-sm font-black text-white ${
                      claimedReward ? "cursor-not-allowed bg-[#94A3B8]" : "bg-[#D97706]"
                    }`}
                  >
                    {claimedReward ? "已領取" : "賭一把"}
                  </span>
                )}
              </button>
            </div>
            {preview && (
              <p className={`mt-4 rounded-xl ${v.cardTint} px-4 py-2.5 text-center text-sm font-bold text-[#92400E]`}>
                預覽模式：選擇按鈕僅供查看，不會真的發放。
              </p>
            )}
            <details className="mt-5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
              <summary className="cursor-pointer text-sm font-black text-[#334155]">查看拚機率的完整中獎機率</summary>
              <ul className="mt-3 space-y-1.5">
                {GIFT_CHANCE_TIERS.map((t) => (
                  <li key={t.id} className="flex items-center justify-between text-sm">
                    <span className="font-medium text-[#475569]">{t.label}</span>
                    <span className="font-black text-[#0F172A]">{formatOdds(t.weightBp)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs font-medium text-[#64748B]">機率由伺服器端抽獎，顯示與實際完全一致。</p>
            </details>
            {error && <p className="mt-4 rounded-xl bg-[#FEE2E2] px-4 py-2.5 text-center text-sm font-bold text-[#B91C1C]">{error}</p>}
          </div>
        </div>
      )}

      {stage === "claiming" && (
        <div className={`rounded-3xl border-2 ${v.cardBorder} bg-white p-10 text-center shadow-sm`}>
          <motion.div
            animate={reduceMotion ? undefined : { rotate: [0, 360] }}
            transition={{ duration: 1.2, repeat: Infinity, ease: "linear" }}
            className="mx-auto h-12 w-12 text-5xl"
            aria-hidden
          >
            {v.itemEmoji}
          </motion.div>
          <p className="mt-4 text-lg font-black text-[#0F172A]">正在打開禮物…</p>
        </div>
      )}

      {stage === "result" && reward && (
        <div className={`rounded-3xl border-2 ${v.cardBorder} bg-white p-8 text-center shadow-sm`}>
          <motion.div
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 200, damping: 14 }}
            className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full ${v.cardTint}`}
            aria-hidden
          >
            <PartyPopper className="h-10 w-10 text-[#D97706]" />
          </motion.div>
          <h2 className="mt-4 text-2xl font-black text-[#0F172A]">恭喜你獲得</h2>
          <p className="mt-2 text-xl font-black text-[#B45309]">{reward.label}</p>
          {reward.planSlug && (
            <p className="mt-1 text-sm font-medium text-[#64748B]">{planText(reward.planSlug, reward.planDays)}</p>
          )}
          <p className="mt-3 text-sm font-medium text-[#64748B]">
            {choice === "fixed" ? "你選了固定禮物，穩穩入袋！" : "拚機率的結果已經開出來了！"}
            點數與會員已直接加到你的帳號。
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <Link
              href="/dashboard"
              className="flex-1 rounded-2xl bg-[#0284C7] py-3 text-center text-sm font-black text-white transition hover:bg-[#0369A1]"
            >
              前往會員總覽查看
            </Link>
            <Link
              href="/tools"
              className="flex-1 rounded-2xl border-2 border-[#E2E8F0] py-3 text-center text-sm font-black text-[#0F172A] transition hover:border-[#0284C7]"
            >
              去用工具
            </Link>
          </div>
          <button
            onClick={() => {
              setStage("start");
              setReward(null);
              setChoice(null);
            }}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#64748B] hover:text-[#0284C7]"
          >
            <RotateCcw className="h-3.5 w-3.5" /> 再看一次動畫
          </button>
        </div>
      )}

      <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs font-medium text-[#94A3B8]">
        <Sparkles className="h-3.5 w-3.5" /> 每個帳號限領一次，由伺服器端開獎，公平公開。
      </p>
    </div>
  );
}
