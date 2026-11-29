"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Coins,
  Gift,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Sparkles,
  ArrowRight,
  Ticket,
  CalendarCheck,
  Infinity as InfinityIcon,
} from "lucide-react";

interface Tx {
  id: string;
  type: string;
  amount: number;
  balanceAfter: number;
  note: string | null;
  createdAt: string;
}

interface Redemption {
  id: string;
  code: string;
  credits: number;
  redeemedAt: string;
}

export default function CreditsPage() {
  const [balance, setBalance] = useState<number>(0);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [redeemCode, setRedeemCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [redeemResult, setRedeemResult] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = () => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => setBalance(d.user?.balance ?? 0))
      .catch(() => {});

    fetch("/api/jobs")
      .then((r) => r.json())
      .then((d) => {
        const jobs = d.jobs ?? [];
        setTxs(
          jobs.map(
            (j: { id: string; creditsCharged: number; status: string; toolName: string; createdAt: string }) => ({
              id: j.id,
              type: j.status === "failed" ? "refund" : "spend",
              amount: j.status === "failed" ? j.creditsCharged : -j.creditsCharged,
              balanceAfter: 0,
              note: j.toolName,
              createdAt: j.createdAt,
            })
          )
        );
      })
      .catch(() => {});

    fetch("/api/redeem")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.history && setRedemptions(d.history))
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redeemCode.trim()) return;

    setRedeeming(true);
    setRedeemResult(null);

    try {
      const res = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: redeemCode.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (res.ok) {
        setRedeemResult({ type: "success", text: data.message });
        if (data.balance !== undefined) setBalance(data.balance);
        setRedeemCode("");
        loadData();
      } else {
        setRedeemResult({ type: "error", text: data.error || "兌換失敗" });
      }
    } catch {
      setRedeemResult({ type: "error", text: "連線異常，請稍後再試" });
    } finally {
      setRedeeming(false);
    }
  };



  return (
    <div className="space-y-6">
      {/* 永久累積無期限重要承諾橫幅 */}
      <div className="rounded-3xl border-2 border-emerald-300 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-600/20">
              <InfinityIcon className="h-6 w-6" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-emerald-950">點數永久累積，絕無過期期限</h2>
                <span className="rounded-full bg-emerald-200/80 px-2.5 py-0.5 text-[10px] font-black text-emerald-800">
                  官方承諾
                </span>
              </div>
              <p className="mt-1 text-xs font-semibold text-emerald-800/90 leading-relaxed">
                在 FLUXKIT 獲得的所有點數（註冊送點、每日簽到、邀請好友、代碼兌換或購買方案），<b>永不過期、終生有效、累積不歸零</b>！
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-white px-5 py-3 border border-emerald-200 text-right shadow-xs">
            <span className="text-[11px] font-bold text-slate-500">目前帳戶可用餘額</span>
            <p className="text-2xl font-black text-[#0284C7]">{balance} 點</p>
          </div>
        </div>
      </div>

      {/* 代碼兌換卡片 */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0284C7]">
            <Ticket className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-black text-[#0F172A]">使用活動代碼兌換點數</h3>
            <p className="text-xs font-semibold text-[#64748B]">
              輸入官方宣傳活動、節慶特惠或社群專屬代碼，點數即時入帳！
            </p>
          </div>
        </div>

        <form onSubmit={handleRedeem} className="mt-5 max-w-xl space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              required
              value={redeemCode}
              onChange={(e) => setRedeemCode(e.target.value.toUpperCase())}
              placeholder="輸入兌換代碼，例如：XMAS2026、FLUXKIT2026"
              className="flex-1 rounded-2xl border-2 border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 text-sm font-black uppercase text-[#0F172A] outline-none transition focus:border-[#0284C7] focus:bg-white"
            />
            <button
              type="submit"
              disabled={redeeming || !redeemCode.trim()}
              className="btn-shine flex items-center justify-center gap-1.5 rounded-2xl bg-[#0284C7] px-6 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20 disabled:opacity-50"
            >
              {redeeming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gift className="h-4 w-4" />}
              立即兌換
            </button>
          </div>

          <p className="text-[11px] font-semibold text-[#64748B]">
            請輸入管理員或官方活動流通之專屬序號，確認後點擊「立即兌換」。
          </p>

          {redeemResult && (
            <div
              className={`flex items-center gap-2 rounded-2xl p-3 text-xs font-bold border-2 ${
                redeemResult.type === "success"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-red-300 bg-red-50 text-red-900"
              }`}
            >
              {redeemResult.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              )}
              <span>{redeemResult.text}</span>
            </div>
          )}
        </form>
      </div>

      {/* 代碼兌換歷史 */}
      {redemptions.length > 0 && (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="text-base font-black text-[#0F172A] flex items-center gap-2">
            <Gift className="h-4 w-4 text-[#0284C7]" />
            我的禮券代碼兌換紀錄
          </h3>
          <div className="mt-4 divide-y divide-[#F1F5F9]">
            {redemptions.map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <span className="font-black text-[#0F172A] uppercase">【{r.code}】</span>
                  <span className="ml-2 font-bold text-slate-400">
                    {new Date(r.redeemedAt).toLocaleString("zh-TW")}
                  </span>
                </div>
                <span className="font-black text-emerald-600">+{r.credits} 點 (已入帳)</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 點數任務消耗與退款流水 */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-black text-[#0F172A]">任務處理流水明細</h3>
            <p className="mt-0.5 text-xs text-[#64748B] font-medium">
              每項檔案工具成功處理才正式結算扣點；失敗自動全額退款。
            </p>
          </div>
          <Link
            href="/tools"
            className="flex items-center gap-1 text-xs font-black text-[#0284C7] hover:underline"
          >
            前往工作區 <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b-2 border-[#E2E8F0] text-left text-[#475569]">
                <th className="py-2.5 px-3">時間</th>
                <th className="py-2.5 px-3">項目說明</th>
                <th className="py-2.5 px-3">類型</th>
                <th className="py-2.5 px-3 text-right">點數變動</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {txs.map((t) => (
                <tr key={t.id} className="hover:bg-[#F8FAFC]">
                  <td className="py-2.5 px-3 font-semibold text-slate-500">
                    {new Date(t.createdAt).toLocaleString("zh-TW")}
                  </td>
                  <td className="py-2.5 px-3 font-bold text-[#0F172A]">{t.note}</td>
                  <td className="py-2.5 px-3 font-semibold text-slate-600">
                    {t.type === "refund" ? "失敗退款" : "工作消耗"}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-black ${
                      t.amount >= 0 ? "text-emerald-600" : "text-slate-800"
                    }`}
                  >
                    {t.amount > 0 ? `+${t.amount}` : t.amount} 點
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {txs.length === 0 && (
            <p className="p-8 text-center text-xs font-semibold text-[#64748B]">
              尚無任務流水紀錄。去 <Link href="/tools" className="text-[#0284C7] underline">工具中心</Link> 開始體驗吧！
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
