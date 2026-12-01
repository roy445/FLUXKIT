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
  Bell,
} from "lucide-react";
import { FluxLogo } from "./Logo";
import { FestivalPicker, FESTIVAL_PICKER_OPTIONS } from "./FestivalPicker";
import { useFestivalTheme } from "./FestivalThemeProvider";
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
  const [unreadCount, setUnreadCount] = useState(0);
  const pathname = usePathname();
  const { choice: festivalChoice, setChoice: setFestivalChoice } = useFestivalTheme();

  useEffect(() => {
    const refreshInbox = () => {
      fetch("/api/notifications", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setUnreadCount((d?.notifications ?? []).filter((item: { isRead: boolean }) => !item.isRead).length))
        .catch(() => {});
    };
    const refreshMe = () => {
      fetch("/api/auth/me")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          setMe(d?.user ?? null);
          if (d?.user) refreshInbox(); else setUnreadCount(0);
        })
        .catch(() => {});
    };
    refreshMe();
    const timer = window.setInterval(refreshInbox, 15000);
    window.addEventListener("fluxkit:credits-updated", refreshMe);
    window.addEventListener("fluxkit:auth-updated", refreshMe);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("fluxkit:credits-updated", refreshMe);
      window.removeEventListener("fluxkit:auth-updated", refreshMe);
    };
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
                      {t.requiresPro && (
                        <span className="badge-pro shrink-0 rounded-full px-1.5 py-0.2 text-[9px] font-black">
                          PRO
                        </span>
                      )}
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
                {t.requiresPro && (
                  <span className="badge-pro rounded-full px-2 py-0.5 text-[9px] font-black">
                    PRO
                  </span>
                )}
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
      className="sticky top-0 z-50 border-b-2 border-[#E2E8F0] bg-white/95 backdrop-blur-md"
      onMouseLeave={() => setActiveMenu(null)}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="shrink-0 transition hover:opacity-90">
          <FluxLogo />
        </Link>

        <nav className="hidden lg:flex items-center gap-1 text-sm font-bold text-[#334155]">
          {NAV.map((item) => (
            <div key={item.label} onMouseEnter={() => setActiveMenu(item.key)} className="relative">
              <Link
                href={item.href}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-2 transition ${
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

        <div className="ml-auto flex items-center gap-2.5">
          <div className="hidden md:block">
            <FestivalPicker />
          </div>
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
              className="w-40 rounded-full border-2 border-[#E2E8F0] bg-[#F8FAFC] py-1.5 pl-9 pr-3 text-xs font-bold text-[#0F172A] outline-none transition focus:w-56 focus:border-[#0284C7] focus:bg-white"
            />
          </div>

          {me ? (
            <>
              <Link href="/dashboard/notifications" aria-label="站內信箱" title="站內信箱" className="relative rounded-full p-2 text-[#475569] transition hover:bg-[#F1F5F9] hover:text-[#0284C7]">
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black text-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}
              </Link>
              {/* 專屬會員方案主題膠囊與點數展示 */}
              <Link
                href="/dashboard/credits"
                className={`hidden sm:flex items-center gap-1.5 rounded-full border-2 px-3.5 py-1.5 text-xs font-black transition shadow-xs hover:scale-105 ${
                  (me.planName || "").toLowerCase().includes("ultimate")
                    ? "border-cyan-300 bg-gradient-to-r from-slate-900 to-slate-800 text-cyan-300 shadow-cyan-500/20"
                    : Boolean(me.canProMode)
                    ? "border-purple-300 bg-purple-50 text-purple-950 shadow-purple-500/15"
                    : "border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]"
                }`}
              >
                <Coins className={`w-4 h-4 ${Boolean(me.canProMode) ? "text-purple-600" : "text-[#0284C7]"}`} />
                <span>{me.balance} 點</span>
                {(me.planName || "").toLowerCase().includes("ultimate") ? (
                  <span className="rounded-full bg-cyan-400 text-black px-1.5 py-0.2 text-[9px] font-black uppercase">
                    ULTIMATE
                  </span>
                ) : Boolean(me.canProMode) ? (
                  <span className="badge-pro rounded-full px-1.5 py-0.2 text-[9px] font-black uppercase">
                    PRO
                  </span>
                ) : null}
              </Link>

              <div className="relative">
                <button
                  onClick={() => setMenu(!menu)}
                  className={`flex items-center gap-2 rounded-full border-2 bg-white py-1 pl-1 pr-3 text-xs font-bold text-[#0F172A] transition hover:shadow-md ${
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
                  <span className="hidden sm:block max-w-24 truncate">{me.name}</span>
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
                className="rounded-xl px-3.5 py-2 text-xs font-bold text-[#334155] transition hover:text-[#0284C7]"
              >
                登入
              </Link>
              <Link
                href="/register"
                className="btn-shine rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white transition hover:bg-[#0369A1] shadow-md shadow-[#0284C7]/20"
              >
                免費註冊
              </Link>
            </>
          )}

          <button
            className="lg:hidden p-2 rounded-xl hover:bg-[#F1F5F9]"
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
            className="absolute inset-x-0 top-full hidden border-b-2 border-[#E2E8F0] bg-white/98 shadow-xl backdrop-blur-xl lg:block"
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
            className="overflow-hidden border-t-2 border-[#E2E8F0] bg-white lg:hidden"
          >
            <div className="px-4 py-3 flex flex-col gap-1 text-sm max-h-[70vh] overflow-y-auto scrollbar-thin">
              <Link href="/" className="rounded-xl px-3 py-2 font-bold text-[#0F172A] hover:bg-[#F1F5F9]">
                首頁
              </Link>
              <div className="rounded-xl bg-[#F8FAFC] px-3 py-2">
                <p className="text-xs font-black text-[#64748B]">節慶主題</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {FESTIVAL_PICKER_OPTIONS.map((o) => {
                    const Icon = o.icon;
                    const active = festivalChoice === o.key;
                    return (
                      <button
                        key={o.key}
                        type="button"
                        onClick={() => setFestivalChoice(o.key)}
                        className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition ${
                          active
                            ? "border-[#0284C7] bg-[#E0F2FE] text-[#0284C7]"
                            : "border-[#E2E8F0] bg-white text-[#475569]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                onClick={() => setMobileExpanded(mobileExpanded === "tools" ? null : "tools")}
                className="flex items-center justify-between rounded-xl px-3 py-2 font-bold text-[#0F172A] hover:bg-[#F1F5F9]"
              >
                所有工具
                <ChevronDown
                  className={`h-4 w-4 transition ${mobileExpanded === "tools" ? "rotate-180" : ""}`}
                />
              </button>
              <AnimatePresence initial={false}>
                {mobileExpanded === "tools" && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden pl-4"
                  >
                    {(Object.keys(CATEGORY_LABEL) as ToolCategory[]).map((cat) => (
                      <div key={cat} className="py-1">
                        <Link
                          href={`/tools/${cat}`}
                          className="flex items-center gap-2 px-3 py-1 font-black text-[#0284C7]"
                        >
                          {CAT_ICON[cat]}
                          {CATEGORY_LABEL[cat]}
                        </Link>
                        {toolsByCat(cat).map((t) => (
                          <Link
                            key={t.id}
                            href={`/tools/${cat}/${t.id}`}
                            className="flex items-center justify-between rounded-lg px-6 py-1 text-xs font-semibold text-[#475569] hover:text-[#0284C7]"
                          >
                            <span>{t.name}</span>
                            {t.requiresPro && (
                              <span className="badge-pro rounded-full px-1.5 py-0.2 text-[9px] font-black">
                                PRO
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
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
                  className="rounded-xl px-3 py-2 font-bold text-[#0F172A] hover:bg-[#F1F5F9]"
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
