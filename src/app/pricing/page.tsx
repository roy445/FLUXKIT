"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { CheckCircle2, Crown, Gem, Sparkles, ShieldCheck, Zap, Infinity as InfinityIcon, Coins } from "lucide-react";
import { annualPrice, freeMonths } from "@/lib/billing";

interface PublicFeatures {
  annualBilling: { enabled: boolean; monthsCharged: number };
  creditPacks: { enabled: boolean; packs: { id: string; points: number; priceTwd: number }[] };
}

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

const PLAN_ICON: Record<string, React.ReactNode> = {
  free: <Sparkles className="h-6 w-6 text-[#0284C7]" />,
  professional: <Crown className="h-6 w-6 text-[#7C3AED]" />,
  ultimate: <Gem className="h-6 w-6 text-[#00D2FF]" />,
};

export default function PricingPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [paying, setPaying] = useState<string | null>(null);
  const [payMsg, setPayMsg] = useState("");
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "annual">("monthly");
  const [features, setFeatures] = useState<PublicFeatures | null>(null);

  useEffect(() => {
    fetch("/api/plans")
      .then((r) => r.json())
      .then((d) => setPlans(d.plans))
      .catch(() => {});
    fetch("/api/features/public")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setFeatures(d))
      .catch(() => {});
  }, []);

  const annualEnabled = features?.annualBilling.enabled ?? false;
  const monthsCharged = features?.annualBilling.monthsCharged ?? 10;
  const packs = features?.creditPacks.enabled ? features.creditPacks.packs : [];

  async function purchase(planSlug: string, period: "monthly" | "annual" = billingPeriod) {
    setPaying(`${period}:${planSlug}`);
    setPayMsg("");
    try {
      const response = await fetch("/api/payments/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planSlug, billingPeriod: period }) });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) { window.location.href = `/login?next=${encodeURIComponent("/pricing")}`; return; }
      if (response.ok && data.url) { window.location.href = data.url; return; }
      setPayMsg(data.error ?? "目前無法建立付款，請稍後再試。");
    } catch { setPayMsg("網路連線失敗，請稍後再試。"); }
    finally { setPaying(null); }
  }

  async function purchasePack(packId: string) {
    setPaying(`pack:${packId}`);
    setPayMsg("");
    try {
      const response = await fetch("/api/payments/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packId }) });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) { window.location.href = `/login?next=${encodeURIComponent("/pricing")}`; return; }
      if (response.ok && data.url) { window.location.href = data.url; return; }
      setPayMsg(data.error ?? "目前無法建立付款，請稍後再試。");
    } catch { setPayMsg("網路連線失敗，請稍後再試。"); }
    finally { setPaying(null); }
  }

  return (
    <div className="relative overflow-hidden bg-[#F8FAFC]">
      <div className="bg-grid absolute inset-0 opacity-40" />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 py-16 sm:py-24">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-center"
        >
          <span className="inline-flex items-center gap-2 rounded-full border-2 border-[#BAE6FD] bg-[#F0F9FF] px-4 py-1.5 text-xs font-black text-[#0284C7]">
            <Crown className="h-4 w-4" /> FLEXIBLE MEMBERSHIP
          </span>
          <h1 className="mt-4 text-3xl font-black text-[#0F172A] sm:text-4xl">
            選擇最適合您的創作方案
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-base text-[#475569] font-medium">
            點數透明扣除，成功才結算。註冊即贈 50 點，每日簽到持續累積。
          </p>

          {annualEnabled && (
            <div className="mt-6 inline-flex rounded-full border-2 border-[#E2E8F0] bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => setBillingPeriod("monthly")}
                className={`min-h-11 rounded-full px-5 py-2 text-sm font-black transition ${billingPeriod === "monthly" ? "bg-[#0F172A] text-white shadow" : "text-[#475569] hover:text-[#0F172A]"}`}
              >
                每月付款
              </button>
              <button
                type="button"
                onClick={() => setBillingPeriod("annual")}
                className={`min-h-11 rounded-full px-5 py-2 text-sm font-black transition ${billingPeriod === "annual" ? "bg-[#0F172A] text-white shadow" : "text-[#475569] hover:text-[#0F172A]"}`}
              >
                年繳（送 {freeMonths(monthsCharged)} 個月）
              </button>
            </div>
          )}

          {payMsg && (
            <div className="mx-auto mt-6 max-w-xl rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-900">
              {payMsg}
            </div>
          )}
        </motion.div>

        {/* 點數永久累積無期限重要承諾 */}
        <div className="mt-10 rounded-2xl border-2 border-emerald-300 bg-emerald-50/80 p-4 text-center text-xs font-black text-emerald-900 shadow-xs flex items-center justify-center gap-2">
          <InfinityIcon className="h-5 w-5 text-emerald-600 shrink-0" />
          <span>
            <b>官方終生承諾：</b>在 FLUXKIT 獲得之所有點數<b>永久累積無期限</b>，永不歸零、隨時隨地自由使用！
          </span>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {plans.map((p, i) => {
            const isPro = p.slug === "professional";
            const isUltimate = p.slug === "ultimate";

            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.12, duration: 0.6 }}
                whileHover={{ y: -8 }}
                className={`relative flex flex-col justify-between rounded-3xl p-8 transition-all ${
                  isPro
                    ? "border-2 border-[#7C3AED] bg-white shadow-2xl shadow-purple-500/15 md:-translate-y-3"
                    : isUltimate
                    ? "border-2 border-[#0F172A] bg-gradient-to-b from-[#0F172A] to-[#1E293B] text-white shadow-2xl"
                    : "border-2 border-[#E2E8F0] bg-white shadow-sm"
                }`}
              >
                {isPro && (
                  <span className="absolute -top-4 left-1/2 -translate-x-1/2 rounded-full badge-pro px-4 py-1 text-xs font-black tracking-wider uppercase shadow-md">
                    ★ 最受創作者歡迎
                  </span>
                )}
                {isUltimate && (
                  <span className="absolute -top-4 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-1 text-xs font-black tracking-wider text-black uppercase shadow-md">
                    旗艦尊榮首選
                  </span>
                )}

                <div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                        isUltimate ? "bg-white/10" : isPro ? "bg-purple-100" : "bg-[#E0F2FE]"
                      }`}
                    >
                      {PLAN_ICON[p.slug] ?? <Sparkles className="h-6 w-6 text-[#0284C7]" />}
                    </span>
                    <div>
                      <h2
                        className={`text-2xl font-black ${
                          isUltimate ? "text-white" : "text-[#0F172A]"
                        }`}
                      >
                        {p.name}
                      </h2>
                      <p
                        className={`text-xs font-bold ${
                          isUltimate ? "text-slate-400" : "text-[#64748B]"
                        }`}
                      >
                        {p.slug === "free" ? "基礎體驗" : p.slug === "professional" ? "專業高頻" : "無限旗艦"}
                      </p>
                    </div>
                  </div>

                  <p className="mt-6 text-4xl font-black">
                    NT$ {billingPeriod === "annual" && p.slug !== "free" ? annualPrice(p.price, monthsCharged) : p.price}
                    <span
                      className={`text-sm font-normal ${
                        isUltimate ? "text-slate-400" : "text-[#64748B]"
                      }`}
                    >
                      {" "}
                      {p.slug === "free" ? "/ 月" : billingPeriod === "annual" ? "/ 年" : "/ 月"}
                    </span>
                  </p>
                  {billingPeriod === "annual" && p.slug !== "free" && (
                    <p className={`mt-1.5 text-xs font-bold ${isUltimate ? "text-cyan-300" : "text-emerald-600"}`}>
                      年繳 NT$ {annualPrice(p.price, monthsCharged)}，等於每月 NT$ {p.price}，送 {freeMonths(monthsCharged)} 個月
                    </p>
                  )}

                  <ul className="mt-7 space-y-3.5 text-sm font-bold">
                    {[
                      `每月 ${p.monthlyCredits} 點自動發放`,
                      `單檔上限 ${p.maxFileSizeMb}MB`,
                      `批次處理最多 ${p.maxBatch} 個檔案`,
                      p.canProMode ? "享用 PRO 旗艦原始優惠扣點" : "PRO 旗艦功能扣除 10 倍點數",
                      p.canAdvanced ? "解鎖專業編碼控制面板" : "基礎預設微調",
                      `任務歷史保留 ${p.historyDays} 天`,
                    ].map((f) => (
                      <li key={f} className="flex items-center gap-2.5">
                        <CheckCircle2
                          className={`h-5 w-5 shrink-0 ${
                            isUltimate
                              ? "text-cyan-400"
                              : isPro
                              ? "text-[#7C3AED]"
                              : "text-[#0284C7]"
                          }`}
                        />
                        <span className={isUltimate ? "text-slate-200" : "text-[#334155]"}>
                          {f}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {p.slug === "free" ? <Link
                  href="/register"
                  className="btn-shine mt-8 block rounded-2xl border-2 border-[#E2E8F0] bg-white py-3.5 text-center text-sm font-black text-[#0F172A] transition hover:border-[#0284C7] hover:bg-[#F8FAFC]"
                >免費開始體驗</Link> : <button
                  type="button"
                  onClick={() => purchase(p.slug)}
                  disabled={paying !== null}
                  className={`btn-shine mt-8 block w-full rounded-2xl py-3.5 text-center text-sm font-black transition disabled:cursor-wait disabled:opacity-60 ${isPro ? "badge-pro shadow-lg hover:opacity-95" : "bg-white text-[#0F172A] hover:bg-slate-100 shadow-md"}`}
                >{paying === `${billingPeriod}:${p.slug}` ? "建立付款中…" : billingPeriod === "annual" ? `年繳 NT$ ${annualPrice(p.price, monthsCharged)} 立即購買` : p.slug === "professional" ? "立即購買 Professional" : "立即購買 Ultimate"}</button>}
              </motion.div>
            );
          })}
        </div>

        {packs.length > 0 && (
          <div className="mt-16">
            <div className="text-center">
              <h2 className="flex items-center justify-center gap-2 text-2xl font-black text-[#0F172A]">
                <Coins className="h-6 w-6 text-[#0284C7]" /> 單次點數包
              </h2>
              <p className="mx-auto mt-2 max-w-xl text-sm font-medium text-[#475569]">
                不想訂閱？一次買斷需要的點數，用多少買多少。點數永久有效，永不歸零。
              </p>
            </div>
            <div className="mx-auto mt-8 grid max-w-3xl gap-4 sm:grid-cols-3">
              {packs.map((pack) => (
                <div key={pack.id} className="flex flex-col items-center rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 text-center shadow-sm">
                  <p className="text-3xl font-black text-[#0F172A]">{pack.points} 點</p>
                  <p className="mt-1 text-lg font-black text-[#0284C7]">NT$ {pack.priceTwd}</p>
                  <p className="mt-1 text-xs font-bold text-[#64748B]">一次付款，立即儲值</p>
                  <button
                    type="button"
                    onClick={() => purchasePack(pack.id)}
                    disabled={paying !== null}
                    className="btn-shine mt-5 w-full rounded-2xl bg-[#0284C7] py-3 text-sm font-black text-white transition hover:bg-[#0369A1] disabled:cursor-wait disabled:opacity-60"
                  >
                    {paying === `pack:${pack.id}` ? "建立付款中…" : `購買 ${pack.points} 點`}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-14 flex flex-wrap items-center justify-center gap-8 text-sm font-bold text-[#475569]">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#0284C7]" />
            任務成功才扣點，失敗即刻自動退還
          </span>
          <span className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-[#0284C7]" />
            每日簽到打卡贈 10 點
          </span>
          <span className="flex items-center gap-2">
            <InfinityIcon className="h-5 w-5 text-[#0284C7]" />
            無綁約隨時可更換方案
          </span>
        </div>
      </div>
    </div>
  );
}
