"use client";
import { useEffect, useState } from "react";
import { formatBytes } from "@/lib/format";
export default function AdminStorage() {
  const [d, setD] = useState<{ byStatus: { status: string; n: number; input: number; output: number }[]; wallets: { n: number; balance: number } } | null>(null);
  useEffect(() => { fetch("/api/admin/storage").then((r) => r.json()).then(setD).catch(() => {}); }, []);
  if (!d) return <p className="text-[#64748B]">載入中…</p>;
  return (
    <div>
      <h1 className="text-2xl font-black">儲存管理</h1>
      <p className="mt-1 text-sm text-[#64748B]">檔案內容於瀏覽器端處理，不持久化儲存；此處僅統計任務元數據大小。</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {d.byStatus.map((s) => <div key={s.status} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><b>{s.status}</b><p className="mt-1 text-sm text-[#64748B]">{s.n} 任務 · 輸入 {formatBytes(s.input)} · 輸出 {formatBytes(s.output)}</p></div>)}
      </div>
      <div className="mt-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5 text-sm">錢包總數 {d.wallets.n} · 餘額總和 {d.wallets.balance} 點</div>
    </div>
  );
}
