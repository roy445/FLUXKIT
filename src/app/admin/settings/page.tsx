"use client";
import { useEffect, useState } from "react";
export default function AdminSettings() {
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [vals, setVals] = useState<Record<string, string>>({});
  async function load() { const d = await fetch("/api/admin/settings").then((r) => r.json()).catch(() => ({})); setSettings(d.settings ?? {}); const v: Record<string, string> = {}; Object.entries(d.settings ?? {}).forEach(([k, val]) => { v[k] = typeof val === "string" ? val : JSON.stringify(val); }); setVals(v); }
  useEffect(() => { load(); }, []);
  async function save(key: string) {
    let value: unknown = vals[key];
    try { value = JSON.parse(vals[key]); } catch { value = vals[key]; }
    await fetch("/api/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, value }) });
    load();
  }
  return (
    <div>
      <h1 className="text-2xl font-black">系統設定</h1>
      <div className="mt-6 space-y-3">
        {Object.keys(settings).map((k) => (
          <div key={k} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-4 text-sm">
            <span className="w-48 font-bold">{k}</span>
            <input value={vals[k] ?? ""} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} className="flex-1 rounded border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2" />
            <button onClick={() => save(k)} className="rounded-lg bg-[#F59E0B] px-4 py-2 font-bold text-[#FFFDF5]">儲存</button>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm text-[#64748B]">可用鍵：site_name、maintenance_mode、registration_enabled、file_retention_days。值為 JSON 或文字。</p>
    </div>
  );
}
