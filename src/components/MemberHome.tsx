"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Coins,
  Crown,
  Flame,
  History,
  Sparkles,
  Star,
  Ticket,
  Wand2,
  LayoutGrid,
} from "lucide-react";
import { TOOLS, CATEGORY_LABEL, getTool, type ToolDef } from "@/lib/tools";
import { isNewTool } from "@/lib/new-tool";
import { DEFAULT_NEW_TOOL_LABEL } from "@/lib/feature-settings";
import { isEarlyAccessActive } from "@/lib/membership";
import { ToolTabs } from "@/components/ToolTabs";
import { PinButton } from "@/components/PinButton";
import { usePins } from "@/components/usePins";
import GiftHomeBanner from "@/components/GiftHomeBanner";

export type MemberMe = { name: string; balance: number; planName: string; planSlug: string };

type PopularTool = {
  id: string;
  name: string;
  category: string;
  creditCost: number;
  count: number;
};

type JobRow = { toolId: string; createdAt: string };

const cardCls =
  "card-hover group relative flex h-full flex-col justify-between rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm transition active:scale-[0.98]";

function ToolCard({ tool, note, showNewBadge }: { tool: ToolDef; note?: string; showNewBadge?: boolean }) {
  return (
    <Link href={`/tools/${tool.category}/${tool.id}`} className={cardCls}>
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-black text-[#0284C7]">
            <Sparkles className="h-3 w-3" />
            {CATEGORY_LABEL[tool.category]}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {showNewBadge && (
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-emerald-700">
                新功能
              </span>
            )}
            {tool.isAi && (
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-violet-700">
                AI
              </span>
            )}
            {isEarlyAccessActive(tool.earlyAccessUntil) && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-amber-800">
                ULTIMATE 搶先體驗
              </span>
            )}
            {tool.requiresPro && (
              <span className="badge-pro rounded-full px-2.5 py-0.5 text-[10px] font-black tracking-wider">
                PRO 旗艦
              </span>
            )}
          </span>
        </div>
        <h3 className="mt-2.5 text-base font-black text-[#0F172A] transition-colors group-hover:text-[#0284C7]">
          {tool.name}
        </h3>
        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#334155]">
          {tool.description}
        </p>
        {note && (
          <p className="mt-2 text-xs font-bold text-[#64748B]">{note}</p>
        )}
      </div>
      <div className="mt-5 flex items-center justify-between border-t border-[#F1F5F9] pt-3">
        <span className="inline-flex items-center gap-1.5 text-sm font-black text-[#0284C7] transition-transform group-hover:translate-x-1">
          開始使用 <ArrowRight className="h-4 w-4" />
        </span>
        <PinButton toolId={tool.id} />
      </div>
    </Link>
  );
}

function SectionHead({
  icon,
  title,
  sub,
}: {
  icon: React.ReactNode;
  title: string;
  sub: string;
}) {
  return (
    <div>
      <h2 className="flex items-center gap-2 text-xl font-black text-[#0F172A] sm:text-2xl">
        {icon}
        {title}
      </h2>
      <p className="mt-1 text-sm font-medium text-[#475569]">{sub}</p>
    </div>
  );
}

