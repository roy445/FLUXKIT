"use client";
import { useEffect, useState } from "react";

interface U { id: string; email: string; name: string; role: string; status: string; planId: string | null; balance: number | null; createdAt: string; }
interface Plan { id: string; slug: string; name: string; }

export default function AdminUsers() {
  const [users, setUsers] = useState<U[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [adjust, setAdjust] = useState<Record<string, string>>({});
  const [selectedPlan, setSelectedPlan] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<string | null>(null);

  async function load() {
    const d = await fetch("/api/admin/users", { cache: "no-store" }).then((r) => r.json()).catch(() => ({}));
    setUsers(d.users ?? []); setPlans(d.plans ?? []);
  }
  useEffect(() => { load(); }, []);

  async function patch(userId: string, body: Record<string, unknown>) {
    setWorking(userId); setFeedback((current) => ({ ...current, [userId]: "處理中…" }));
    try {
      const response = await fetch("/api/admin/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, ...body }) });
      const data = await response.json().catch(() => ({}));
      setFeedback((current) => ({ ...current, [userId]: response.ok ? `✓ ${data.message ?? "操作成功"}` : `✕ ${data.error ?? "操作失敗"}` }));
      if (response.ok) await load();
    } catch { setFeedback((current) => ({ ...current, [userId]: "✕ 網路連線失敗" })); }
    finally { setWorking(null); }
  }

  return (
    <div>
      <h1 className="text-2xl font-black">會員管理</h1>
      <p className="mt-1 text-sm text-[#64748B]">可贈送會員方案或點數；使用者會立即收到站內「恭喜」通知。</p>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-[#FDE68A] bg-white">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-[#FDE68A] text-left text-[#64748B]"><th className="p-3">Email</th><th className="p-3">姓名</th><th className="p-3">角色</th><th className="p-3">狀態</th><th className="p-3">目前方案</th><th className="p-3">餘額</th><th className="p-3 min-w-[280px]">贈送與操作</th></tr></thead>
          <tbody>{users.map((u) => {
            const plan = selectedPlan[u.id] ?? u.planId ?? "";
            return <tr key={u.id} className="border-b border-[#FDE68A]/50 align-top">
              <td className="p-3">{u.email}</td><td className="p-3">{u.name}</td><td className="p-3">{u.role}</td><td className="p-3">{u.status}</td>
              <td className="p-3"><span className="rounded-full bg-[#F0F9FF] px-2 py-1 text-xs font-bold text-[#0369A1]">{plans.find((p) => p.id === u.planId)?.name ?? "Free"}</span></td>
              <td className="p-3 font-black">{u.balance ?? 0}</td>
              <td className="p-3"><div className="flex flex-wrap gap-2">
                <select value={plan} onChange={(e) => setSelectedPlan({ ...selectedPlan, [u.id]: e.target.value })} className="rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1 text-xs">{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <button disabled={working === u.id || !plan} onClick={() => patch(u.id, { planId: plan })} className="rounded bg-[#7C3AED] px-2 py-1 text-xs font-bold text-white disabled:opacity-50">贈送會員</button>
                <input type="number" placeholder="點數" value={adjust[u.id] ?? ""} onChange={(e) => setAdjust({ ...adjust, [u.id]: e.target.value })} className="w-20 rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1 text-xs" />
                <button disabled={working === u.id || !Number(adjust[u.id])} onClick={() => patch(u.id, { creditAdjust: Number(adjust[u.id]), note: "管理員贈送點數" })} className="rounded bg-[#F59E0B] px-2 py-1 text-xs font-bold text-white disabled:opacity-50">送出點數</button>
                <button disabled={working === u.id} onClick={() => patch(u.id, { status: u.status === "suspended" ? "active" : "suspended" })} className="rounded border border-[#FDE68A] px-2 py-1 text-xs disabled:opacity-50">{u.status === "suspended" ? "解封" : "停權"}</button>
              </div>{feedback[u.id] && <p className={`mt-2 text-xs font-bold ${feedback[u.id].startsWith("✓") ? "text-emerald-700" : feedback[u.id].startsWith("✕") ? "text-red-700" : "text-[#64748B]"}`}>{feedback[u.id]}</p>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
