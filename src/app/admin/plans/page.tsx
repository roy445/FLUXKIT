"use client";
import { useEffect, useState } from "react";
interface Plan { id: string; slug: string; name: string; price: number; monthlyCredits: number; dailyLimit: number; maxFileSizeMb: number; maxBatch: number; canProMode: boolean; canAdvanced: boolean; priority: number; historyDays: number; isActive: boolean; }
export default function AdminPlans() {
  const [plans, setPlans] = useState<Plan[]>([]);
  async function load() { const d = await fetch("/api/admin/plans").then((r) => r.json()).catch(() => ({})); setPlans(d.plans ?? []); }
  useEffect(() => { load(); }, []);
  async function save(p: Plan) { await fetch("/api/admin/plans", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) }); load(); }
  return (
    <div>
      <h1 className="text-2xl font-black">方案管理</h1>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {plans.map((p) => (
          <div key={p.id} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5 space-y-3 text-sm">
            <b className="text-base">{p.name} ({p.slug})</b>
            {[["price", "價格 NT$"], ["monthlyCredits", "每月點數"], ["dailyLimit", "每日上限"], ["maxFileSizeMb", "單檔 MB"], ["maxBatch", "批次數"], ["historyDays", "歷史天數"]].map(([k, l]) => (
              <label key={k} className="flex items-center justify-between gap-3">{l}<input type="number" value={(p as unknown as Record<string, number>)[k]} onChange={(e) => setPlans(plans.map((x) => x.id === p.id ? { ...x, [k]: Number(e.target.value) } : x))} className="w-28 rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1" /></label>
            ))}
            <label className="flex gap-2"><input type="checkbox" checked={p.canProMode} onChange={(e) => setPlans(plans.map((x) => x.id === p.id ? { ...x, canProMode: e.target.checked } : x))} className="accent-[#F59E0B]" />Professional Mode</label>
            <label className="flex gap-2"><input type="checkbox" checked={p.isActive} onChange={(e) => setPlans(plans.map((x) => x.id === p.id ? { ...x, isActive: e.target.checked } : x))} className="accent-[#F59E0B]" />啟用方案</label>
            <button onClick={() => save(p)} className="rounded-xl bg-[#F59E0B] px-5 py-2 font-bold text-[#FFFDF5]">儲存</button>
          </div>
        ))}
      </div>
    </div>
  );
}
