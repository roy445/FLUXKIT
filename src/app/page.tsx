"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ShieldCheck,
  Zap,
  Image as ImageIcon,
  Video,
  FileText,
  Music,
  FolderArchive,
  Sparkles,
  CheckCircle2,
  Lock,
  Play,
  ChevronRight,
  Star,
  UploadCloud,
  Settings2,
  Download,
  Crown,
  Coins,
  BarChart3,
  Heart,
  Cloud,
  Smile,
  Gift,
  Wand2,
  Palette,
  Rocket,
  CalendarCheck,
  Users,
  PartyPopper,
  LifeBuoy,
} from "lucide-react";
import { FluxLogo } from "@/components/Logo";
import { Reveal, Stagger, StaggerItem } from "@/components/Reveal";
import { AnimatedCounter } from "@/components/AnimatedCounter";
import { ToolTabs } from "@/components/ToolTabs";
import { FaqAccordion } from "@/components/FaqAccordion";
import { CuteMascot, WaveDivider } from "@/components/CuteMascot";
import GiftHomeBanner from "@/components/GiftHomeBanner";
import { HeroFestivalBadge, HeroFestivalGlow, HeroFestivalSnow } from "@/components/HeroFestival";
import { MemberHome, type MemberMe } from "@/components/MemberHome";
import { MemberIntro } from "@/components/MemberIntro";
import { useFestivalTheme } from "@/components/FestivalThemeProvider";
import { TOOLS } from "@/lib/tools";

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  show: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.1, duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

export default function HomePage() {
  // 登入狀態與 Header 相同做法：問 /api/auth/me，401 視為未登入。
  // 還沒問到之前只顯示骨架，絕不先閃訪客介紹頁再切換。
  const [me, setMe] = useState<MemberMe | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      fetch("/api/auth/me")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!cancelled) setMe(d?.user ?? null);
        })
        .catch(() => {
          if (!cancelled) setMe(null);
        });
    };
    refresh();
    window.addEventListener("fluxkit:auth-updated", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("fluxkit:auth-updated", refresh);
    };
  }, []);
  if (me === undefined) {
    return (
      <div className="bg-[#F8FAFC]" aria-busy="true">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <div className="h-8 w-64 animate-pulse rounded-xl bg-[#E2E8F0]" />
          <div className="mt-4 h-4 w-96 max-w-full animate-pulse rounded-lg bg-[#E2E8F0]" />
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-44 animate-pulse rounded-3xl bg-white shadow-sm" />
            ))}
          </div>
        </div>
      </div>
    );
  }
  if (me) return <MemberHome me={me} />;
  return <GuestHome />;
}

