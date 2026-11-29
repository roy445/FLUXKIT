"use client";
import { useEffect, useState } from "react";
interface N { id: string; type: string; title: string; content: string; isRead: boolean; createdAt: string; }
export default function NotificationsPage() {
  const [items, setItems] = useState<N[]>([]);
  async function load() { const d = await fetch("/api/notifications").then((r) => r.json()).catch(() => ({})); setItems(d.notifications ?? []); }
  useEffect(() => { load(); }, []);
  async function markAll() { await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ markAll: true }) }); load(); }
  return (
    <div>
      <div className="flex items-center justify-between"><h1 className="text-2xl font-black">通知</h1><button onClick={markAll} className="text-sm text-[#F59E0B] underline">全部標為已讀</button></div>
      <div className="mt-6 space-y-3">
        {items.map((n) => <div key={n.id} className={`rounded-2xl border p-4 text-sm ${n.isRead ? "border-[#FDE68A] bg-[#FFFFFF]" : "border-[#F59E0B] bg-[#FFFFFF]"}`}><div className="flex justify-between"><b>{n.title}</b><span className="text-xs text-[#64748B]">{new Date(n.createdAt).toLocaleString("zh-TW")}</span></div><p className="mt-1 text-[#64748B]">{n.content}</p></div>)}
        {items.length === 0 && <p className="text-[#64748B]">尚無通知</p>}
      </div>
    </div>
  );
}
