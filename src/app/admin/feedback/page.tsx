"use client";
import { useEffect, useState } from "react";
interface Ticket { id: string; ticketNo: string; title: string; category: string; content: string; status: string; priority: string; isAnonymous: boolean; isPublic: boolean; isImportant: boolean; adminReply: string | null; assignee: string | null; email: string | null; createdAt: string; }
const STATUSES = ["Received", "Reviewing", "Planned", "In Progress", "Completed", "Rejected"];
export default function AdminFeedback() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [votes, setVotes] = useState<{ ticketId: string; count: number }[]>([]);
  const [reply, setReply] = useState<Record<string, string>>({});
  async function load() { const d = await fetch("/api/admin/feedback").then((r) => r.json()).catch(() => ({})); setTickets(d.tickets ?? []); setVotes(d.votes ?? []); }
  useEffect(() => { load(); }, []);
  async function patch(id: string, body: Record<string, unknown>) { await fetch("/api/admin/feedback", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...body }) }); load(); }
  const voteCount = (id: string) => votes.find((v) => v.ticketId === id)?.count ?? 0;
  return (
    <div>
      <h1 className="text-2xl font-black">回饋管理</h1>
      <div className="mt-6 space-y-4">
        {tickets.map((t) => (
          <div key={t.id} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><b>{t.title} {t.isImportant && <span className="text-amber-400">★重要</span>}</b><span>{t.ticketNo} · {t.category} · 票數 {voteCount(t.id)}</span></div>
            <p className="mt-1 text-[#64748B]">{t.email ?? "匿名"} · {new Date(t.createdAt).toLocaleString("zh-TW")}</p>
            <p className="mt-2">{t.content}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <select value={t.status} onChange={(e) => patch(t.id, { status: e.target.value })} className="rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1">{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
              <select value={t.priority} onChange={(e) => patch(t.id, { priority: e.target.value })} className="rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1">{["低", "一般", "高", "緊急"].map((s) => <option key={s}>{s}</option>)}</select>
              <label className="flex items-center gap-1"><input type="checkbox" checked={t.isPublic} onChange={(e) => patch(t.id, { isPublic: e.target.checked })} className="accent-[#F59E0B]" />公開</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={t.isImportant} onChange={(e) => patch(t.id, { isImportant: e.target.checked })} className="accent-[#F59E0B]" />重要</label>
            </div>
            <div className="mt-3 flex gap-2"><input placeholder="管理員回覆…" value={reply[t.id] ?? t.adminReply ?? ""} onChange={(e) => setReply({ ...reply, [t.id]: e.target.value })} className="flex-1 rounded border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2" /><button onClick={() => patch(t.id, { adminReply: reply[t.id] })} className="rounded bg-[#F59E0B] px-4 font-bold text-[#FFFDF5]">回覆</button></div>
          </div>
        ))}
        {tickets.length === 0 && <p className="text-[#64748B]">尚無回饋</p>}
      </div>
    </div>
  );
}