// 訪客介紹頁：未登入才看得到，內容與之前完全相同。
// 之後 Wei 提供的訪客介紹影片放在這裡的 hero，不動登入版。
function GuestHome() {
  const marqueeItems = TOOLS.map((t) => t.name);
  const { themeKey } = useFestivalTheme();
  // 角落裝飾（南瓜/紅包）固定在視窗左下角、寬約 128–176px：信任列
  // 與數據列向右縮排，免得第一項被遮住。只有萬聖節與農曆新年有左
  // 下角裝飾——聖誕樹已於 2026-12-03 移除，聖誕主題不再留這段空白。
  const hasCornerDecor = themeKey === "halloween" || themeKey === "lunar_new_year";

  return (
    <div className="bg-[#F8FAFC]">
      {/* ===== HERO ===== */}
      <section className="relative overflow-hidden border-b-2 border-[#E2E8F0] bg-white">
        <div className="bg-grid absolute inset-0 opacity-40" />
        <div className="animate-glow absolute -top-40 left-1/2 h-96 w-[700px] -translate-x-1/2 rounded-full bg-[#00D2FF]/10 blur-[130px]" />
        <div className="absolute right-[8%] top-20 h-64 w-64 rounded-full bg-[#2563EB]/10 blur-[110px]" />
        <HeroFestivalGlow />
        <HeroFestivalSnow />

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 pb-20 pt-14 lg:pb-28 lg:pt-20">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <motion.div
                variants={fadeUp}
                initial="hidden"
                animate="show"
                custom={0}
                className="mb-5 flex flex-wrap items-center gap-2"
              >
                <HeroFestivalBadge />
                <span className="inline-flex items-center gap-2 rounded-full border-2 border-[#BAE6FD] bg-[#F0F9FF] px-4 py-1.5 text-xs font-black text-[#0284C7] shadow-xs">
                  <Sparkles className="h-4 w-4 text-[#00D2FF]" />
                  ALL-IN-ONE FILE &amp; MEDIA STUDIO
                </span>
              </motion.div>

              <motion.h1
                variants={fadeUp}
                initial="hidden"
                animate="show"
                custom={1}
                className="text-4xl font-black leading-[1.12] tracking-tight text-[#0F172A] sm:text-5xl lg:text-6xl"
              >
                Everything You Need.<br />
                <span className="text-shimmer">One Powerful Workspace.</span>
              </motion.h1>

              <motion.p
                variants={fadeUp}
                initial="hidden"
                animate="show"
                custom={2}
                className="mt-5 max-w-xl text-lg leading-relaxed text-[#334155] font-medium"
              >
                圖片、影片、文件與音訊，一個平台完成所有處理。內建 <b>{TOOLS.length} 個真實處理工具</b>，包含圖片插值升頻與 4K 影片處理。本地工具全在瀏覽器端安全運算；AI 雲端工具會將檔案傳送至 AI 服務處理；人臉自動馬賽克的 AI 偵測在瀏覽器端執行，照片不上傳。
              </motion.p>

              <motion.div
                variants={fadeUp}
                initial="hidden"
                animate="show"
                custom={3}
                className="mt-8 flex flex-wrap gap-3.5"
              >
                <Link
                  href="/tools"
                  className="btn-shine group flex items-center gap-2 rounded-2xl bg-[#0284C7] px-7 py-4 text-sm font-black text-white transition hover:bg-[#0369A1] shadow-lg shadow-[#0284C7]/25"
                >
                  <Play className="h-5 w-5 fill-white" /> 開始使用全部工具
                </Link>
                <Link
                  href="/pricing"
                  className="group flex items-center gap-2 rounded-2xl border-2 border-[#E2E8F0] bg-white px-7 py-4 text-sm font-black text-[#0F172A] transition hover:border-[#0284C7] hover:bg-[#F8FAFC]"
                >
                  查看會員方案 <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1 text-[#0284C7]" />
                </Link>
              </motion.div>

              <motion.div
                variants={fadeUp}
                initial="hidden"
                animate="show"
                custom={4}
                className={`mt-8 flex flex-wrap gap-6 text-sm font-bold text-[#475569]${hasCornerDecor ? " md:ml-40" : ""}`}
              >
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#0284C7]" />
                  本地工具安全處理
                </span>
                <span className="flex items-center gap-1.5">
                  <Zap className="h-4 w-4 text-[#0284C7]" />
                  成功才結算扣點
                </span>
                <span className="flex items-center gap-1.5">
                  <Lock className="h-4 w-4 text-[#0284C7]" />
                  本地檔案不離開裝置
                </span>
              </motion.div>

              <motion.div
                variants={fadeUp}
                initial="hidden"
                animate="show"
                custom={5}
                className={`mt-9 grid max-w-md grid-cols-3 gap-4 border-t-2 border-[#F1F5F9] pt-6${hasCornerDecor ? " md:ml-40" : ""}`}
              >
                <div>
                  <p className="text-3xl font-black text-[#0284C7]">
                    <AnimatedCounter value={TOOLS.length} suffix="+" />
                  </p>
                  <p className="text-xs font-bold text-[#64748B] mt-0.5">真實功能模組</p>
                </div>
                <div>
                  <p className="text-3xl font-black text-[#0284C7]">
                    <AnimatedCounter value={4} suffix="K" />
                  </p>
                  <p className="text-xs font-bold text-[#64748B] mt-0.5">超解析度增強</p>
                </div>
                <div>
                  <p className="text-3xl font-black text-[#0284C7]">
                    <AnimatedCounter value={100} suffix="%" />
                  </p>
                  <p className="text-xs font-bold text-[#64748B] mt-0.5">本地工具隔離運算</p>
                </div>
              </motion.div>
            </div>

            {/* Hero visual: Official FLUXKIT 3D Winged F + Floating Badges */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.8, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="relative mx-auto w-full max-w-md"
            >
              <div className="animate-spin-slow absolute -inset-6 rounded-[2.5rem] border-2 border-dashed border-[#BAE6FD]" />
              <div className="relative rounded-3xl border-2 border-[#E2E8F0] bg-white p-8 shadow-2xl">
                <div className="flex justify-center">
                  <FluxLogo size={130} withText={false} animated />
                </div>
                <div className="mt-3 text-center">
                  <p className="text-2xl font-black tracking-[0.24em] text-[#0F172A]">FLUXKIT</p>
                  <p className="text-xs font-bold tracking-[0.18em] text-[#64748B] mt-0.5">
                    PROFESSIONAL FILE WORKSPACE
                  </p>
                </div>

                <div className="mt-7 grid grid-cols-3 gap-2.5 text-center text-xs font-black text-[#0F172A]">
                  {[
                    [<ImageIcon key="a" className="mx-auto h-5 w-5 text-[#0284C7]" />, "圖片 4K"],
                    [<Video key="b" className="mx-auto h-5 w-5 text-[#0284C7]" />, "影片剪接"],
                    [<FileText key="c" className="mx-auto h-5 w-5 text-[#0284C7]" />, "PDF 合併"],
                    [<Music key="d" className="mx-auto h-5 w-5 text-[#0284C7]" />, "音訊處理"],
                    [<FolderArchive key="e" className="mx-auto h-5 w-5 text-[#0284C7]" />, "檔案工具"],
                    [<Sparkles key="f" className="mx-auto h-5 w-5 text-[#7C3AED]" />, "PRO 旗艦"],
                  ].map(([ic, l]) => (
                    <div key={l as string} className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 hover:border-[#0284C7] transition">
                      {ic}
                      <p className="mt-1">{l}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Floating micro-badges */}
              <div className="animate-float absolute -left-8 top-6 hidden rounded-2xl border-2 border-[#BAE6FD] bg-white px-4 py-2.5 shadow-lg sm:block">
                <p className="flex items-center gap-1.5 text-xs font-black text-[#0F172A]">
                  <UploadCloud className="h-4 w-4 text-[#0284C7]" /> 拖放即時處理
                </p>
                <p className="text-[11px] font-bold text-[#64748B]">支援全主流格式</p>
              </div>

              <div className="animate-float2 absolute -right-4 -top-5 hidden rounded-2xl border-2 border-emerald-200 bg-white px-4 py-2.5 shadow-lg sm:block">
                <p className="flex items-center gap-1.5 text-xs font-black text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" /> 4K 畫質已增強
                </p>
                <p className="text-[11px] font-bold text-[#64748B]">高畫質導出</p>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ===== MARQUEE ===== */}
      <section className="overflow-hidden border-b-2 border-[#E2E8F0] bg-white py-4">
        <div className="animate-marquee flex w-max gap-8 whitespace-nowrap">
          {[...marqueeItems, ...marqueeItems].map((name, i) => (
            <span key={i} className="flex items-center gap-8 text-xs font-black text-[#475569]">
              {name}
              <span className="h-1.5 w-1.5 rounded-full bg-[#0284C7]" />
            </span>
          ))}
        </div>
      </section>

      <GiftHomeBanner />

      {/* ===== REWARDS ===== */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16 lg:py-20">
        <Reveal className="text-center">
          <p className="home-eyebrow inline-flex items-center gap-1.5 text-xs font-black tracking-widest text-[#0284C7] bg-[#E0F2FE] px-3.5 py-1 rounded-full">
            <PartyPopper className="h-4 w-4" /> REWARDS &amp; MISSIONS
          </p>
          <h2 className="mt-3 text-3xl font-black text-[#0F172A] sm:text-4xl">豐富好康活動</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm font-medium text-[#475569]">
            首次註冊送點數、每日簽到不間斷、邀請好友雙方共賺！
          </p>
        </Reveal>

        {/* 永久累積無期限特色標籤 */}
        <div className="mt-6 flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-full border-2 border-emerald-300 bg-emerald-50 px-5 py-1.5 text-xs font-black text-emerald-800 shadow-xs">
            <span className="text-sm">💎</span>
            <span>點數保證：所有獲贈與充值點數<b>永久累積無期限</b>，永不失效歸零！</span>
          </div>
        </div>

        <Stagger className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm flex flex-col justify-between">
              <div>
                <motion.div whileHover={{ scale: 1.1 }} className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E0F2FE]">
                  <Gift className="h-7 w-7 text-[#0284C7]" />
                </motion.div>
                <h3 className="mt-3.5 text-base font-black text-[#0F172A]">首次註冊送 50 點</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#475569] font-medium">
                  免信用卡立即開通，即刻暢享全站 {TOOLS.length} 個工具。
                </p>
              </div>
              <Link href="/register" className="mt-5 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs">
                立即領取 <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm flex flex-col justify-between">
              <div>
                <motion.div whileHover={{ scale: 1.1 }} className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50">
                  <CalendarCheck className="h-7 w-7 text-amber-500" />
                </motion.div>
                <h3 className="mt-3.5 text-base font-black text-[#0F172A]">每日簽到領點數</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#475569] font-medium">
                  每天回到會員總覽打卡一次：免費 10 點／PRO 20 點／ULTIMATE 50 點。
                </p>
              </div>
              <Link href="/dashboard" className="mt-5 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-black text-[#0F172A] hover:border-[#0284C7] transition">
                前往簽到 <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm flex flex-col justify-between">
              <div>
                <motion.div whileHover={{ scale: 1.1 }} className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-50">
                  <Users className="h-7 w-7 text-purple-600" />
                </motion.div>
                <h3 className="mt-3.5 text-base font-black text-[#0F172A]">邀請好友送 20 點</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#475569] font-medium">
                  分享專屬邀請碼，好友註冊成功雙方各得 20 點。
                </p>
              </div>
              <Link href="/dashboard" className="mt-5 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-black text-[#0F172A] hover:border-[#0284C7] transition">
                複製邀請碼 <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm flex flex-col justify-between">
              <div>
                <motion.div whileHover={{ scale: 1.1 }} className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50">
                  <Sparkles className="h-7 w-7 text-rose-500" />
                </motion.div>
                <h3 className="mt-3.5 text-base font-black text-[#0F172A]">專屬序號兌換</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#475569] font-medium">
                  輸入官方流通之專屬序號，點數立即入帳且永久有效。
                </p>
              </div>
              <Link href="/dashboard/credits" className="mt-5 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-black text-[#0F172A] hover:border-[#0284C7] transition">
                輸入代碼兌換 <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </StaggerItem>
        </Stagger>
      </section>

      {/* ===== FEATURES BENTO ===== */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16 lg:py-24">
        <Reveal className="text-center">
          <p className="home-eyebrow inline-flex items-center gap-1.5 text-xs font-black tracking-widest text-[#0284C7] bg-[#E0F2FE] px-3.5 py-1 rounded-full">
            <Heart className="h-4 w-4" /> WHY FLUXKIT
          </p>
          <h2 className="mt-3 text-3xl font-black text-[#0F172A] sm:text-4xl">強大、安全、透明</h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm font-medium text-[#475569]">
            媲美專業級桌面軟體的線上檔案處理工作區
          </p>
        </Reveal>

        <Stagger className="mt-12 grid gap-5 md:grid-cols-3">
          <StaggerItem className="md:col-span-2">
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-8 shadow-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E0F2FE]">
                <ShieldCheck className="h-6 w-6 text-[#0284C7]" />
              </div>
              <h3 className="mt-5 text-xl font-black text-[#0F172A]">本地工具 100% 瀏覽器端隔離處理</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#334155] font-medium">
                本地工具的處理引擎（Canvas、FFmpeg.wasm、pdf-lib、SheetJS、JSZip）直接在您的瀏覽器沙盒中運作，檔案不離開裝置。AI 雲端工具會將檔案傳送至 AI 服務處理；人臉自動馬賽克的 AI 偵測在瀏覽器端執行，照片不上傳。
              </p>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-8 shadow-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E0F2FE]">
                <Coins className="h-6 w-6 text-[#0284C7]" />
              </div>
              <h3 className="mt-5 text-xl font-black text-[#0F172A]">成功才扣點</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#334155] font-medium">
                執行前預估成本，若因編碼器錯誤或中斷導致任務失敗，系統以資料庫事務原子退還點數，絕無假扣點。
              </p>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-8 shadow-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-50">
                <Sparkles className="h-6 w-6 text-purple-600" />
              </div>
              <h3 className="mt-5 text-xl font-black text-[#0F172A]">圖片升頻與 4K 影片處理</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#334155] font-medium">
                照片以插值演算法放大至 3840px、影片以 Lanczos 重採樣 4K UHD，一般會員亦可以 5 倍點數免升級直接體驗旗艦效果。
              </p>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-8 shadow-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E0F2FE]">
                <Settings2 className="h-6 w-6 text-[#0284C7]" />
              </div>
              <h3 className="mt-5 text-xl font-black text-[#0F172A]">標準 / PRO 雙模式</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#334155] font-medium">
                新手直覺一鍵完成；專業創作者可展開 CRF 碼率、羽化遮罩與取樣率控制面板。
              </p>
            </div>
          </StaggerItem>

          <StaggerItem>
            <div className="card-hover group h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-8 shadow-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E0F2FE]">
                <BarChart3 className="h-6 w-6 text-[#0284C7]" />
              </div>
              <h3 className="mt-5 text-xl font-black text-[#0F172A]">完整歷史與流水</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#334155] font-medium">
                工作紀錄、常用自訂預設與點數流水隨時查閱，介面清爽絕無侵入式廣告干擾。
              </p>
            </div>
          </StaggerItem>
        </Stagger>
      </section>

      {/* ===== TOOLS SHOWCASE ===== */}
      <section className="border-y-2 border-[#E2E8F0] bg-white py-16 lg:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <Reveal className="text-center">
            <p className="home-eyebrow inline-flex items-center gap-1.5 text-xs font-black tracking-widest text-[#0284C7] bg-[#E0F2FE] px-3.5 py-1 rounded-full">
              <Wand2 className="h-4 w-4" /> TOOL STUDIO
            </p>
            <h2 className="mt-3 text-3xl font-black text-[#0F172A] sm:text-4xl">探索工具中心</h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm font-medium text-[#475569]">
              切換分類快速瀏覽，點擊任一卡片即可進入專屬獨立工作頁面
            </p>
          </Reveal>

          <Reveal delay={0.1} className="mt-10">
            <ToolTabs />
          </Reveal>

          <Reveal className="mt-10 text-center">
            <Link
              href="/tools"
              className="group inline-flex items-center gap-2 rounded-2xl border-2 border-[#E2E8F0] bg-white px-7 py-3.5 text-sm font-black text-[#0F172A] transition hover:border-[#0284C7] hover:bg-[#F8FAFC]"
            >
              檢視全部 {TOOLS.length} 個工具 <ArrowRight className="h-4 w-4 text-[#0284C7] transition group-hover:translate-x-1" />
            </Link>
          </Reveal>
        </div>
      </section>

      {/* ===== 會員方案介紹 ===== */}
      <MemberIntro />

      {/* ===== HOW IT WORKS ===== */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16 lg:py-24">
        <Reveal className="text-center">
          <p className="inline-flex items-center gap-1.5 text-xs font-black tracking-widest text-[#0284C7] bg-[#E0F2FE] px-3.5 py-1 rounded-full">
            <Rocket className="h-4 w-4" /> WORKFLOW
          </p>
          <h2 className="mt-3 text-3xl font-black text-[#0F172A] sm:text-4xl">簡單四步，極速交付</h2>
        </Reveal>

        <Stagger className="relative mt-14 grid gap-6 md:grid-cols-4">
          {[
            [<UploadCloud key="a" className="h-6 w-6 text-[#0284C7]" />, "1. 上傳檔案", "拖放檔案進入工作區，即時解析大小與相容性"],
            [<Settings2 key="b" className="h-6 w-6 text-[#0284C7]" />, "2. 調整參數", "選擇標準品質或開啟 PRO 進階細部微調"],
            [<Coins key="c" className="h-6 w-6 text-[#0284C7]" />, "3. 預估扣點", "明確顯示任務成本，扣點規則公開透明"],
            [<Download key="d" className="h-6 w-6 text-[#0284C7]" />, "4. 即時下載", "瀏覽器本地高保真編碼，秒速下載成品"],
          ].map(([ic, t, d]) => (
            <StaggerItem key={t as string}>
              <div className="card-hover h-full rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E0F2FE]">
                  {ic}
                </div>
                <h3 className="mt-4 text-base font-black text-[#0F172A]">{t}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#475569] font-medium">{d}</p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* ===== FAQ ===== */}
      <section className="border-t-2 border-[#E2E8F0] bg-white py-16 lg:py-24">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <Reveal className="text-center">
            <p className="inline-flex items-center gap-1.5 text-xs font-black tracking-widest text-[#0284C7] bg-[#E0F2FE] px-3.5 py-1 rounded-full">
              <LifeBuoy className="h-4 w-4" /> FAQ
            </p>
            <h2 className="mt-3 text-3xl font-black text-[#0F172A] sm:text-4xl">常見問答</h2>
          </Reveal>
          <Reveal delay={0.1} className="mt-10">
            <FaqAccordion />
          </Reveal>
        </div>
      </section>

      {/* ===== CTA ===== */}
      <section className="relative overflow-hidden border-t-2 border-[#E2E8F0] bg-white py-20 text-center">
        <div className="mx-auto max-w-3xl px-4">
          <Reveal>
            <div className="flex justify-center">
              <FluxLogo size={70} withText={false} animated />
            </div>
            <h2 className="mt-5 text-3xl font-black text-[#0F172A] sm:text-4xl">
              立即開啟您的全能媒體工作室
            </h2>
            <p className="mt-3 text-sm font-medium text-[#475569]">
              免費註冊立即獲贈 50 點，每天簽到再享點數獎勵。
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/register"
                className="btn-shine rounded-2xl bg-[#0284C7] px-8 py-4 text-sm font-black text-white hover:bg-[#0369A1] transition shadow-lg shadow-[#0284C7]/25"
              >
                免費註冊領 50 點
              </Link>
              <Link
                href="/tools"
                className="rounded-2xl border-2 border-[#E2E8F0] bg-white px-8 py-4 text-sm font-black text-[#0F172A] hover:border-[#0284C7] transition"
              >
                探索全部工具
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
