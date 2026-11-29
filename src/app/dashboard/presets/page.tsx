"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
interface Preset { id: string; name: string; toolId: string; category: string; params: Record<string, unknown>; createdAt: string; }
export default function PresetsPage() {
  const [presets, setPresets] = useState<Preset[]>([]);
  useEffect(() => { fetch("/api/presets").then((r) => r.json()).then((d) => setPresets(d.presets ?? [])).catch(() => {}); }, []);
  async function del(id: string) { await fetch(`/api/presets/${id}`, { method: "DELETE" }); setPresets(presets.filter((p) => p.id !== id)); }
  return (
    <div>
      <h1 className="text-2xl font-black">我的預設</h1>
      <p className="mt-1 text-sm text-[#64748B]">在工具工作區調整參數後可儲存預設，依工具分類管理。</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {presets.map((p) => (
          <div key={p.id} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
            <div className="flex justify-between"><b>{p.name}</b><button onClick={() => del(p.id)} className="text-sm text-red-300">刪除</button></div>
            <p className="mt-1 text-sm text-[#64748B]">{p.toolId} · {p.category}</p>
            <p className="mt-2 truncate text-xs text-[#64748B]">{JSON.stringify(p.params)}</p>
            <Link href={`/tools/${p.category}`} className="mt-3 inline-block text-sm text-[#F59E0B] underline">前往工具套用</Link>
          </div>
        ))}
        {presets.length === 0 && <p className="text-[#64748B]">尚無預設</p>}
      </div>
    </div>
  );
}
