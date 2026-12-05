"use client";
import { useEffect, useState } from "react";
export default function AdminSecurity() {
  const [d, setD] = useState<{ activeSessions: number; suspended: number; totalUsers: number; notes: string[] } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [revoked, setRevoked] = useState<number | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { fetch("/api/admin/security").then((r) => r.json()).then(setD).catch(() => {}); }, []);
  async function revokeAll() {
    setRevoking(true); setErr("");
    try {
      const r = await fetch("/api/admin/sessions/revoke-all", { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "失敗");
      setRevoked(j.revoked);
      setD((prev) => (prev ? { ...prev, activeSessions: 0 } : prev));
      setConfirming(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "失敗"); }
    setRevoking(false);
  }
  if (!d) return <p className="text-[#64748B]">載入中…</p>;
  return (
    <div>
      <h1 className="text-2xl font-black">安全</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {[["活躍 Session", d.activeSessions], ["停權帳號", d.suspended], ["總使用者", d.totalUsers]].map(([l, v]) => <div key={l as string} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><p className="text-sm text-[#64748B]">{l}</p><p className="text-2xl font-black">{v}</p></div>)}
      </div>
      <div className="mt-6 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><h3 className="font-bold">安全措施</h3><ul className="mt-3 space-y-2 text-sm text-[#64748B]">{d.notes.map((n) => <li key={n}>• {n}</li>)}</ul></div>

      {/* 危險區：強制登出全部帳號 */}
      <div className="mt-6 rounded-2xl border-2 border-[#DC2626] bg-[#FEF2F2] p-5">
        <h3 className="font-bold text-[#991B1B]">危險區 — 強制登出全部帳號</h3>
        {revoked === null ? (
          <>
            <p className="mt-2 text-sm text-[#7F1D1D]">按下後，包含你自己在內，全部帳號的登入狀態都會失效；所有人下次進站都要重新輸入帳密登入。這個操作沒有自動或定時執行，只有在這裡按下才會發生，執行後會記錄在 Audit Logs。</p>
            {!confirming ? (
              <button onClick={() => setConfirming(true)} className="mt-4 rounded-xl bg-[#DC2626] px-4 py-2 text-sm font-bold text-white hover:bg-[#B91C1C]">強制登出全部帳號</button>
            ) : (
              <div className="mt-4">
                <p className="text-sm font-bold text-[#991B1B]">確定要登出全部帳號嗎？包含你自己也會被登出。</p>
                <div className="mt-3 flex gap-2">
                  <button onClick={revokeAll} disabled={revoking} className="rounded-xl bg-[#DC2626] px-4 py-2 text-sm font-bold text-white disabled:opacity-50 hover:bg-[#B91C1C]">{revoking ? "執行中…" : "確認，全部登出"}</button>
                  <button onClick={() => setConfirming(false)} disabled={revoking} className="rounded-xl border border-[#FCA5A5] bg-white px-4 py-2 text-sm font-bold text-[#991B1B] disabled:opacity-50">取消</button>
                </div>
                {err && <p className="mt-2 text-sm text-[#DC2626]">{err}</p>}
              </div>
            )}
          </>
        ) : (
          <div className="mt-2">
            <p className="text-sm font-bold text-[#991B1B]">已撤銷 {revoked} 個登入 Session，包含你自己在內全部帳號已登出。</p>
            <p className="mt-1 text-sm text-[#7F1D1D]">你目前的登入狀態也已失效，重新整理或換頁後會回到登入畫面，請重新輸入帳密登入。</p>
            <a href="/login" className="mt-3 inline-block rounded-xl bg-[#DC2626] px-4 py-2 text-sm font-bold text-white hover:bg-[#B91C1C]">重新登入</a>
          </div>
        )}
      </div>
    </div>
  );
}
