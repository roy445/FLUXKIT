"use client";
import { useEffect, useState } from "react";

interface Notification { id: string; type: string; title: string; content: string; isRead: boolean; createdAt: string; }
interface Announcement { id: string; title: string; content: string; createdAt: string; }

export default function NotificationsPage() {
  const [items, setItems] = useState<Notification[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    const response = await fetch("/api/notifications");
    const data = await response.json().catch(() => ({}));
    setItems(data.notifications ?? []);
    setAnnouncements(data.announcements ?? []);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function markAll() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    setItems((current) => current.map((item) => ({ ...item, isRead: true })));
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">站內信箱</h1>
          <p className="mt-1 text-sm text-[#64748B]">查看帳號通知、系統訊息與最新優惠。</p>
        </div>
        <button onClick={markAll} className="text-sm font-bold text-[#F59E0B] underline">全部標為已讀</button>
      </div>

      <section className="mt-6">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-black"><span>通知</span><span className="rounded-full bg-[#E0F2FE] px-2 py-0.5 text-xs text-[#0369A1]">{items.filter((item) => !item.isRead).length} 未讀</span></h2>
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className={`rounded-2xl border p-4 text-sm ${item.isRead ? "border-[#FDE68A] bg-white" : "border-[#F59E0B] bg-[#FFFBEB]"}`}>
              <div className="flex justify-between gap-3"><b>{item.title}</b><span className="shrink-0 text-xs text-[#64748B]">{new Date(item.createdAt).toLocaleString("zh-TW")}</span></div>
              <p className="mt-1 text-[#64748B]">{item.content}</p>
            </div>
          ))}
          {!loading && items.length === 0 && <p className="text-sm text-[#64748B]">尚無個人通知。</p>}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-lg font-black">優惠與公告</h2>
        <div className="space-y-3">
          {announcements.map((item) => (
            <article key={item.id} className="rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] p-4 text-sm">
              <div className="flex justify-between gap-3"><b className="text-[#0F172A]">{item.title}</b><span className="shrink-0 text-xs text-[#64748B]">{new Date(item.createdAt).toLocaleString("zh-TW")}</span></div>
              <p className="mt-1 text-[#334155]">{item.content}</p>
            </article>
          ))}
          {!loading && announcements.length === 0 && <p className="text-sm text-[#64748B]">目前沒有優惠或公告。</p>}
        </div>
      </section>
    </div>
  );
}
