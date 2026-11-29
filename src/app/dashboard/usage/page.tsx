"use client";
import { useEffect, useState } from "react";
interface Job { category: string; toolName: string; creditsCharged: number; status: string; createdAt: string; }
export default function UsagePage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  useEffect(() => { fetch("/api/jobs").then((r) => r.json()).then((d) => setJobs(d.jobs ?? [])).catch(() => {}); }, []);
  const byCat: Record<string, number> = {};
  const byTool: Record<string, number> = {};
  jobs.forEach((j) => { byCat[j.category] = (byCat[j.category] ?? 0) + 1; byTool[j.toolName] = (byTool[j.toolName] ?? 0) + 1; });
  const totalCredits = jobs.reduce((a, j) => a + j.creditsCharged, 0);
  const maxCat = Math.max(1, ...Object.values(byCat));
  return (
    <div>
      <h1 className="text-2xl font-black">使用分析</h1>
      <p className="mt-1 text-sm text-[#64748B]">所有統計來自資料庫。總任務 {jobs.length} · 總消耗 {totalCredits} 點</p>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
          <h3 className="font-bold">分類分布</h3>
          <div className="mt-4 space-y-3">{Object.entries(byCat).map(([k, v]) => <div key={k}><div className="mb-1 flex justify-between text-sm"><span>{k}</span><span>{v}</span></div><div className="h-2.5 rounded-full bg-[#FFF8E1]"><div className="h-full rounded-full bg-[#F59E0B]" style={{ width: (v / maxCat) * 100 + "%" }} /></div></div>)}{Object.keys(byCat).length === 0 && <p className="text-sm text-[#64748B]">尚無資料</p>}</div>
        </div>
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
          <h3 className="font-bold">工具排行</h3>
          <div className="mt-4 space-y-2">{Object.entries(byTool).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => <div key={k} className="flex justify-between rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm"><span>{k}</span><b>{v} 次</b></div>)}{Object.keys(byTool).length === 0 && <p className="text-sm text-[#64748B]">尚無資料</p>}</div>
        </div>
      </div>
    </div>
  );
}
