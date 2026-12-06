"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search,
  Coins,
  Menu,
  X,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  User,
  Settings,
  ArrowRight,
  Image as ImageIcon,
  Video,
  FileText,
  Music,
  FolderArchive,
  Sparkles,
  Home,
  LayoutGrid,
  Crown,
  LifeBuoy,
} from "lucide-react";
import { FluxLogo } from "./Logo";
import { InstallButton } from "./InstallButton";
import { NotificationBell } from "./NotificationBell";
import { useDiscoverySettings } from "./useDiscoverySettings";
import { TOOLS, CATEGORY_LABEL, type ToolCategory } from "@/lib/tools";

interface Me {
  name: string;
  email: string;
  balance: number;
  planName: string;
  planSlug?: string;
  canProMode?: boolean;
  role: string;
}

const CAT_ICON: Record<ToolCategory, React.ReactNode> = {
  image: <ImageIcon className="h-4 w-4 text-[#0284C7]" />,
  video: <Video className="h-4 w-4 text-[#0284C7]" />,
  pdf: <FileText className="h-4 w-4 text-[#0284C7]" />,
  audio: <Music className="h-4 w-4 text-[#0284C7]" />,
  document: <FileText className="h-4 w-4 text-[#0284C7]" />,
  converter: <Sparkles className="h-4 w-4 text-[#0284C7]" />,
  file: <FolderArchive className="h-4 w-4 text-[#0284C7]" />,
};

type MenuKey = "tools" | "image" | "video" | "pdf" | "pricing" | "help" | null;

