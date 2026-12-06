import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import {
  LayoutDashboard,
  Users,
  Crown,
  Sparkles,
  Coins,
  Briefcase,
  Wrench,
  HardDrive,
  MessageSquare,
  Megaphone,
  CalendarClock,
  BarChart3,
  ShieldCheck,
  ScrollText,
  Settings,
  BrainCircuit,
  Gift,
  SlidersHorizontal,
} from "lucide-react";

export const dynamic = "force-dynamic";

const NAV = [
  ["總覽", "/admin", <LayoutDashboard key="a" className="h-4 w-4 text-[#0284C7]" />],
  ["營運活動與送點", "/admin/campaigns", <Sparkles key="cp" className="h-4 w-4 text-[#7C3AED]" />],
  ["排程管理", "/admin/schedules", <CalendarClock key="sch" className="h-4 w-4 text-[#0284C7]" />],
  ["節慶禮物", "/admin/gift", <Gift key="gift" className="h-4 w-4 text-[#DC2626]" />],
  ["會員管理", "/admin/users", <Users key="b" className="h-4 w-4 text-[#0284C7]" />],
  ["方案管理", "/admin/plans", <Crown key="c" className="h-4 w-4 text-[#7C3AED]" />],
  ["點數管理", "/admin/credits", <Coins key="d" className="h-4 w-4 text-[#0284C7]" />],
  ["任務管理", "/admin/jobs", <Briefcase key="e" className="h-4 w-4 text-[#0284C7]" />],
  ["工具管理", "/admin/tools", <Wrench key="f" className="h-4 w-4 text-[#0284C7]" />],
  ["AI 使用情況", "/admin/ai-usage", <BrainCircuit key="ai" className="h-4 w-4 text-[#7C3AED]" />],
  ["儲存管理", "/admin/storage", <HardDrive key="g" className="h-4 w-4 text-[#0284C7]" />],
  ["回饋管理", "/admin/feedback", <MessageSquare key="h" className="h-4 w-4 text-[#0284C7]" />],
  ["公告管理", "/admin/announcements", <Megaphone key="i" className="h-4 w-4 text-[#0284C7]" />],
  ["數據分析", "/admin/analytics", <BarChart3 key="j" className="h-4 w-4 text-[#0284C7]" />],
  ["安全防護", "/admin/security", <ShieldCheck key="k" className="h-4 w-4 text-emerald-600" />],
  ["稽核日誌", "/admin/audit-logs", <ScrollText key="l" className="h-4 w-4 text-[#0284C7]" />],
  ["系統設定", "/admin/settings", <Settings key="m" className="h-4 w-4 text-[#0284C7]" />],
  ["功能設定", "/admin/features", <SlidersHorizontal key="feat" className="h-4 w-4 text-[#0284C7]" />],
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await ensureSeed();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:px-6 py-8 lg:flex-row">
      <aside className="w-full shrink-0 lg:w-64">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="mb-4 border-b border-[#F1F5F9] pb-4">
            <span className="inline-block rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-[10px] font-black text-[#0284C7]">
              OPERATIONS PANEL
            </span>
            <p className="mt-1 font-black text-sm text-[#0F172A]">{user.name}</p>
            <p className="text-xs text-[#64748B] font-medium">{user.email}</p>
          </div>
          {/* 手機版：側邊導覽改成橫向捲動的膠囊列（18 個連結直排會把內容
              擠到 600px 以下）；桌機維持直欄。捲動只在導覽列內部。 */}
          <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {NAV.map(([l, h, ic]) => (
              <Link
                key={h as string}
                href={h as string}
                className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-bold text-[#334155] transition hover:bg-[#F8FAFC] hover:text-[#0284C7] max-lg:min-h-11"
              >
                {ic}
                {l}
              </Link>
            ))}
          </nav>
        </div>
      </aside>
      <section className="min-w-0 flex-1">{children}</section>
    </div>
  );
}
