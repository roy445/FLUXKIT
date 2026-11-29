"use client";
import { useEffect, useState } from "react";
interface Log { id: string; adminEmail: string | null; action: string; targetType: string; targetId: string | null; details: string | null; createdAt: string; }
export default function AdminAudit() {
  const [logs, setLogs] = useState<Log[]>([]);
  useEffect(() => { fetch("/api/admin/audit").then((r) => r.json()).then((d) => setLogs(d.logs ?? [])).catch(() => {}); }, []);
  return (
    <div>
      <h1 className="text-2xl font-black">稽核日誌</h1>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-[#FDE68A] bg-[#FFFFFF]">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-[#FDE68A] text-left text-[#64748B]"><th className="p-3">時間</th><th className="p-3">管理員</th><th className="p-3">動作</th><th className="p-3">對象</th><th className="p-3">詳情</th></tr></thead>
          <tbody>{logs.map((l) => <tr key={l.id} className="border-b border-[#FDE68A]/50"><td className="p-3">{new Date(l.createdAt).toLocaleString("zh-TW")}</td><td className="p-3">{l.adminEmail}</td><td className="p-3">{l.action}</td><td className="p-3">{l.targetType}:{l.targetId}</td><td className="p-3">{l.details}</td></tr>)}</tbody>
        </table>
        {logs.length === 0 && <p className="p-6 text-center text-[#64748B]">尚無日誌</p>}
      </div>
    </div>
  );
}
