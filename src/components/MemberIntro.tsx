"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Crown, Gem, Sparkles, X } from "lucide-react";
import {
  BIRTHDAY_DAY_CAP,
  BIRTHDAY_DAY_MAX_USES,
  BIRTHDAY_MONTH_POINTS,
  MEMBER_DAY_DISCOUNT_PERCENT,
  MEMBER_DAY_OF_MONTH,
} from "@/lib/membership";

interface Plan {
  id: string;
  slug: string;
  name: string;
  price: number;
  monthlyCredits: number;
  dailyLimit: number;
  maxFileSizeMb: number;
  maxBatch: number;
  canProMode: boolean;
  canAdvanced: boolean;
  historyDays: number;
}

// 方案順序固定：免費 → PRO → ULTIMATE（/api/plans 已按 sortOrder 排好，
// 這裡再按 slug 保底排一次，免得種子順序變動時卡片錯位）。
const PLAN_ORDER = ["free", "professional", "ultimate"];
function sortPlans(plans: Plan[]): Plan[] {
  return [...plans].sort(
    (a, b) => PLAN_ORDER.indexOf(a.slug) - PLAN_ORDER.indexOf(b.slug),
  );
}

const PLAN_STYLE: Record<
  string,
  { accent: string; icon: React.ReactNode; tag?: string; card: string; name: string; sub: string; price: string }
> = {
  free: {
    accent: "text-[#0284C7]",
    icon: <Sparkles className="h-6 w-6 text-[#0284C7]" />,
    card: "border-2 border-[#E2E8F0] bg-white",
    name: "text-[#0F172A]",
    sub: "text-[#64748B]",
    price: "text-[#0F172A]",
  },
  professional: {
    accent: "text-[#7C3AED]",
    icon: <Crown className="h-6 w-6 text-[#7C3AED]" />,
    tag: "★ 最受創作者歡迎",
    card: "border-2 border-[#7C3AED] bg-white shadow-xl shadow-purple-500/10",
    name: "text-[#0F172A]",
    sub: "text-[#64748B]",
    price: "text-[#0F172A]",
  },
  ultimate: {
    accent: "text-cyan-400",
    icon: <Gem className="h-6 w-6 text-[#00D2FF]" />,
    tag: "旗艦尊榮首選",
    card: "border-2 border-[#0F172A] bg-gradient-to-b from-[#0F172A] to-[#1E293B] text-white shadow-xl",
    name: "text-white",
    sub: "text-slate-400",
    price: "text-white",
  },
};

const PLAN_SUB: Record<string, string> = {
  free: "基礎體驗",
  professional: "專業高頻",
  ultimate: "無限旗艦",
};

function memberDayText(slug: string): string {
  const off = MEMBER_DAY_DISCOUNT_PERCENT[slug] ?? 0;
  return `每月 ${MEMBER_DAY_OF_MONTH} 號：簽到雙倍＋工具 ${100 - off} 折`;
}

