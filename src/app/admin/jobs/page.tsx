"use client";
import { useEffect, useState } from "react";
import { formatBytes } from "@/lib/format";
interface Job { id: string; email: string | null; toolName: string; category: string; status: string; inputSize: number; outputSize: number; creditsCharged: number; engine: string; errorMessage: string | null; createdAt: string; }
export default function AdminJobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  useEffect(() => { fetch("/api/admin/jobs").then((r) => r.json()).then((d) => setJobs(d.jobs ?? [])).catch(() => {}); }, []);
  return (
    <div>
      <h1 className="text-2xl font-black">任務管理</h1>
      <p className="mt-1 text-sm text-[#64748B]">僅顯示元數據，不讀取使用者檔案內容。</p>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-[#FDE68A] bg-[#FFFFFF]">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-[#FDE68A] text-left text-[#64748B]"><th className="p-3">時間</th><th className="p-3">使用者</th><th className="p-3">工具</th><th className="p-3">狀態</th><th className="p-3">大小</th><th className="p-3">點數</th><th className="p-3">引擎</th><th className="p-3">錯誤</th></tr></thead>
          <tbody>{jobs.map((j) => <tr key={j.id} className="border-b border-[#FDE68A]/50"><td className="p-3">{new Date(j.createdAt).toLocaleString("zh-TW")}</td><td className="p-3">{j.email}</td><td className="p-3">{j.toolName}</td><td className="p-3">{j.status}</td><td className="p-3">{formatBytes(j.inputSize)}→{formatBytes(j.outputSize)}</td><td className="p-3">{j.creditsCharged}</td><td className="p-3">{j.engine}</td><td className="p-3 text-red-300">{j.errorMessage ?? ""}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
