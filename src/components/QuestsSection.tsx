"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, Gift, Trophy } from "lucide-react";

interface QuestView {
  id: string;
  title: string;
  description: string;
  rewardPoints: number;
  current: number;
  target: number;
  done: boolean;
  claimed: boolean;
  pointsAwarded: number | null;
}

interface QuestsState {
  enabled: boolean;
  weekKey: string;
  monday: string;
  sunday: string;
  quests: QuestView[];
}

/**
 * 每週任務（總覽頁）：台北週一～週日為一週，每週一 00:00（台北）重算。
 * 進度由伺服器端從 processing_jobs + daily_checkins 現場算（GET /api/quests），
 * 領取也是伺服器端驗算 + 原子交易，每題每週限領一次。
 * 管理員關閉 feature_quests 或改題目／獎勵都在 /admin/features 的 feature_quests。
 */
export default function QuestsSection() {
  const [state, setState] = useState<QuestsState | null>(null);
  const [msg, setMsg] = useState("");
  const [claiming, setClaiming] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/quests")
      .then((r) => r.json())
      .then((d) => {
        if (d.enabled) setState(d);
      })
      .catch(() => {});
  }, []);

  if (!state || !state.enabled) return null;

  async function claim(questId: string) {
    setClaiming(questId);
    setMsg("");
    const res = await fetch("/api/quests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questId }),
    });
    const d = await res.json();
    setClaiming(null);
    if (res.ok) {
      setMsg(`任務獎勵 +${d.points} 點已入帳！`);
      window.dispatchEvent(new CustomEvent("fluxkit:credits-updated"));
      setState((s) =>
        s
          ? { ...s, quests: s.quests.map((q) => (q.id === questId ? { ...q, claimed: true, pointsAwarded: d.points } : q)) }
          : s,
      );
    } else {
      setMsg(d.error ?? "領取失敗");
    }
  }

  const weekLabel = `${state.monday} ～ ${state.sunday}`;

  return (
    <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
      <h3 className="flex items-center gap-2 font-bold">
        <Trophy className="h-5 w-5 text-[#F59E0B]" />
        每週任務
      </h3>
      <p className="mt-1 text-xs text-[#64748B]">
        本週 {weekLabel}（台北時間）· 每週一 00:00 重新開始
      </p>
      <div className="mt-3 space-y-3">
        {state.quests.map((q) => {
          const pct = Math.min(100, Math.round((q.current / Math.max(1, q.target)) * 100));
          return (
            <div key={q.id} className="rounded-xl bg-[#FFF8E1] px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-black">{q.title}</span>
                <span className="shrink-0 text-xs font-bold text-[#64748B]">
                  {q.current}/{q.target} · 獎勵 {q.rewardPoints} 點
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#64748B]">{q.description}</p>
              <span className="mt-2 block h-2 overflow-hidden rounded-full bg-[#FDE68A]">
                <span
                  className={`block h-full rounded-full ${q.done ? "bg-emerald-500" : "bg-[#F59E0B]"}`}
                  style={{ width: `${Math.max(q.done ? 100 : 4, pct)}%` }}
                />
              </span>
              <div className="mt-2 flex items-center justify-end">
                {q.claimed ? (
                  <span className="flex items-center gap-1 text-xs font-black text-emerald-500">
                    <CheckCircle2 className="h-4 w-4" />
                    已領取 +{q.pointsAwarded ?? q.rewardPoints} 點
                  </span>
                ) : q.done ? (
                  <button
                    onClick={() => claim(q.id)}
                    disabled={claiming === q.id}
                    className="flex items-center gap-1 rounded-full bg-[#F59E0B] px-3 py-1.5 text-xs font-black text-white hover:bg-[#D97706] disabled:opacity-50"
                  >
                    <Gift className="h-3.5 w-3.5" />
                    {claiming === q.id ? "領取中…" : "領取獎勵"}
                  </button>
                ) : (
                  <span className="text-xs font-bold text-[#94A3B8]">尚未達成</span>
                )}
              </div>
            </div>
          );
        })}
        {state.quests.length === 0 && (
          <p className="text-sm text-[#64748B]">本週沒有進行中的任務。</p>
        )}
      </div>
      {msg && <p className="mt-2 text-center text-sm font-bold text-[#D97706]">{msg}</p>}
    </div>
  );
}
