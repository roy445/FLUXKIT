"use client";
import { useEffect, useState } from "react";
import { TOOLS } from "@/lib/tools";

interface Ticket { id: string; ticketNo: string; title: string; category: string; content: string; status: string; adminReply: string | null; isPublic: boolean; createdAt: string; }
const CATS = ["新功能建議", "工具改善建議", "UI/UX 意見", "Bug 回報", "處理品質問題", "格式支援需求", "其他意見"];
const STATUSES = ["Received", "Reviewing", "Planned", "In Progress", "Completed", "Rejected"];

export default function FeedbackPage() {
  const [mine, setMine] = useState<Ticket[]>([]);
  const [publicTickets, setPublicTickets] = useState<Ticket[]>([]);
  const [voteMap, setVoteMap] = useState<Record<string, number>>({});
  const [myVotes, setMyVotes] = useState<string[]>([]);
  const [form, setForm] = useState({ title: "", category: CATS[0], content: "", toolId: "", isAnonymous: false, allowContact: true, isPublic: false });
  const [msg, setMsg] = useState("");
  async function load() { const d = await fetch("/api/feedback").then((r) => r.json()).catch(() => ({})); setMine(d.mine ?? []); setPublicTickets(d.publicTickets ?? []); setVoteMap(d.voteMap ?? {}); setMyVotes(d.myVotes ?? []); }
  useEffect(() => { load(); }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const data = await res.json();
    if (!res.ok) { setMsg(data.error ?? "提交失敗"); return; }
    setMsg(`已提交，編號 ${data.ticket.ticketNo}`); setForm({ ...form, title: "", content: "" }); load();
  }
  async function vote(id: string) { await fetch("/api/feedback/vote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticketId: id }) }); load(); }
  async function togglePublic(id: string, v: boolean) { await fetch(`/api/feedback/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isPublic: v }) }); load(); }
  return (
    <div>
      <h1 className="text-2xl font-black">意見回饋中心</h1>
      <form onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
        <h2 className="font-bold">提交意見</h2>
        <div><label className="mb-1 block text-sm">標題</label><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none" /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="mb-1 block text-sm">類別</label><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5">{CATS.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label className="mb-1 block text-sm">使用工具（可選）</label><select value={form.toolId} onChange={(e) => setForm({ ...form, toolId: e.target.value })} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5"><option value="">無</option>{TOOLS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        </div>
        <div><label className="mb-1 block text-sm">詳細內容</label><textarea required rows={4} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none" /></div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex gap-2"><input type="checkbox" checked={form.isAnonymous} onChange={(e) => setForm({ ...form, isAnonymous: e.target.checked })} className="accent-[#F59E0B]" />匿名意見</label>
          <label className="flex gap-2"><input type="checkbox" checked={form.allowContact} onChange={(e) => setForm({ ...form, allowContact: e.target.checked })} className="accent-[#F59E0B]" />允許管理員聯絡</label>
          <label className="flex gap-2"><input type="checkbox" checked={form.isPublic} onChange={(e) => setForm({ ...form, isPublic: e.target.checked })} className="accent-[#F59E0B]" />公開為功能需求（可投票）</label>
        </div>
        {msg && <p className="text-sm text-[#F59E0B]">{msg}</p>}
        <button className="rounded-xl bg-[#F59E0B] px-6 py-3 font-bold text-[#FFFDF5]">提交回饋</button>
      </form>

      <h2 className="mt-10 font-bold">我的意見</h2>
      <div className="mt-3 space-y-3">
        {mine.map((t) => (
          <div key={t.id} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><b>{t.title}</b><span className="rounded-full bg-[#FFF8E1] px-2.5 py-1 text-xs">{t.status}</span></div>
            <p className="mt-1 text-[#64748B]">{t.ticketNo} · {t.category} · {new Date(t.createdAt).toLocaleString("zh-TW")}</p>
            <p className="mt-2">{t.content}</p>
            {t.adminReply && <p className="mt-2 rounded-lg bg-[#FFF8E1] p-3"><b className="text-[#F59E0B]">管理員回覆：</b>{t.adminReply}</p>}
            <label className="mt-2 flex gap-2 text-xs"><input type="checkbox" checked={t.isPublic} onChange={(e) => togglePublic(t.id, e.target.checked)} className="accent-[#F59E0B]" />公開為功能需求</label>
          </div>
        ))}
        {mine.length === 0 && <p className="text-sm text-[#64748B]">尚無意見</p>}
      </div>

      <h2 className="mt-10 font-bold">公開功能需求（投票）</h2>
      <div className="mt-3 space-y-3">
        {publicTickets.map((t) => (
          <div key={t.id} className="flex items-center justify-between rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-4 text-sm">
            <div><b>{t.title}</b><p className="text-[#64748B]">{t.category} · {t.status}</p></div>
            <button onClick={() => vote(t.id)} className={`rounded-xl px-4 py-2 font-bold ${myVotes.includes(t.id) ? "bg-[#F59E0B] text-[#FFFDF5]" : "border border-[#FDE68A]"}`}>▲ {voteMap[t.id] ?? 0} 投票</button>
          </div>
        ))}
        {publicTickets.length === 0 && <p className="text-sm text-[#64748B]">尚無公開需求</p>}
      </div>
    </div>
  );
}
