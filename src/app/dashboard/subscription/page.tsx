"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
interface Plan { id: string; slug: string; name: string; price: number; monthlyCredits: number; maxFileSizeMb: number; maxBatch: number; canProMode: boolean; }
export default function SubscriptionPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [payMsg, setPayMsg] = useState("");
  const [me, setMe] = useState<{ planName: string; planSlug: string } | null>(null);
  useEffect(() => { fetch("/api/plans").then((r) => r.json()).then((d) => setPlans(d.plans)).catch(() => {}); fetch("/api/auth/me").then((r) => r.json()).then((d) => setMe(d.user)).catch(() => {}); }, []);
  return (
    <div>
      <h1 className="text-2xl font-black">訂閱方案</h1>
      <p className="mt-1 text-sm text-[#64748B]">目前方案：<b className="text-[#334155]">{me?.planName}</b>。正式金流上線前由管理員手動開通。</p>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {plans.map((p) => (
          <div key={p.id} className={`rounded-2xl border p-6 ${me?.planSlug === p.slug ? "border-[#F59E0B] bg-[#FFFFFF]" : "border-[#FDE68A] bg-[#FFF8E1]"}`}>
            <h2 className="text-xl font-black">{p.name} {me?.planSlug === p.slug && <span className="text-sm text-[#F59E0B]">（目前）</span>}</h2>
            <p className="mt-1 text-2xl font-black">NT$ {p.price}<span className="text-sm font-normal text-[#64748B]">/月</span></p>
            <p className="mt-2 text-sm text-[#64748B]">每月 {p.monthlyCredits} 點 · {p.maxFileSizeMb}MB · 批次 {p.maxBatch} · {p.canProMode ? "Pro Mode" : "Basic Mode"}</p>
            {me?.planSlug !== p.slug && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href="/pricing" className="rounded-xl bg-[#F59E0B] px-5 py-2.5 text-sm font-bold text-[#FFFDF5]">前往升級</Link>
                {p.price > 0 && <button onClick={async () => { setPayMsg("建立付款中…"); const res = await fetch("/api/payments/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planSlug: p.slug }) }); const d = await res.json(); if (res.ok && d.url) window.location.href = d.url; else setPayMsg(d.error ?? "付款建立失敗"); }} className="rounded-xl border border-[#FDE68A] px-5 py-2.5 text-sm">Stripe 付款</button>}
              </div>
            )}
          </div>
        ))}
      </div>
      {payMsg && <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">{payMsg}</p>}
    </div>
  );
}
