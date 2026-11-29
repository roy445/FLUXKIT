"use client";
import { useEffect, useState } from "react";
interface Tx { id: string; email: string | null; type: string; amount: number; balanceAfter: number; note: string | null; createdAt: string; }
export default function AdminCredits() {
  const [txs, setTxs] = useState<Tx[]>([]);
  useEffect(() => { fetch("/api/admin/credits").then((r) => r.json()).then((d) => setTxs(d.transactions ?? [])).catch(() => {}); }, []);
  return (
    <div>
      <h1 className="text-2xl font-black">點數流水</h1>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-[#FDE68A] bg-[#FFFFFF]">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-[#FDE68A] text-left text-[#64748B]"><th className="p-3">時間</th><th className="p-3">Email</th><th className="p-3">類型</th><th className="p-3">金額</th><th className="p-3">餘額</th><th className="p-3">說明</th></tr></thead>
          <tbody>{txs.map((t) => <tr key={t.id} className="border-b border-[#FDE68A]/50"><td className="p-3">{new Date(t.createdAt).toLocaleString("zh-TW")}</td><td className="p-3">{t.email}</td><td className="p-3">{t.type}</td><td className={`p-3 font-bold ${t.amount >= 0 ? "text-emerald-400" : "text-red-400"}`}>{t.amount}</td><td className="p-3">{t.balanceAfter}</td><td className="p-3">{t.note}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
