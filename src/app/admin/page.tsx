"use client";
import { useEffect, useState } from "react";
export default function AdminHome() {
  const [d, setD] = useState<Record<string, number | { input: number; output: number }> | null>(null);
  useEffect(() => { fetch("/api/admin/analytics").then((r) => r.json()).then(setD).catch(() => {}); }, []);
  if (!d) return <p className="text-[#64748B]">載入中…</p>;
  const cards: [string, string][] = [["總註冊人數", String(d.totalUsers)], ["今日新增", String(d.todayUsers)], ["Free 會員", String(d.freeCount)], ["Professional 會員", String(d.proCount)], ["處理中任務", String(d.processing)], ["今日任務", String(d.todayDone)], ["失敗任務", String(d.todayFailed)], ["總任務數", String(d.totalJobs)], ["點數發放", String(d.granted)], ["點數消耗", String(d.spent)], ["錢包餘額總和", String(d.walletBalance)], ["儲存（輸入/輸出 bytes）", `${(d.storage as { input: number }).input} / ${(d.storage as { output: number }).output}`]];
  return (
    <div>
      <h1 className="text-2xl font-black">管理總覽</h1>
      <p className="mt-1 text-sm text-[#64748B]">所有數據來自資料庫即時統計。</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([l, v]) => <div key={l} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><p className="text-sm text-[#64748B]">{l}</p><p className="mt-1 text-2xl font-black">{v}</p></div>)}
      </div>
    </div>
  );
}
