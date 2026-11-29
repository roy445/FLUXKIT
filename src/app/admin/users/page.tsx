"use client";
import { useEffect, useState } from "react";
interface U { id: string; email: string; name: string; role: string; status: string; planId: string | null; balance: number | null; createdAt: string; }
interface Plan { id: string; slug: string; name: string; }
export default function AdminUsers() {
  const [users, setUsers] = useState<U[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [adjust, setAdjust] = useState<Record<string, string>>({});
  async function load() { const d = await fetch("/api/admin/users").then((r) => r.json()).catch(() => ({})); setUsers(d.users ?? []); setPlans(d.plans ?? []); }
  useEffect(() => { load(); }, []);
  async function patch(userId: string, body: Record<string, unknown>) { await fetch("/api/admin/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, ...body }) }); load(); }
  return (
    <div>
      <h1 className="text-2xl font-black">會員管理</h1>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-[#FDE68A] bg-[#FFFFFF]">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-[#FDE68A] text-left text-[#64748B]"><th className="p-3">Email</th><th className="p-3">姓名</th><th className="p-3">角色</th><th className="p-3">狀態</th><th className="p-3">方案</th><th className="p-3">餘額</th><th className="p-3">操作</th></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id} className="border-b border-[#FDE68A]/50">
              <td className="p-3">{u.email}</td><td className="p-3">{u.name}</td><td className="p-3">{u.role}</td><td className="p-3">{u.status}</td>
              <td className="p-3"><select value={u.planId ?? ""} onChange={(e) => patch(u.id, { planId: e.target.value })} className="rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1">{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
              <td className="p-3">{u.balance ?? 0}</td>
              <td className="p-3"><div className="flex flex-wrap gap-1">
                <button onClick={() => patch(u.id, { status: u.status === "suspended" ? "active" : "suspended" })} className="rounded border border-[#FDE68A] px-2 py-1 text-xs">{u.status === "suspended" ? "解封" : "停權"}</button>
                <input placeholder="點數±" value={adjust[u.id] ?? ""} onChange={(e) => setAdjust({ ...adjust, [u.id]: e.target.value })} className="w-20 rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1 text-xs" />
                <button onClick={() => { const v = Number(adjust[u.id]); if (v) patch(u.id, { creditAdjust: v, note: "管理員手動調整" }); }} className="rounded bg-[#F59E0B] px-2 py-1 text-xs font-bold text-[#FFFDF5]">調整</button>
              </div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
