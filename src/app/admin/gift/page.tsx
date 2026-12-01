"use client";
import { useEffect, useState } from "react";
import { Gift, Send, Eye, Search, Save } from "lucide-react";
import GiftClaim from "@/components/GiftClaim";
import { DEFAULT_GIFT_CONFIG, type GiftConfig } from "@/lib/gift";

interface ClaimRow {
  id: string;
  userName: string;
  userEmail: string;
  choice: string;
  rewardLabel: string;
  pointsAwarded: number;
  planSlug: string | null;
  planDays: number | null;
  createdAt: string;
}

export default function AdminGiftPage() {
  const [config, setConfig] = useState<GiftConfig>(DEFAULT_GIFT_CONFIG);
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [stats, setStats] = useState({ total: 0, fixed: 0, chance: 0 });
  const [tableMissing, setTableMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [choiceFilter, setChoiceFilter] = useState("全部");
  const [q, setQ] = useState("");

  useEffect(() => {
    const params = new URLSearchParams({ choice: choiceFilter, q });
    fetch(`/api/admin/gift?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setConfig(d.config);
        setClaims(d.claims ?? []);
        setStats(d.stats ?? { total: 0, fixed: 0, chance: 0 });
        setTableMissing(Boolean(d.tableMissing));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [choiceFilter, q]);

  async function save(next: GiftConfig) {
    setSaving(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/gift", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg(d.error ?? "儲存失敗");
      } else {
        setConfig(d.config);
        setMsg(d.message ?? "已儲存");
      }
    } catch {
      setMsg("網路錯誤，請稍後再試");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm font-bold text-[#64748B]">載入中…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-black text-[#0F172A]">
          <Gift className="h-6 w-6 text-[#DC2626]" /> 節慶禮物
        </h1>
        <p className="mt-1 text-sm font-medium text-[#64748B]">
          設定兩段話、按發送後，大家就能在「節慶禮物」頁面看到動畫並領取。發送前可以用預覽完整看一次動畫（預覽會依目前的節慶主題顯示禮物盒／南瓜／紅包）。
        </p>
      </div>

      {tableMissing && (
        <p className="rounded-2xl bg-[#FEF3C7] px-4 py-3 text-sm font-bold text-[#92400E]">
          提醒：資料庫還沒有 gift_claims／plan_grants 表，請先在 Supabase SQL Editor 執行 scripts/sql/gift-event.sql（或跑 npm run
          db:push），否則領取功能無法寫入。
        </p>
      )}

      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <h2 className="font-black text-[#0F172A]">禮物內容設定</h2>
        <label className="mt-4 block text-sm font-bold text-[#334155]">
          第一段話
          <textarea
            value={config.message1}
            maxLength={200}
            rows={2}
            onChange={(e) => setConfig({ ...config, message1: e.target.value })}
            className="mt-1 w-full rounded-xl border-2 border-[#E2E8F0] px-3 py-2 text-sm font-medium"
          />
        </label>
        <label className="mt-3 block text-sm font-bold text-[#334155]">
          第二段話
          <textarea
            value={config.message2}
            maxLength={200}
            rows={2}
            onChange={(e) => setConfig({ ...config, message2: e.target.value })}
            className="mt-1 w-full rounded-xl border-2 border-[#E2E8F0] px-3 py-2 text-sm font-medium"
          />
        </label>
        <p className="mt-1 text-right text-xs font-medium text-[#94A3B8]">
          每段最多 200 字 · 固定禮物：100 點＋PRO 3 天 · 拚機率：9 檔（45% 50 點 ～ 0.01% 永久 ULTIMATE）
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => save({ ...config, isActive: false })}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] px-5 py-2.5 text-sm font-black text-[#0F172A] transition hover:border-[#0284C7] disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> 儲存（不發送）
          </button>
          <button
            onClick={() => setShowPreview((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F59E0B] px-5 py-2.5 text-sm font-black text-white transition hover:bg-[#D97706]"
          >
            <Eye className="h-4 w-4" /> {showPreview ? "關閉預覽" : "預覽完整動畫"}
          </button>
          {config.isActive ? (
            <button
              onClick={() => save({ ...config, isActive: false })}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#64748B] px-5 py-2.5 text-sm font-black text-white transition hover:bg-[#475569] disabled:opacity-50"
            >
              停止發送
            </button>
          ) : (
            <button
              onClick={() => save({ ...config, isActive: true })}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#DC2626] px-5 py-2.5 text-sm font-black text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
            >
              <Send className="h-4 w-4" /> 發送禮物給大家
            </button>
          )}
        </div>
        <p className="mt-3 text-sm font-bold">
          目前狀態：
          <span className={config.isActive ? "text-[#DC2626]" : "text-[#64748B]"}>
            {config.isActive ? "已發送，大家可以領取" : "未發送"}
          </span>
        </p>
        {msg && <p className="mt-2 text-sm font-bold text-[#0284C7]">{msg}</p>}
      </div>

      {showPreview && (
        <div className="rounded-3xl border-2 border-[#FDE68A] bg-[#FFFBEB] p-6 shadow-sm">
          <h2 className="font-black text-[#0F172A]">動畫預覽（使用上方表單目前的兩段話，不會真的發放）</h2>
          <div className="mt-4" key={`${config.message1}|${config.message2}`}>
            <GiftClaim message1={config.message1} message2={config.message2} preview />
          </div>
        </div>
      )}

      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <h2 className="font-black text-[#0F172A]">中獎名單</h2>
        <p className="mt-1 text-sm font-medium text-[#64748B]">
          共 {stats.total} 人領取 · 固定禮物 {stats.fixed} 人 · 拚機率 {stats.chance} 人
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <select
            value={choiceFilter}
            onChange={(e) => setChoiceFilter(e.target.value)}
            className="rounded-xl border-2 border-[#E2E8F0] px-3 py-2 text-sm font-bold"
          >
            <option>全部</option>
            <option value="fixed">固定禮物</option>
            <option value="chance">拚機率</option>
          </select>
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border-2 border-[#E2E8F0] px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-[#94A3B8]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜尋姓名或 Email"
              className="min-w-0 flex-1 text-sm font-medium outline-none"
            />
          </div>
        </div>
        {claims.length === 0 ? (
          <p className="mt-6 text-center text-sm font-bold text-[#94A3B8]">還沒有人領取。</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs text-[#64748B]">
                  <th className="py-2 pr-3 font-black">用戶</th>
                  <th className="py-2 pr-3 font-black">Email</th>
                  <th className="py-2 pr-3 font-black">領取時間</th>
                  <th className="py-2 pr-3 font-black">選擇</th>
                  <th className="py-2 pr-3 font-black">獎勵</th>
                  <th className="py-2 pr-3 font-black">點數</th>
                  <th className="py-2 font-black">會員</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((c) => (
                  <tr key={c.id} className="border-b border-[#F1F5F9]">
                    <td className="py-2 pr-3 font-bold text-[#0F172A]">{c.userName}</td>
                    <td className="py-2 pr-3 font-medium text-[#475569]">{c.userEmail}</td>
                    <td className="py-2 pr-3 font-medium text-[#475569]">
                      {new Date(c.createdAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })}
                    </td>
                    <td className="py-2 pr-3 font-medium text-[#475569]">{c.choice === "fixed" ? "固定禮物" : "拚機率"}</td>
                    <td className="py-2 pr-3 font-bold text-[#0F172A]">{c.rewardLabel}</td>
                    <td className="py-2 pr-3 font-bold text-[#0284C7]">{c.pointsAwarded > 0 ? `+${c.pointsAwarded}` : "—"}</td>
                    <td className="py-2 font-medium text-[#475569]">
                      {c.planSlug
                        ? `${c.planSlug === "ultimate" ? "ULTIMATE" : "PRO"}${c.planDays === null ? "（永久）" : ` ${c.planDays} 天`}`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
