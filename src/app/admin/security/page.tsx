"use client";
import { useEffect, useState } from "react";
export default function AdminSecurity() {
  const [d, setD] = useState<{ activeSessions: number; suspended: number; totalUsers: number; notes: string[] } | null>(null);
  useEffect(() => { fetch("/api/admin/security").then((r) => r.json()).then(setD).catch(() => {}); }, []);
  if (!d) return <p className="text-[#64748B]">載入中…</p>;
  return (
    <div>
      <h1 className="text-2xl font-black">安全</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {[["活躍 Session", d.activeSessions], ["停權帳號", d.suspended], ["總使用者", d.totalUsers]].map(([l, v]) => <div key={l as string} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><p className="text-sm text-[#64748B]">{l}</p><p className="text-2xl font-black">{v}</p></div>)}
      </div>
      <div className="mt-6 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><h3 className="font-bold">安全措施</h3><ul className="mt-3 space-y-2 text-sm text-[#64748B]">{d.notes.map((n) => <li key={n}>• {n}</li>)}</ul></div>
    </div>
  );
}
