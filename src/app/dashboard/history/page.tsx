"use client";
import { useEffect, useState } from "react";
import { formatBytes } from "@/lib/format";
interface Job { id: string; toolName: string; category: string; status: string; inputNames: string[]; outputNames: string[]; inputSize: number; outputSize: number; creditsCharged: number; errorMessage: string | null; createdAt: string; }
export default function HistoryPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  useEffect(() => { fetch("/api/jobs").then((r) => r.json()).then((d) => setJobs(d.jobs ?? [])).catch(() => {}); }, []);
  return (
    <div>
      <h1 className="text-2xl font-black">處理歷史</h1>
      <p className="mt-1 text-sm text-[#64748B]">僅記錄元數據，不保存原始檔案內容。重新整理後仍可查看。</p>
      <div className="mt-6 space-y-3">
        {jobs.map((j) => (
          <div key={j.id} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b>{j.toolName}</b>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${j.status === "completed" ? "bg-emerald-500/15 text-emerald-300" : j.status === "failed" ? "bg-red-500/15 text-red-300" : "bg-amber-500/15 text-amber-300"}`}>{j.status}</span>
            </div>
            <p className="mt-2 text-[#64748B]">{j.inputNames.join(", ")} → {j.outputNames.join(", ") || "—"}</p>
            <p className="mt-1 text-[#64748B]">{formatBytes(j.inputSize)} → {formatBytes(j.outputSize)} · {j.creditsCharged} 點 · {new Date(j.createdAt).toLocaleString("zh-TW")}</p>
            {j.errorMessage && <p className="mt-1 text-red-300">{j.errorMessage}</p>}
          </div>
        ))}
        {jobs.length === 0 && <p className="text-[#64748B]">尚無歷史紀錄</p>}
      </div>
    </div>
  );
}
