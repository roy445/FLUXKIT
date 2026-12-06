// 通知鈴鐺：未讀數徽章＋下拉清單（最新在前），點一則標為已讀、
// 全部標為已讀、查看全部連到站內信箱頁。只顯示登入使用者的通知
//（後端以 requireUser＋userId 篩選）。沒有通知時顯示「目前沒有通知」，
// 不編造內容。feature_job_notifications 關閉時整個鈴鐺不出現。
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  content: string;
  isRead: boolean;
  createdAt: string;
}

const PREVIEW_COUNT = 8;

export function NotificationBell({ enabled }: { enabled: boolean }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);
  const unread = items.filter((item) => !item.isRead).length;

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/notifications", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      setItems(d?.notifications ?? []);
    } catch {
      // 未登入或網路失敗時安靜地留空，不擋頁首。
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [enabled, load]);

  // 點外面或按 Esc 關閉下拉。
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);

  if (!enabled) return null;

  async function markOne(id: string) {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, isRead: true } : item)),
    );
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
    } catch {
      // 標記失敗時下次輪詢會恢復正確狀態。
    }
  }

  async function markAll() {
    setItems((current) => current.map((item) => ({ ...item, isRead: true })));
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
    } catch {
      // 同上。
    }
  }

  return (
    <div ref={boxRef} className="relative shrink-0">
      <button
        onClick={() => {
          setOpen((o) => !o);
          if (!open) load();
        }}
        aria-label="通知"
        aria-expanded={open}
        title="通知"
        className="relative flex min-h-11 min-w-11 items-center justify-center rounded-full text-[#475569] transition hover:bg-[#F1F5F9] hover:text-[#0284C7]"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border-2 border-[#E2E8F0] bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-[#F1F5F9] px-4 py-3">
            <p className="text-sm font-black text-[#0F172A]">
              通知
              {unread > 0 && (
                <span className="ml-2 rounded-full bg-[#E0F2FE] px-2 py-0.5 text-xs font-black text-[#0369A1]">
                  {unread} 未讀
                </span>
              )}
            </p>
            {unread > 0 && (
              <button
                onClick={markAll}
                className="flex items-center gap-1 text-xs font-bold text-[#0284C7] hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                全部標為已讀
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto">
            {loading ? (
              <p className="px-4 py-6 text-center text-sm text-[#64748B]">載入中…</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-[#64748B]">目前沒有通知</p>
            ) : (
              items.slice(0, PREVIEW_COUNT).map((item) => (
                <button
                  key={item.id}
                  onClick={() => markOne(item.id)}
                  className={`block w-full border-b border-[#F8FAFC] px-4 py-3 text-left transition last:border-b-0 hover:bg-[#F8FAFC] ${
                    item.isRead ? "" : "bg-[#FFFBEB]"
                  }`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span
                      className={`text-sm ${item.isRead ? "font-bold text-[#334155]" : "font-black text-[#0F172A]"}`}
                    >
                      {item.title}
                    </span>
                    <span className="shrink-0 text-[11px] font-semibold text-[#94A3B8]">
                      {new Date(item.createdAt).toLocaleString("zh-TW")}
                    </span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-xs font-medium text-[#64748B]">
                    {item.content}
                  </span>
                </button>
              ))
            )}
          </div>

          <Link
            href="/dashboard/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-[#F1F5F9] bg-[#F8FAFC] px-4 py-2.5 text-center text-xs font-black text-[#0284C7] transition hover:bg-[#F0F9FF]"
          >
            查看全部
          </Link>
        </div>
      )}
    </div>
  );
}
