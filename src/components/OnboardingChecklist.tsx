"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, Circle, Gift } from "lucide-react";

interface StepView {
  id: string;
  label: string;
  done: boolean;
}

interface OnboardingState {
  enabled: boolean;
  steps: StepView[];
  allDone: boolean;
  bonusPoints: number;
  bonusClaimed: boolean;
  canClaim: boolean;
}

/**
 * 新手導覽清單（總覽頁）：只有還沒全部完成的用戶才看到。
 * 進度由伺服器端現場驗算（GET /api/onboarding），不是客戶端說了算。
 * 50 點註冊禮早就有了，這裡不另送；只有全部完成後的 bonusPoints（預設 0 = 不送），
 * 管理員在 /admin/features 的 feature_onboarding 改成 > 0 才出現領取按鈕，每人限領一次。
 * 管理員關閉 feature_onboarding 時整個區塊不顯示。
 */
export default function OnboardingChecklist() {
  const [state, setState] = useState<OnboardingState | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch("/api/onboarding")
      .then((r) => r.json())
      .then((d) => {
        if (d.enabled) setState(d);
      })
      .catch(() => {});
  }, []);

  // 全部完成且沒有可領的獎勵時才隱藏；做完步驟、獎勵還沒領時要留著讓用戶領。
  if (!state || !state.enabled || (state.allDone && !state.canClaim)) return null;

  async function claimBonus() {
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "claim" }),
    });
    const d = await res.json();
    if (res.ok) {
      setMsg(`導覽完成獎勵 +${d.points} 點已入帳！`);
      window.dispatchEvent(new CustomEvent("fluxkit:credits-updated"));
      setState((s) => (s ? { ...s, bonusClaimed: true, canClaim: false } : s));
    } else {
      setMsg(d.error ?? "領取失敗");
    }
  }

  const doneCount = state.steps.filter((s) => s.done).length;

  return (
    <div className="mt-6 rounded-3xl border-2 border-[#FDE68A] bg-white p-5">
      <h3 className="font-black">新手導覽</h3>
      <p className="mt-1 text-sm text-[#64748B]">
        完成以下步驟，快速熟悉 FLUXKIT（{doneCount}/{state.steps.length} 已完成）。
      </p>
      <ul className="mt-3 space-y-2">
        {state.steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-sm font-bold">
            {s.done ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" />
            ) : (
              <Circle className="h-5 w-5 shrink-0 text-[#CBD5E1]" />
            )}
            <span className={s.done ? "text-[#64748B] line-through" : ""}>{s.label}</span>
            {s.done && <span className="text-xs font-black text-emerald-500">已完成</span>}
          </li>
        ))}
      </ul>
      {state.canClaim && (
        <button
          onClick={claimBonus}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#F59E0B] py-2.5 text-sm font-black text-white hover:bg-[#D97706]"
        >
          <Gift className="h-4 w-4" />
          領取完成獎勵 +{state.bonusPoints} 點
        </button>
      )}
      {msg && <p className="mt-2 text-center text-sm font-bold text-[#D97706]">{msg}</p>}
    </div>
  );
}
