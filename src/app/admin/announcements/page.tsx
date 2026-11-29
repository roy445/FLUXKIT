"use client";
import { useEffect, useState } from "react";
interface A { id: string; title: string; content: string; isPublished: boolean; createdAt: string; }
export default function AdminAnnouncements() {
  const [items, setItems] = useState<A[]>([]);
  const [title, setTitle] = useState(""); const [content, setContent] = useState("");
  async function load() { const d = await fetch("/api/admin/announcements").then((r) => r.json()).catch(() => ({})); setItems(d.announcements ?? []); }
  useEffect(() => { load(); }, []);
  async function create(e: React.FormEvent) { e.preventDefault(); await fetch("/api/admin/announcements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, content, isPublished: true }) }); setTitle(""); setContent(""); load(); }
  async function toggle(id: string, v: boolean) { await fetch("/api/admin/announcements", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, isPublished: v }) }); load(); }
  return (
    <div>
      <h1 className="text-2xl font-black">公告管理</h1>
      <form onSubmit={create} className="mt-6 space-y-3 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
        <input required placeholder="標題" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5" />
        <textarea required placeholder="內容" rows={3} value={content} onChange={(e) => setContent(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5" />
        <button className="rounded-xl bg-[#F59E0B] px-5 py-2.5 font-bold text-[#FFFDF5]">發布公告</button>
      </form>
      <div className="mt-6 space-y-3">{items.map((a) => <div key={a.id} className="flex items-center justify-between rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-4 text-sm"><div><b>{a.title}</b><p className="text-[#64748B]">{a.content}</p></div><label className="flex gap-2"><input type="checkbox" checked={a.isPublished} onChange={(e) => toggle(a.id, e.target.checked)} className="accent-[#F59E0B]" />發布</label></div>)}</div>
    </div>
  );
}
