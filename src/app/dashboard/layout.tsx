import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import {
  LayoutDashboard,
  User,
  Coins,
  BarChart3,
  History,
  Bookmark,
  MessageSquare,
  Bell,
  Settings,
  Crown,
  ArrowLeft,
  Sparkles,
  Gem,
  Ticket,
} from "lucide-react";

export const dynamic = "force-dynamic";

const NAV = [
  ["總覽", "/dashboard", <LayoutDashboard key="a" className="h-4 w-4 text-[#0284C7]" />],
  ["點數錢包 & 兌換", "/dashboard/credits", <Coins key="c" className="h-4 w-4 text-[#0284C7]" />],
  ["個人資料", "/dashboard/profile", <User key="b" className="h-4 w-4 text-[#0284C7]" />],
  ["使用分析", "/dashboard/usage", <BarChart3 key="d" className="h-4 w-4 text-[#0284C7]" />],
  ["處理歷史", "/dashboard/history", <History key="e" className="h-4 w-4 text-[#0284C7]" />],
  ["我的預設", "/dashboard/presets", <Bookmark key="f" className="h-4 w-4 text-[#0284C7]" />],
  ["意見回饋", "/dashboard/feedback", <MessageSquare key="g" className="h-4 w-4 text-[#0284C7]" />],
  ["通知", "/dashboard/notifications", <Bell key="h" className="h-4 w-4 text-[#0284C7]" />],
  ["訂閱方案", "/dashboard/subscription", <Crown key="i" className="h-4 w-4 text-[#7C3AED]" />],
  ["設定", "/dashboard/settings", <Settings key="j" className="h-4 w-4 text-[#0284C7]" />],
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await ensureSeed();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const isUltimate = (user.planName || "").toLowerCase().includes("ultimate");
  const isPro = user.canProMode && !isUltimate;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:px-6 py-8 lg:flex-row">
      <aside className="w-full shrink-0 lg:w-64">
        {/* 會員專屬主題樣式卡片 */}
        <div
          className={`rounded-3xl border-2 p-5 shadow-sm transition-all ${
            isUltimate
              ? "border-[#0F172A] bg-gradient-to-b from-[#0F172A] to-[#1E293B] text-white shadow-xl shadow-cyan-950/20"
              : isPro
              ? "border-purple-300 bg-gradient-to-b from-purple-50/70 via-white to-white shadow-md shadow-purple-500/10"
              : "border-[#E2E8F0] bg-white"
          }`}
        >
          {/* 會員身分徽章 */}
          <div className="mb-4 flex items-center gap-3 border-b border-slate-200/60 pb-4">
            <span
              className={`flex h-12 w-12 items-center justify-center rounded-2xl font-black text-white shadow-sm ${
                isUltimate
                  ? "bg-gradient-to-tr from-cyan-400 via-blue-500 to-indigo-600 text-black font-black"
                  : isPro
                  ? "badge-pro"
                  : "bg-[#0284C7]"
              }`}
            >
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className={`truncate font-black text-sm ${isUltimate ? "text-white" : "text-[#0F172A]"}`}>
                  {user.name}
                </p>
                {isUltimate ? (
                  <span className="rounded-full bg-cyan-400 text-black px-1.5 py-0.2 text-[9px] font-black uppercase">
                    ULTIMATE
                  </span>
                ) : isPro ? (
                  <span className="badge-pro rounded-full px-1.5 py-0.2 text-[9px] font-black uppercase">
                    PRO
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 text-slate-700 px-1.5 py-0.2 text-[9px] font-bold">
                    FREE
                  </span>
                )}
              </div>
              <p
                className={`text-xs font-bold mt-0.5 ${
                  isUltimate ? "text-cyan-300" : isPro ? "text-purple-700" : "text-[#0284C7]"
                }`}
              >
                餘額：{user.balance} 點
              </p>
            </div>
          </div>

          {/* 會員專屬方案尊榮標語 */}
          {isUltimate ? (
            <div className="mb-4 rounded-2xl bg-white/10 p-2.5 text-[11px] font-bold text-cyan-200 border border-cyan-400/30">
              <div className="flex items-center gap-1 text-xs font-black text-cyan-300">
                <Gem className="h-3.5 w-3.5" /> 旗艦尊榮會員
              </div>
              <p className="mt-0.5 text-slate-300">500MB 單檔 · 50檔批次 · 極限 4K</p>
            </div>
          ) : isPro ? (
            <div className="mb-4 rounded-2xl bg-purple-100/70 p-2.5 text-[11px] font-bold text-purple-950 border border-purple-200">
              <div className="flex items-center gap-1 text-xs font-black text-purple-900">
                <Crown className="h-3.5 w-3.5 text-purple-700" /> PRO 專業創作者
              </div>
              <p className="mt-0.5 text-purple-800">解鎖全部進階參數 · 享原價扣點</p>
            </div>
          ) : (
            <Link
              href="/pricing"
              className="mb-4 block rounded-2xl bg-sky-50 p-2.5 text-[11px] font-bold text-[#0284C7] border border-sky-200 hover:bg-sky-100 transition text-center"
            >
              升級 PRO 享受 1 倍優惠扣點 ➔
            </Link>
          )}

          {/* 手機版：側邊導覽改成橫向捲動的膠囊列（16 個連結直排會把內容
              擠到 600px 以下）；桌機維持直欄。捲動只在導覽列內部。 */}
          <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {NAV.map(([l, h, ic]) => (
              <Link
                key={h as string}
                href={h as string}
                className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-bold transition max-lg:min-h-11 ${
                  isUltimate
                    ? "text-slate-300 hover:bg-white/10 hover:text-cyan-300"
                    : "text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0284C7]"
                }`}
              >
                {ic}
                {l}
              </Link>
            ))}
            {user.role === "admin" && (
              <Link
                href="/admin"
                className={`mt-0 flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-black transition max-lg:min-h-11 lg:mt-2 ${
                  isUltimate
                    ? "bg-cyan-400 text-black hover:bg-cyan-300"
                    : "bg-[#E0F2FE] text-[#0284C7] hover:bg-[#BAE6FD]"
                }`}
              >
                <ArrowLeft className="h-4 w-4" />
                管理後台
              </Link>
            )}
          </nav>
        </div>
      </aside>
      <section className="min-w-0 flex-1">{children}</section>
    </div>
  );
}