function tick(ok: boolean) {
  return ok ? (
    <span className="inline-flex items-center gap-1 font-black text-emerald-600">
      <Check className="h-4 w-4" /> 有
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 font-bold text-[#94A3B8]">
      <X className="h-4 w-4" /> 無
    </span>
  );
}

// 比較表每一列：label + 每個方案的顯示值（✓/✕ 用 tick() 畫）。
// 方案數字全部來自 /api/plans；固定設計值來自 membership.ts 常數。
function buildRows(plans: Plan[]): { label: string; values: Record<string, React.ReactNode> }[] {
  const bySlug: Record<string, Plan> = {};
  for (const p of plans) bySlug[p.slug] = p;
  const val = (slug: string, fn: (p: Plan) => React.ReactNode): React.ReactNode =>
    bySlug[slug] ? fn(bySlug[slug]) : "—";
  return [
    {
      label: "入會資格",
      values: {
        free: "註冊即加入",
        professional: val("professional", (p) => `NT$${p.price}/月`),
        ultimate: val("ultimate", (p) => `NT$${p.price}/月`),
      },
    },
    {
      label: "會籍效期",
      values: { free: "永久", professional: "按月續訂", ultimate: "按月續訂" },
    },
    {
      label: "每月點數",
      values: {
        free: val("free", (p) => `${p.monthlyCredits} 點`),
        professional: val("professional", (p) => `${p.monthlyCredits} 點`),
        ultimate: val("ultimate", (p) => `${p.monthlyCredits} 點`),
      },
    },
    {
      label: "單檔上限",
      values: {
        free: val("free", (p) => `${p.maxFileSizeMb}MB`),
        professional: val("professional", (p) => `${p.maxFileSizeMb}MB`),
        ultimate: val("ultimate", (p) => `${p.maxFileSizeMb}MB`),
      },
    },
    {
      label: "批次處理",
      values: {
        free: val("free", (p) => `${p.maxBatch} 檔`),
        professional: val("professional", (p) => `${p.maxBatch} 檔`),
        ultimate: val("ultimate", (p) => `${p.maxBatch} 檔`),
      },
    },
    {
      label: "每日任務",
      values: {
        free: val("free", (p) => `${p.dailyLimit} 次`),
        professional: val("professional", (p) => `${p.dailyLimit} 次`),
        ultimate: val("ultimate", (p) => `${p.dailyLimit} 次`),
      },
    },
    {
      label: "PRO 功能扣點",
      values: {
        free: val("free", (p) => (p.canProMode ? "原價" : "10 倍")),
        professional: val("professional", (p) => (p.canProMode ? "原價" : "10 倍")),
        ultimate: val("ultimate", (p) => (p.canProMode ? "原價" : "10 倍")),
      },
    },
    {
      label: "專業編碼面板",
      values: {
        free: val("free", (p) => tick(p.canAdvanced)),
        professional: val("professional", (p) => tick(p.canAdvanced)),
        ultimate: val("ultimate", (p) => tick(p.canAdvanced)),
      },
    },
    {
      label: "歷史保留",
      values: {
        free: val("free", (p) => `${p.historyDays} 天`),
        professional: val("professional", (p) => `${p.historyDays} 天`),
        ultimate: val("ultimate", (p) => `${p.historyDays} 天`),
      },
    },
    {
      label: "搶先體驗新工具",
      values: { free: tick(false), professional: tick(false), ultimate: tick(true) },
    },
    {
      label: "AI 工具優先處理",
      values: { free: tick(false), professional: tick(false), ultimate: tick(true) },
    },
    {
      label: "生日月禮物",
      values: {
        free: `${BIRTHDAY_MONTH_POINTS.free ?? 50} 點`,
        professional: `${BIRTHDAY_MONTH_POINTS.professional ?? 100} 點`,
        ultimate: `${BIRTHDAY_MONTH_POINTS.ultimate ?? 200} 點`,
      },
    },
    {
      label: "生日當天優惠",
      values: {
        free: `全站工具 ${BIRTHDAY_DAY_CAP} 點特惠，最多 ${BIRTHDAY_DAY_MAX_USES} 次`,
        professional: `全站工具 ${BIRTHDAY_DAY_CAP} 點特惠，最多 ${BIRTHDAY_DAY_MAX_USES} 次`,
        ultimate: `全站工具 ${BIRTHDAY_DAY_CAP} 點特惠，最多 ${BIRTHDAY_DAY_MAX_USES} 次`,
      },
    },
    {
      label: "會員日",
      values: {
        free: memberDayText("free"),
        professional: memberDayText("professional"),
        ultimate: memberDayText("ultimate"),
      },
    },
  ];
}

// 三個方案共有的好處：合併成一格跨欄顯示，不逐格重複。
const SHARED_BENEFITS = "點數永久不過期、失敗不扣點、每日簽到領點數";

export function MemberIntro() {
  const [plans, setPlans] = useState<Plan[] | null | undefined>(undefined);

  useEffect(() => {
    fetch("/api/plans")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPlans(Array.isArray(d?.plans) && d.plans.length > 0 ? sortPlans(d.plans) : null))
      .catch(() => setPlans(null));
  }, []);

  // 載入中：骨架；取不到：整段安靜隱藏，絕不顯示壞掉的表格。
  if (plans === undefined) {
    return (
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-20" aria-busy="true">
        <div className="text-center">
          <div className="mx-auto h-8 w-72 max-w-full animate-pulse rounded-xl bg-[#E2E8F0]" />
          <div className="mx-auto mt-3 h-4 w-64 max-w-full animate-pulse rounded-lg bg-[#E2E8F0]" />
        </div>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-3xl bg-white shadow-sm" />
          ))}
        </div>
      </section>
    );
  }
  if (plans === null) return null;

  const rows = buildRows(plans);

  return (
    <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-20">
      <div className="text-center">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-[#E0F2FE] px-3.5 py-1 text-xs font-black tracking-widest text-[#0284C7]">
          <Crown className="h-4 w-4" /> MEMBERSHIP
        </p>
        <h2 className="mt-3 text-3xl font-black text-[#0F172A] sm:text-4xl">選擇適合你的方案</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm font-medium text-[#475569]">
          三種會員，一眼看懂差別
        </p>
      </div>

      {/* ===== 三張方案卡（配色與 /pricing 一致） ===== */}
      <div className="mt-10 grid gap-6 md:grid-cols-3">
        {plans.map((p) => {
          const style = PLAN_STYLE[p.slug] ?? PLAN_STYLE.free;
          const isUltimate = p.slug === "ultimate";
          const isPro = p.slug === "professional";
          return (
            <div key={p.id} className={`relative flex flex-col justify-between rounded-3xl p-8 ${style.card}`}>
              {style.tag && (
                <span
                  className={`absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-1 text-xs font-black tracking-wider shadow-md ${
                    isPro ? "badge-pro" : "bg-gradient-to-r from-cyan-400 to-blue-500 text-black"
                  }`}
                >
                  {style.tag}
                </span>
              )}
              <div>
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                      isUltimate ? "bg-white/10" : isPro ? "bg-purple-100" : "bg-[#E0F2FE]"
                    }`}
                  >
                    {style.icon}
                  </span>
                  <div>
                    <h3 className={`text-2xl font-black ${style.name}`}>{p.name}</h3>
                    <p className={`text-xs font-bold ${style.sub}`}>{PLAN_SUB[p.slug] ?? ""}</p>
                  </div>
                </div>
                <p className={`mt-6 text-4xl font-black ${style.price}`}>
                  NT$ {p.price}
                  <span className={`text-sm font-normal ${style.sub}`}> / 月</span>
                </p>
                <p className={`mt-3 text-sm font-bold ${isUltimate ? "text-slate-200" : "text-[#334155]"}`}>
                  每月 {p.monthlyCredits} 點・單檔上限 {p.maxFileSizeMb}MB
                </p>
              </div>
              {p.slug === "free" ? (
                <Link
                  href="/register"
                  className="mt-8 block rounded-2xl border-2 border-[#E2E8F0] bg-white py-3.5 text-center text-sm font-black text-[#0F172A] transition hover:border-[#0284C7] hover:bg-[#F8FAFC]"
                >
                  免費開始
                </Link>
              ) : (
                <Link
                  href="/pricing"
                  className={`mt-8 block rounded-2xl py-3.5 text-center text-sm font-black transition ${
                    isPro
                      ? "badge-pro shadow-lg hover:opacity-95"
                      : "bg-white text-[#0F172A] shadow-md hover:bg-slate-100"
                  }`}
                >
                  立即升級
                </Link>
              )}
            </div>
          );
        })}
      </div>

      {/* ===== 比較表（桌機）：真正的 table ===== */}
      <div className="mt-10 hidden overflow-hidden rounded-3xl border-2 border-[#E2E8F0] bg-white shadow-sm md:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-[#F8FAFC]">
              <th className="w-40 px-5 py-4 text-left text-sm font-black text-[#0F172A]">方案比較</th>
              {plans.map((p) => (
                <th key={p.id} className={`px-5 py-4 text-center text-base font-black ${PLAN_STYLE[p.slug]?.accent ?? "text-[#0F172A]"}`}>
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-[#F1F5F9]">
                <th className="px-5 py-3.5 text-left text-sm font-black text-[#0F172A]">{row.label}</th>
                {plans.map((p) => (
                  <td key={p.id} className="px-5 py-3.5 text-center text-sm font-bold text-[#334155]">
                    {row.values[p.slug] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
            {/* 所有方案共有的好處：合併一格跨欄 */}
            <tr className="border-t border-[#F1F5F9] bg-emerald-50/60">
              <th className="px-5 py-3.5 text-left text-sm font-black text-emerald-800">所有方案皆享有</th>
              <td colSpan={plans.length} className="px-5 py-3.5 text-center text-sm font-black text-emerald-800">
                {SHARED_BENEFITS}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* ===== 比較表（手機）：可左右滑的方案卡，一卡一方案 ===== */}
      <div className="mt-8 md:hidden">
        <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2">
          {plans.map((p) => (
            <div
              key={p.id}
              className="w-[280px] shrink-0 snap-center rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm"
            >
              <p className={`text-lg font-black ${PLAN_STYLE[p.slug]?.accent ?? "text-[#0F172A]"}`}>{p.name}</p>
              <p className="mt-0.5 text-sm font-black text-[#0F172A]">
                NT$ {p.price}
                <span className="text-xs font-bold text-[#64748B]"> / 月</span>
              </p>
              <dl className="mt-4 space-y-3">
                {rows.map((row) => (
                  <div key={row.label} className="flex items-start justify-between gap-3 border-t border-[#F1F5F9] pt-3 first:border-t-0 first:pt-0">
                    <dt className="shrink-0 text-xs font-black text-[#64748B]">{row.label}</dt>
                    <dd className="text-right text-xs font-bold text-[#334155]">{row.values[p.slug] ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-xs font-black text-emerald-800">
          所有方案皆享有：{SHARED_BENEFITS}
        </div>
        <p className="mt-3 text-center text-xs font-bold text-[#94A3B8]">左右滑動查看三種方案</p>
      </div>
    </section>
  );
}