export function Header() {
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState("");
  const [activeMenu, setActiveMenu] = useState<MenuKey>(null);
  const [mobileExpanded, setMobileExpanded] = useState<string | null>(null);
  const { settings: discovery, loaded: discoveryLoaded } = useDiscoverySettings();
  const pathname = usePathname();

  useEffect(() => {
    const refreshMe = () => {
      fetch("/api/auth/me")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          setMe(d?.user ?? null);
        })
        .catch(() => {});
    };
    refreshMe();
    window.addEventListener("fluxkit:credits-updated", refreshMe);
    window.addEventListener("fluxkit:auth-updated", refreshMe);
    return () => {
      window.removeEventListener("fluxkit:credits-updated", refreshMe);
      window.removeEventListener("fluxkit:auth-updated", refreshMe);
    };
  }, [pathname]);

  // 換頁時關掉所有選單：頁首在 layout 裡不會隨換頁重掛，若不關，
  // 點了工具後選單還蓋在新頁面上，看起來就像點了沒反應。
  useEffect(() => {
    setOpen(false);
    setMenu(false);
    setActiveMenu(null);
    setMobileExpanded(null);
  }, [pathname]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  }

  const toolsByCat = (cat: ToolCategory) => TOOLS.filter((t) => t.category === cat);

  function MegaPanel({ menuKey }: { menuKey: MenuKey }) {
    if (menuKey === "tools") {
      return (
        <div className="grid grid-cols-4 gap-6">
          {(Object.keys(CATEGORY_LABEL) as ToolCategory[]).map((cat) => (
            <div key={cat}>
              <Link
                href={`/tools/${cat}`}
                className="mb-2 flex items-center gap-2 text-sm font-black text-[#0F172A] hover:text-[#0284C7]"
              >
                {CAT_ICON[cat]}
                {CATEGORY_LABEL[cat]}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <ul className="space-y-1">
                {toolsByCat(cat).slice(0, 6).map((t) => (
                  <li key={t.id}>
                    <Link
                      href={`/tools/${cat}/${t.id}`}
                      className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#334155] transition hover:bg-[#F1F5F9] hover:text-[#0284C7]"
                    >
                      <span className="truncate">{t.name}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {t.isAi && (
                          <span className="rounded-full bg-violet-100 px-1.5 py-0.2 text-[9px] font-black text-violet-700">
                            AI
                          </span>
                        )}
                        {t.requiresPro && (
                          <span className="badge-pro rounded-full px-1.5 py-0.2 text-[9px] font-black">
                            PRO
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      );
    }
    if (menuKey === "image" || menuKey === "video" || menuKey === "pdf") {
      const cat = menuKey as ToolCategory;
      return (
        <div className="grid grid-cols-2 gap-2">
          {toolsByCat(cat).map((t) => (
            <Link
              key={t.id}
              href={`/tools/${cat}/${t.id}`}
              className="group rounded-2xl p-3 border border-transparent hover:border-[#E2E8F0] hover:bg-[#F8FAFC] transition"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-black text-[#0F172A] group-hover:text-[#0284C7]">
                  {t.name}
                </p>
                <span className="flex shrink-0 items-center gap-1">
                  {t.isAi && (
                    <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[9px] font-black text-violet-700">
                      AI
                    </span>
                  )}
                  {t.requiresPro && (
                    <span className="badge-pro rounded-full px-2 py-0.5 text-[9px] font-black">
                      PRO
                    </span>
                  )}
                </span>
              </div>
              <p className="mt-1 line-clamp-1 text-xs text-[#475569] font-medium">
                {t.description}
              </p>
            </Link>
          ))}
        </div>
      );
    }
    if (menuKey === "pricing") {
      return (
        <div className="space-y-2">
          {[
            ["會員方案總覽", "/pricing", "Free、Professional、Ultimate 方案特色與對照"],
            ["訂閱方案中心", "/dashboard/subscription", "管理目前方案等級與升級付款"],
            ["點數錢包與流水", "/dashboard/credits", "即時查看任務消耗、簽到獎勵與充值流水"],
          ].map(([l, h, d]) => (
            <Link
              key={h}
              href={h}
              className="block rounded-2xl p-3 border border-transparent hover:border-[#E2E8F0] hover:bg-[#F8FAFC] transition"
            >
              <p className="text-sm font-black text-[#0F172A]">{l}</p>
              <p className="mt-0.5 text-xs text-[#475569] font-medium">{d}</p>
            </Link>
          ))}
        </div>
      );
    }
    if (menuKey === "help") {
      return (
        <div className="space-y-2">
          {[
            ["幫助中心", "/help", "核心操作步驟與常見疑問解答"],
            ["常見問題 FAQ", "/faq", "格式支援、扣點與安全指南"],
            ["意見回饋中心", "/dashboard/feedback", "提交新功能建議與問題回報，參與投票"],
            ["關於 FLUXKIT", "/about", "工作區技術架構與開源宣告"],
          ].map(([l, h, d]) => (
            <Link
              key={h}
              href={h}
              className="block rounded-2xl p-3 border border-transparent hover:border-[#E2E8F0] hover:bg-[#F8FAFC] transition"
            >
              <p className="text-sm font-black text-[#0F172A]">{l}</p>
              <p className="mt-0.5 text-xs text-[#475569] font-medium">{d}</p>
            </Link>
          ))}
        </div>
      );
    }
    return null;
  }

  const NAV: { label: string; href: string; key: MenuKey; wide?: boolean; icon: React.ReactNode }[] = [
    { label: "首頁", href: "/", key: null, icon: <Home className="h-4 w-4 text-[#0284C7]" /> },
    { label: "所有工具", href: "/tools", key: "tools", wide: true, icon: <LayoutGrid className="h-4 w-4 text-[#0284C7]" /> },
    { label: "圖片工具", href: "/tools/image", key: "image", icon: <ImageIcon className="h-4 w-4 text-[#0284C7]" /> },
    { label: "影片工具", href: "/tools/video", key: "video", icon: <Video className="h-4 w-4 text-[#0284C7]" /> },
    { label: "PDF 工具", href: "/tools/pdf", key: "pdf", icon: <FileText className="h-4 w-4 text-[#0284C7]" /> },
    { label: "會員方案", href: "/pricing", key: "pricing", icon: <Crown className="h-4 w-4 text-[#0284C7]" /> },
    { label: "幫助中心", href: "/help", key: "help", icon: <LifeBuoy className="h-4 w-4 text-[#0284C7]" /> },
  ];

  return (
    <header
      // sticky 頂部貼齊安全區：安裝版 PWA（viewport-fit=cover）時，捲動
      // 到頂的頁首停在瀏海/狀態列下方，而不是被它蓋住；一般瀏覽器
      // env() 為 0，行為不變。
      className="sticky top-[env(safe-area-inset-top,0px)] z-50 border-b-2 border-[#E2E8F0] bg-white/95 backdrop-blur-md"
      onMouseLeave={() => setActiveMenu(null)}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-1 px-2 sm:gap-4 sm:px-6">
        <Link href="/" className="flex min-h-11 shrink-0 items-center transition hover:opacity-90">
          {/* 頁首標誌不帶副標：副標比字標寬 43px，頁首預算塞不下 */}
          <FluxLogo withSubtext={false} />
        </Link>

        {/* 桌機導覽：1280px 容器塞不下 7 個連結＋logo＋搜尋＋登入/用戶列，
            所以導覽只在 ≥xl 出現（以下用漢堡選單），連結一律不換行、
            不可壓縮——中文按字換行會被擠成直排字，之前就是這樣壞的。
            點數膠囊與安裝按鈕移出頁首列（點數進用戶下拉選單，
            安裝按鈕改放頁尾＋漢堡選單），否則預算永遠不夠。 */}
        <nav className="hidden shrink-0 items-center gap-0.5 text-sm font-bold text-[#334155] xl:flex">
          {NAV.map((item) => (
            <div key={item.label} onMouseEnter={() => setActiveMenu(item.key)} className="relative">
              <Link
                href={item.href}
                className={`flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-xl px-1.5 py-2 transition ${
                  activeMenu === item.key && item.key
                    ? "bg-[#E0F2FE] text-[#0284C7]"
                    : "hover:bg-[#F1F5F9] hover:text-[#0284C7]"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.key && (
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#64748B] transition-transform duration-300 ${
                      activeMenu === item.key ? "rotate-180" : ""
                    }`}
                  />
                )}
              </Link>
            </div>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-2.5">
          {/* 安裝按鈕已移出頁首列（頁首寬度預算不夠）：桌機版在頁尾，
              手機版在漢堡選單裡。搜尋框固定 w-28，不再 focus 放大——
              放大會把整列推出 1280px 容器，造成橫向捲動。 */}
          {/* 快速搜尋按鈕：觸控裝置沒有 Cmd/Ctrl+K，<md 顯示按鈕開選單；
              桌機用原本的搜尋框＋快捷鍵。功能關閉時不出現。 */}
          {discoveryLoaded && discovery.quickSearchEnabled && (
            <button
              onClick={() => window.dispatchEvent(new Event("fluxkit:open-command-palette"))}
              aria-label="搜尋工具"
              title="搜尋工具"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-[#475569] transition hover:bg-[#F1F5F9] hover:text-[#0284C7] md:hidden"
            >
              <Search className="h-5 w-5" />
            </button>
          )}
          <div className="relative hidden md:block">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#64748B]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && query.trim()) {
                  window.location.href = "/tools?q=" + encodeURIComponent(query);
                }
              }}
              placeholder="搜尋工具…"
              className="h-11 w-24 rounded-full border-2 border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 text-xs font-bold text-[#0F172A] outline-none transition focus:border-[#0284C7] focus:bg-white"
            />
          </div>

          {me ? (
            <>
              {/* 點數餘額固定顯示在頁首列（不可只藏在下拉選單裡）：桌機
                  精簡版是錢幣圖示＋數字＋「點」；<sm 寬度只夠放數字版
                  chip（錢幣圖示＋數字，不寫「點」），點下去一樣進點數
                  流水頁。功能關閉時手機維持舊行為（餘額只在下拉選單）。 */}
              <Link
                href="/dashboard/credits"
                title="點數餘額"
                className="hidden min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#E2E8F0] bg-white px-3 py-1 text-xs font-black text-[#0369A1] transition hover:border-[#0284C7] hover:bg-[#F0F9FF] sm:flex"
              >
                <Coins className="h-3.5 w-3.5" />
                {me.balance} 點
              </Link>
              {discoveryLoaded && discovery.mobilePointsChipEnabled && (
                <Link
                  href="/dashboard/credits"
                  title="點數餘額"
                  aria-label={`點數餘額 ${me.balance} 點`}
                  className="flex min-h-11 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border-2 border-[#E2E8F0] bg-white px-1.5 py-1 text-xs font-black text-[#0369A1] transition hover:border-[#0284C7] hover:bg-[#F0F9FF] sm:hidden"
                >
                  <Coins className="h-3.5 w-3.5 max-[399px]:hidden" />
                  {me.balance}
                </Link>
              )}
              <NotificationBell enabled={discoveryLoaded && discovery.jobNotificationsEnabled} />
              {/* 點數膠囊已移出頁首列（寬度預算不夠）：餘額改顯示在下方
                  用戶下拉選單頂部，點數流水頁不變。 */}

              <div className="relative">
                <button
                  onClick={() => setMenu(!menu)}
                  className={`flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border-2 bg-white py-1 pl-1 pr-2 text-xs font-bold text-[#0F172A] transition hover:shadow-md sm:pr-3 ${
                    (me.planName || "").toLowerCase().includes("ultimate")
                      ? "border-cyan-400 ring-2 ring-cyan-400/20"
                      : Boolean(me.canProMode)
                      ? "border-purple-400 ring-2 ring-purple-400/20"
                      : "border-[#E2E8F0] hover:border-[#0284C7]"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-black text-white shadow-xs ${
                      (me.planName || "").toLowerCase().includes("ultimate")
                        ? "bg-gradient-to-tr from-cyan-400 to-blue-600 text-black"
                        : Boolean(me.canProMode)
                        ? "badge-pro"
                        : "bg-[#0284C7]"
                    }`}
                  >
                    {me.name.slice(0, 1).toUpperCase()}
                  </span>
                  {/* 名字不放頁首按鈕（寬度預算不夠，長名字會把整列推出容器）；
                      名字與餘額都在下方下拉選單頂部顯示。 */}
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#64748B] transition-transform duration-300 ${
                      menu ? "rotate-180" : ""
                    }`}
                  />
                </button>

                <AnimatePresence>
                  {menu && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.97 }}
                      transition={{ duration: 0.2 }}
                      className="absolute right-0 mt-2 w-56 rounded-2xl border-2 border-[#E2E8F0] bg-white p-2 shadow-xl z-50"
                    >
                      <div className="px-3 py-2 border-b border-[#F1F5F9]">
                        <p className="text-sm font-black text-[#0F172A]">{me.name}</p>
                        <p className="text-xs font-semibold text-[#64748B]">
                          {me.email} · {me.planName}
                        </p>
                        <p className="mt-1 flex items-center gap-1.5 text-xs font-black text-[#0369A1]">
                          <Coins className="h-3.5 w-3.5" />
                          餘額 {me.balance} 點
                        </p>
                      </div>
                      {[
                        ["會員中心", "/dashboard", <LayoutDashboard key="a" className="w-4 h-4" />],
                        ["點數流水", "/dashboard/credits", <Coins key="b" className="w-4 h-4" />],
                        ["個人資料", "/dashboard/profile", <User key="c" className="w-4 h-4" />],
                        ["設定", "/dashboard/settings", <Settings key="d" className="w-4 h-4" />],
                      ].map(([l, h, ic]) => (
                        <Link
                          key={h as string}
                          href={h as string}
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold text-[#334155] transition hover:bg-[#F8FAFC] hover:text-[#0284C7]"
                        >
                          {ic}
                          {l}
                        </Link>
                      ))}
                      {me.role === "admin" && (
                        <Link
                          href="/admin"
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-black text-[#0284C7] hover:bg-[#E0F2FE]"
                        >
                          管理後台
                        </Link>
                      )}
                      <button
                        onClick={logout}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50"
                      >
                        <LogOut className="w-4 h-4" />
                        登出
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-bold text-[#334155] transition hover:text-[#0284C7]"
              >
                登入
              </Link>
              <Link
                href="/register"
                className="btn-shine flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl bg-[#0284C7] px-3 py-2.5 text-xs font-black text-white transition hover:bg-[#0369A1] shadow-md shadow-[#0284C7]/20 sm:px-4"
              >
                {/* 360px 頁首塞不下「免費註冊」四個字，<sm 只顯示「註冊」 */}
                <span className="hidden sm:inline">免費註冊</span>
                <span className="sm:hidden">註冊</span>
              </Link>
            </>
          )}

          <button
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl hover:bg-[#F1F5F9] xl:hidden"
            onClick={() => setOpen(!open)}
            aria-label="選單"
          >
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mega Menu Panel */}
      <AnimatePresence>
        {activeMenu && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onMouseEnter={() => setActiveMenu(activeMenu)}
            // 桌機 mega menu 必須有自己的高度上限＋內部捲軸：圖片分類面板
            // 實測 708px 高，1440x768 視窗下底部超出 76px、且 absolute 面板
            // 不跟頁面捲動，底部項目永遠點不到。cap 扣掉橫幅＋頁首高度。
            className="absolute inset-x-0 top-full hidden max-h-[calc(100dvh-9rem)] overflow-y-auto overscroll-contain border-b-2 border-[#E2E8F0] bg-white/98 shadow-xl backdrop-blur-xl scrollbar-thin xl:block"
          >
            <div className={`mx-auto max-w-7xl px-6 py-6 ${activeMenu === "tools" ? "" : "max-w-3xl"}`}>
              <MegaPanel menuKey={activeMenu} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile menu */}
      <AnimatePresence>
        {open && (
          <motion.nav
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="overflow-hidden border-t-2 border-[#E2E8F0] bg-white xl:hidden"
          >
            <div className="px-4 py-3 flex flex-col gap-1 text-sm max-h-[70vh] overflow-y-auto scrollbar-thin">
              {/* 安裝按鈕：<md 時只在漢堡選單裡出現（頁首塞不下） */}
              <div className="pb-1 md:hidden">
                <InstallButton />
              </div>
              <Link href="/" className="flex min-h-11 items-center rounded-xl px-3 py-2.5 font-bold text-[#0F172A] hover:bg-[#F1F5F9]">
                首頁
              </Link>
              <button
                onClick={() => setMobileExpanded(mobileExpanded === "tools" ? null : "tools")}
                className="flex min-h-11 items-center justify-between rounded-xl px-3 py-2.5 font-bold text-[#0F172A] hover:bg-[#F1F5F9]"
              >
                所有工具
                <ChevronDown
                  className={`h-4 w-4 transition ${mobileExpanded === "tools" ? "rotate-180" : ""}`}
                />
              </button>
              {/* 展開清單不用 framer-motion 的 height:"auto"：實測它量出 79px
                  固定高度後把 3136px 的清單夾住（70 個連結只剩 13 個可見），
                  而外層 max-h-[70vh] 捲軸又以為內容只有 591px 而不捲——
                  展開的項目永遠到不了。改用 grid-template-rows 0fr/1fr
                  展開（內在高度，不經量測），捲動交給外層 overflow-y-auto
                  容器；收起時內容設 invisible，避免鍵盤 Tab 進收起的連結。 */}
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
                  mobileExpanded === "tools" ? "[grid-template-rows:1fr] opacity-100" : "[grid-template-rows:0fr] opacity-0"
                }`}
                aria-hidden={mobileExpanded === "tools" ? undefined : true}
              >
                <div className={`min-h-0 overflow-hidden pl-4 ${mobileExpanded === "tools" ? "" : "invisible"}`}>
                  {(Object.keys(CATEGORY_LABEL) as ToolCategory[]).map((cat) => (
                    <div key={cat} className="py-1">
                      <Link
                        href={`/tools/${cat}`}
                        className="flex min-h-11 items-center gap-2 px-3 py-2.5 font-black text-[#0284C7]"
                      >
                        {CAT_ICON[cat]}
                        {CATEGORY_LABEL[cat]}
                      </Link>
                      {toolsByCat(cat).map((t) => (
                        <Link
                          key={t.id}
                          href={`/tools/${cat}/${t.id}`}
                          className="flex min-h-11 items-center justify-between rounded-lg px-6 py-2.5 text-xs font-semibold text-[#475569] hover:text-[#0284C7]"
                        >
                          <span>{t.name}</span>
                          <span className="flex shrink-0 items-center gap-1">
                            {t.isAi && (
                              <span className="rounded-full bg-violet-100 px-1.5 py-0.2 text-[9px] font-black text-violet-700">
                                AI
                              </span>
                            )}
                            {t.requiresPro && (
                              <span className="badge-pro rounded-full px-1.5 py-0.2 text-[9px] font-black">
                                PRO
                              </span>
                            )}
                          </span>
                        </Link>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
              {[
                ["圖片工具", "/tools/image"],
                ["影片工具", "/tools/video"],
                ["PDF 工具", "/tools/pdf"],
                ["音訊工具", "/tools/audio"],
                ["文件工具", "/tools/document"],
                ["會員方案", "/pricing"],
                ["幫助中心", "/help"],
                ["會員中心", "/dashboard"],
              ].map(([l, h]) => (
                <Link
                  key={h}
                  href={h}
                  className="flex min-h-11 items-center rounded-xl px-3 py-2.5 font-bold text-[#0F172A] hover:bg-[#F1F5F9]"
                >
                  {l}
                </Link>
              ))}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