export function MemberHome({ me }: { me: MemberMe }) {
  const [popular, setPopular] = useState<PopularTool[] | null>(null);
  const [recent, setRecent] = useState<ToolDef[]>([]);
  // 新功能標籤天數（管理員可調，預設上線後 14 天）；讀不到設定時用預設值，
  // 標籤仍照 2 週規則顯示，不會因為 API 失敗就全部消失或全部出現。
  const [newLabel, setNewLabel] = useState(DEFAULT_NEW_TOOL_LABEL);
  const { enabled: pinsEnabled, pins } = usePins();

  useEffect(() => {
    fetch("/api/features/public")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const s = d?.newToolLabel;
        if (s && typeof s.enabled === "boolean" && typeof s.windowDays === "number") {
          setNewLabel({ enabled: s.enabled, windowDays: s.windowDays });
        }
      })
      .catch(() => {});
    fetch("/api/tools/popular")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPopular(d?.tools ?? []))
      .catch(() => setPopular([]));
    fetch("/api/jobs")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const seen = new Set<string>();
        const list: ToolDef[] = [];
        for (const j of (d?.jobs ?? []) as JobRow[]) {
          if (seen.has(j.toolId)) continue;
          seen.add(j.toolId);
          const t = getTool(j.toolId);
          if (t && !t.comingSoon) list.push(t);
          if (list.length >= 6) break;
        }
        setRecent(list);
      })
      .catch(() => {});
  }, []);

  const popularTools = (popular ?? [])
    .map((p) => ({ tool: getTool(p.id), count: p.count }))
    .filter(
      (x): x is { tool: ToolDef; count: number } =>
        !!x.tool && !x.tool.comingSoon,
    );
  // 新功能：上線後 windowDays 天（含）內的工具，過期自動消失（isNewTool 計算）；
  // 管理員關閉標籤時整區不顯示。最新上線的排前面。
  const newTools = newLabel.enabled
    ? TOOLS.filter((t) => isNewTool(t, newLabel.windowDays) && !t.comingSoon).sort((a, b) =>
        (b.addedAt ?? "").localeCompare(a.addedAt ?? ""),
      )
    : [];
  const newIds = new Set(newTools.map((t) => t.id));
  const aiTools = TOOLS.filter((t) => t.isAi && !t.comingSoon).slice(0, 6);
  // 我的收藏：只有開啟收藏功能、且使用者真的有收藏時才顯示。
  const pinnedList = pinsEnabled
    ? [...pins]
        .map((id) => getTool(id))
        .filter((t): t is ToolDef => !!t && !t.comingSoon)
    : [];

  return (
    <div className="bg-[#F8FAFC]">
      <GiftHomeBanner />

      {/* ===== 歡迎列 ===== */}
      <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-[#0F172A] sm:text-3xl">
              歡迎回來，{me.name}
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-bold text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <Crown className="h-4 w-4 text-[#F59E0B]" />
                {me.planName}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Coins className="h-4 w-4 text-[#F59E0B]" />
                剩餘 {me.balance} 點
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/dashboard"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2.5 text-sm font-black text-white shadow-sm transition hover:bg-[#0369A1]"
            >
              <CalendarCheck className="h-4 w-4" /> 每日簽到
            </Link>
            <Link
              href="/dashboard/credits"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-black text-[#0F172A] transition hover:border-[#0284C7]"
            >
              <Ticket className="h-4 w-4 text-[#0284C7]" /> 輸入兌換代碼
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-black text-[#0F172A] transition hover:border-[#0284C7]"
            >
              會員總覽 <ArrowRight className="h-4 w-4 text-[#0284C7]" />
            </Link>
          </div>
        </div>
      </section>

      {/* ===== 升級提示：只有免費 / PRO 會員看到，ULTIMATE 不顯示 ===== */}
      {me.planSlug !== "ultimate" && (
        <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 border-[#7C3AED]/30 bg-gradient-to-r from-violet-50 to-sky-50 px-5 py-4 shadow-sm sm:px-6">
            <p className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
              <Crown className="h-5 w-5 shrink-0 text-[#7C3AED]" />
              {me.planSlug === "professional"
                ? "升級 ULTIMATE：每月 2000 點、單檔 1GB、搶先體驗新工具＋AI 優先處理"
                : "升級 PRO：每月 600 點、單檔 500MB、PRO 功能原價扣點"}
            </p>
            <Link
              href="/pricing"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 py-2.5 text-sm font-black text-white shadow-sm transition hover:bg-[#6D28D9]"
            >
              查看升級方案 <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      )}

      {/* ===== 我的收藏（置頂，只有真的有收藏時才顯示） ===== */}
      {pinnedList.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
          <SectionHead
            icon={<Star className="h-6 w-6 text-[#0284C7]" />}
            title="我的收藏"
            sub="你收藏的常用工具，點星星可以取消收藏"
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pinnedList.map((t) => (
              <ToolCard key={t.id} tool={t} showNewBadge={newIds.has(t.id)} />
            ))}
          </div>
        </section>
      )}

      {/* ===== 大家都在用（真實全站已完成任務數） ===== */}
      {popularTools.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
          <SectionHead
            icon={<Flame className="h-6 w-6 text-[#0284C7]" />}
            title="大家都在用"
            sub="全站已完成任務數最多的工具"
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {popularTools.map(({ tool, count }) => (
              <ToolCard
                key={tool.id}
                tool={tool}
                note={`全站已完成 ${count} 次`}
                showNewBadge={newIds.has(tool.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ===== 你最近用過（自己的工作紀錄） ===== */}
      {recent.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
          <SectionHead
            icon={<History className="h-6 w-6 text-[#0284C7]" />}
            title="你最近用過"
            sub="繼續上次的工作，點一下就能再用"
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((t) => (
              <ToolCard key={t.id} tool={t} showNewBadge={newIds.has(t.id)} />
            ))}
          </div>
        </section>
      )}

      {/* ===== 新功能（最近批次新上線） ===== */}
      {newTools.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
          <SectionHead
            icon={<Sparkles className="h-6 w-6 text-[#0284C7]" />}
            title="新功能"
            sub="最近新上線的工具"
          />
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {newTools.map((t) => (
              <ToolCard key={t.id} tool={t} showNewBadge={newIds.has(t.id)} />
            ))}
          </div>
        </section>
      )}

      {/* ===== AI 精選 ===== */}
      <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
        <SectionHead
          icon={<Wand2 className="h-6 w-6 text-[#0284C7]" />}
          title="AI 精選"
          sub="由 AI 協助處理的工具"
        />
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {aiTools.map((t) => (
            <ToolCard key={t.id} tool={t} showNewBadge={newIds.has(t.id)} />
          ))}
        </div>
      </section>

      {/* ===== 全部工具 ===== */}
      <section className="border-t-2 border-[#E2E8F0] bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="text-center">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-[#E0F2FE] px-3.5 py-1 text-xs font-black tracking-widest text-[#0284C7]">
              <LayoutGrid className="h-4 w-4" /> TOOL STUDIO
            </p>
            <h2 className="mt-3 text-3xl font-black text-[#0F172A] sm:text-4xl">
              探索工具中心
            </h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm font-medium text-[#475569]">
              切換分類快速瀏覽，點擊任一卡片即可進入專屬獨立工作頁面
            </p>
          </div>
          <div className="mt-10">
            <ToolTabs />
          </div>
          <div className="mt-10 text-center">
            <Link
              href="/tools"
              className="group inline-flex items-center gap-2 rounded-2xl border-2 border-[#E2E8F0] bg-white px-7 py-3.5 text-sm font-black text-[#0F172A] transition hover:border-[#0284C7] hover:bg-[#F8FAFC]"
            >
              檢視全部 {TOOLS.length} 個工具{" "}
              <ArrowRight className="h-4 w-4 text-[#0284C7] transition group-hover:translate-x-1" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
