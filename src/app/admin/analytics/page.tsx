"use client";
import { useEffect, useState } from "react";
export default function AdminAnalytics() {
  const [d, setD] = useState<{ byCategory: { category: string; n: number }[]; byTool: { toolName: string; n: number }[]; daily: { day: string; n: number }[] } | null>(null);
  useEffect(() => { fetch("/api/admin/analytics").then((r) => r.json()).then(setD).catch(() => {}); }, []);
  if (!d) return <p className="text-[#64748B]">載入中…</p>;
  const maxDaily = Math.max(1, ...d.daily.map((x) => x.n));
  return (
    <div>
      <h1 className="text-2xl font-black">數據分析</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><h3 className="font-bold">分類分布</h3><div className="mt-3 space-y-2">{d.byCategory.map((c) => <div key={c.category} className="flex justify-between rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm"><span>{c.category}</span><b>{c.n}</b></div>)}</div></div>
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><h3 className="font-bold">工具排行</h3><div className="mt-3 space-y-2">{d.byTool.map((c) => <div key={c.toolName} className="flex justify-between rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm"><span>{c.toolName}</span><b>{c.n}</b></div>)}</div></div>
      </div>
      <div className="mt-6 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><h3 className="font-bold">近 14 日任務趨勢</h3><div className="mt-4 flex items-end gap-1.5" style={{ height: 140 }}>{d.daily.map((x) => <div key={x.day} className="flex-1 rounded-t bg-[#F59E0B]" style={{ height: (x.n / maxDaily) * 100 + "%" }} title={`${x.day}: ${x.n}`} />)}</div><div className="mt-2 flex justify-between text-xs text-[#64748B]"><span>{d.daily[0]?.day}</span><span>{d.daily[d.daily.length - 1]?.day}</span></div></div>
    </div>
  );
}
