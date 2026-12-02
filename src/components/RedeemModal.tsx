"use client";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Gift, X, Sparkles, CheckCircle2, AlertTriangle, Loader2, ArrowRight } from "lucide-react";

export function RedeemModal({
  isOpen,
  onClose,
  initialCode = "",
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialCode?: string;
  onSuccess?: (newBalance: number) => void;
}) {
  // initialCode 只在掛載時吃一次（useState 初始化）。呼叫端（橫幅）在
  // fetch 到限時代碼後才拿到 code，所以橫幅用 key={code} 讓 modal 在
  // code 變化時重新掛載，輸入框才會正確預填 — 不要用 effect 同步，
  // 那會踩 react-hooks/set-state-in-effect。
  const [code, setCode] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;

    setLoading(true);
    setResult(null);

    try {
      const res = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (res.ok) {
        setResult({ type: "success", text: data.message });
        if (onSuccess && data.balance !== undefined) {
          onSuccess(data.balance);
        }
      } else {
        setResult({ type: "error", text: data.error || "兌換失敗" });
      }
    } catch {
      setResult({ type: "error", text: "連線異常，請稍後重試" });
    } finally {
      setLoading(false);
    }
  };



  return (
    <AnimatePresence>
      {isOpen && (
        // 手機版是底部彈出卡片（bottom sheet）：貼齊底部、圓角只在上方、
        // 底部吃安全區（手勢列），可捲動；桌機維持置中卡片。
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          {/* Modal */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ duration: 0.25 }}
            className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-2 border-b-0 border-[#E2E8F0] bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:border-b-2 sm:p-7 sm:pb-7"
          >
            <button
              onClick={onClose}
              className="absolute right-3 top-3 flex min-h-11 min-w-11 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              aria-label="關閉"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-[#0284C7] to-[#00D2FF] text-white shadow-md shadow-cyan-500/25">
                <Gift className="h-6 w-6" />
              </span>
              <div>
                <h3 className="text-xl font-black text-[#0F172A]">代碼兌換點數</h3>
                <p className="text-xs font-bold text-[#64748B]">
                  輸入活動禮券碼，點數立即可用且<b>永久累積無期限</b>
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-black text-[#334155]">
                  請輸入兌換代碼
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="例如：XMAS2026、FLUXKIT2026"
                    className="w-full rounded-2xl border-2 border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-sm font-black tracking-wider text-[#0F172A] uppercase outline-none transition focus:border-[#0284C7] focus:bg-white"
                  />
                  {code && (
                    <button
                      type="button"
                      onClick={() => setCode("")}
                      className="absolute right-2 top-1/2 flex min-h-11 -translate-y-1/2 items-center px-3 text-xs font-bold text-slate-400 hover:text-slate-600"
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>

              <p className="text-[11px] font-semibold text-[#64748B] leading-relaxed">
                提示：請輸入官方活動、社群或管理員私下流通之專屬兌換序號，代碼不分大小寫。
              </p>

              {result && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex items-start gap-2 rounded-2xl p-3 text-xs font-bold border-2 ${
                    result.type === "success"
                      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                      : "border-red-300 bg-red-50 text-red-900"
                  }`}
                >
                  {result.type === "success" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  )}
                  <span>{result.text}</span>
                </motion.div>
              )}

              <button
                type="submit"
                disabled={loading || !code.trim()}
                className="btn-shine flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0284C7] py-3.5 text-sm font-black text-white hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                立即驗證並兌換點數
              </button>
            </form>

            <div className="mt-4 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] p-3 text-center text-[11px] font-bold text-[#0369A1]">
              💎 FLUXKIT 承諾：所有充值、簽到與代碼兌換之點數<b>永久累積無期限</b>，永不歸零！
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
