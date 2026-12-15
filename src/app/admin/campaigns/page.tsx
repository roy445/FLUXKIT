"use client";
import { useEffect, useState } from "react";
import {
  Sparkles,
  Gift,
  CheckCircle2,
  Users,
  Send,
  Loader2,
  Trash2,
  Power,
  PlusCircle,
  Ticket,
  Calendar,
  Layers,
  Palette,
} from "lucide-react";
import {
  FESTIVAL_THEMES,
  defaultFestivalWindows,
  type FestivalScheduleEvent,
  type FestivalScheduleRow,
  type FestivalThemeKey,
} from "@/lib/festival";

interface Campaign {
  id: string;
  slug: string;
  title: string;
  description: string;
  type: string;
  discountPercent: number;
  bonusCredits: number;
  bannerMessage: string | null;
  isActive: boolean;
  createdAt: string;
}

interface RedeemCode {
  id: string;
  code: string;
  credits: number;
  maxUses: number;
  usedCount: number;
  description: string;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export default function AdminCampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // 節慶主題狀態（currentTheme 是手動指定值，"default" 代表沒有手動
  // 指定、跟隨自動排程；effectiveTheme 是訪客實際看到的主題）
  const [currentTheme, setCurrentTheme] = useState<FestivalThemeKey>("default");
  const [switchingTheme, setSwitchingTheme] = useState(false);
  // 主題排程管理
  const [effectiveTheme, setEffectiveTheme] = useState<FestivalThemeKey>("default");
  const [schedule, setSchedule] = useState<FestivalScheduleRow[]>([]);
  const [scheduleEdits, setScheduleEdits] = useState<Record<string, { start: string; end: string }>>({});
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [clearingOverride, setClearingOverride] = useState(false);
  const [nextEvent, setNextEvent] = useState<FestivalScheduleEvent | null>(null);

  // 兌換代碼列表
  const [redeemCodes, setRedeemCodes] = useState<RedeemCode[]>([]);
  const [featuredCodeId, setFeaturedCodeId] = useState<string | null>(null);
  const [showCreateCode, setShowCreateCode] = useState(false);
  const [newCodeName, setNewCodeName] = useState("");
  const [newCodeCredits, setNewCodeCredits] = useState(100);
  const [newCodeMaxUses, setNewCodeMaxUses] = useState(0);
  const [newCodeDesc, setNewCodeDesc] = useState("");

  // 批量發送點數表單
  const [grantAmount, setGrantAmount] = useState<number>(100);
  const [grantNote, setGrantNote] = useState("全站營運回饋送點數");
  const [grantTitle, setGrantTitle] = useState("🎁 系統送點數通知");
  const [grantContent, setGrantContent] = useState("感謝您支持 FLUXKIT！系統已為您充值點數，永久有效累積無期限，立即體驗全能檔案工作室。");
  const [granting, setGranting] = useState(false);

  // 新增活動表單
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newType, setNewType] = useState("free_trial");
  const [newDiscount, setNewDiscount] = useState(0);
  const [newBanner, setNewBanner] = useState("");

  const loadData = async () => {
    try {
      const [campRes, festRes, codeRes] = await Promise.all([
        fetch("/api/admin/campaigns"),
        fetch("/api/festival"),
        fetch("/api/admin/redeem-codes"),
      ]);

      if (campRes.ok) {
        const d = await campRes.json();
        setCampaigns(d.campaigns || []);
        setTotalUsers(d.totalUsers || 0);
      }
      if (festRes.ok) {
        const d = await festRes.json();
        setCurrentTheme(d.currentTheme || "default");
        setEffectiveTheme(d.effectiveTheme || d.currentTheme || "default");
        const rows: FestivalScheduleRow[] = d.schedule || [];
        setSchedule(rows);
        setNextEvent(d.nextEvent ?? null);
        const edits: Record<string, { start: string; end: string }> = {};
        for (const r of rows) edits[r.key] = { start: r.start, end: r.end };
        setScheduleEdits(edits);
      }
      if (codeRes.ok) {
        const d = await codeRes.json();
        setRedeemCodes(d.codes || []);
        setFeaturedCodeId(d.featuredCodeId ?? null);
      }
    } catch {
      setMessage({ text: "載入資料失敗", type: "error" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // 切換節慶主題
  const handleSwitchTheme = async (themeKey: FestivalThemeKey) => {
    setSwitchingTheme(true);
    setMessage(null);
    try {
      const res = await fetch("/api/festival", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: themeKey }),
      });
      const d = await res.json();
      if (res.ok) {
        setCurrentTheme(themeKey);
        setMessage({ text: d.message, type: "success" });
      } else {
        setMessage({ text: d.error || "切換主題失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "切換主題連線失敗", type: "error" });
    } finally {
      setSwitchingTheme(false);
    }
  };

  // 儲存排程：只把「跟預設窗口不同」的節慶寫進覆寫；跟預設相同就不寫
  //（等於恢復預設）。全部跟預設相同時傳空物件，就是清除全部覆寫。
  const handleSaveSchedule = async () => {
    const overrides: Record<string, { start: string; end: string }> = {};
    for (const row of schedule) {
      const edit = scheduleEdits[row.key];
      if (!edit) continue;
      if (!edit.start || !edit.end) {
        setMessage({ text: `請填寫${row.shortName}的開始與結束日期`, type: "error" });
        return;
      }
      if (edit.start > edit.end) {
        setMessage({ text: `${row.shortName}的開始日不可晚於結束日`, type: "error" });
        return;
      }
      const year = Number(edit.start.slice(0, 4));
      const defaults = defaultFestivalWindows(year).find((w) => w.key === row.key);
      if (!defaults || defaults.start !== edit.start || defaults.end !== edit.end) {
        overrides[row.key] = { start: edit.start, end: edit.end };
      }
    }
    setSavingSchedule(true);
    setMessage(null);
    try {
      const res = await fetch("/api/festival", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleOverrides: overrides }),
      });
      const d = await res.json();
      if (res.ok) {
        setMessage({ text: d.message, type: "success" });
        loadData();
      } else {
        setMessage({ text: d.error || "儲存排程失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "儲存排程連線失敗", type: "error" });
    } finally {
      setSavingSchedule(false);
    }
  };

  // 單列恢復預設：只清掉該列的覆寫（其他列維持現狀），立刻儲存。
  const handleRestoreRowDefault = async (row: FestivalScheduleRow) => {
    const overrides: Record<string, { start: string; end: string }> = {};
    for (const r of schedule) {
      if (r.key === row.key) continue;
      if (r.isOverridden) overrides[r.key] = { start: r.start, end: r.end };
    }
    setSavingSchedule(true);
    setMessage(null);
    try {
      const res = await fetch("/api/festival", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleOverrides: overrides }),
      });
      const d = await res.json();
      if (res.ok) {
        setMessage({ text: `${row.shortName}已恢復預設窗口`, type: "success" });
        loadData();
      } else {
        setMessage({ text: d.error || "恢復預設失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "連線失敗", type: "error" });
    } finally {
      setSavingSchedule(false);
    }
  };

  // 恢復自動排程：清掉手動指定，之後完全跟日期排程走。
  const handleClearOverride = async () => {
    setClearingOverride(true);
    setMessage(null);
    try {
      const res = await fetch("/api/festival", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearOverride: true }),
      });
      const d = await res.json();
      if (res.ok) {
        setMessage({ text: d.message, type: "success" });
        loadData();
      } else {
        setMessage({ text: d.error || "恢復自動排程失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "連線失敗", type: "error" });
    } finally {
      setClearingOverride(false);
    }
  };

  // 切換啟用/關閉活動
  const toggleCampaign = async (c: Campaign) => {
    try {
      const res = await fetch("/api/admin/campaigns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: c.id,
          isActive: !c.isActive,
        }),
      });
      if (res.ok) {
        setMessage({
          text: `已${!c.isActive ? "開啟" : "關閉"}活動：${c.title}`,
          type: "success",
        });
        loadData();
      }
    } catch {
      setMessage({ text: "操作失敗", type: "error" });
    }
  };

  // 刪除活動
  const deleteCampaign = async (id: string) => {
    if (!confirm("確定要刪除此活動嗎？")) return;
    try {
      const res = await fetch(`/api/admin/campaigns?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setMessage({ text: "已刪除活動", type: "success" });
        loadData();
      }
    } catch {
      setMessage({ text: "刪除失敗", type: "error" });
    }
  };

  // 切換兌換代碼啟用
  const toggleCode = async (code: RedeemCode) => {
    try {
      const res = await fetch("/api/admin/redeem-codes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: code.id,
          isActive: !code.isActive,
        }),
      });
      if (res.ok) {
        setMessage({ text: `代碼【${code.code}】狀態已更新`, type: "success" });
        loadData();
      }
    } catch {
      setMessage({ text: "更新失敗", type: "error" });
    }
  };

  // 設為 / 取消「橫幅限時代碼」：全站同時只有一個。設為顯示後，首頁
  // 公告橫幅會顯示「限時代碼：XXX，趕緊把握機會輸入來領取禮物」。
  const featureCode = async (code: RedeemCode, featured: boolean) => {
    try {
      const res = await fetch("/api/admin/redeem-codes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: code.id, featured }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage({
          text: featured
            ? `代碼【${code.code}】已設為橫幅限時代碼，公告橫幅會顯示它`
            : `已取消代碼【${code.code}】的橫幅限時代碼顯示`,
          type: "success",
        });
        loadData();
      } else {
        setMessage({ text: d.error || "設定失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "連線異常", type: "error" });
    }
  };

  // 刪除兌換代碼
  const deleteCode = async (id: string) => {
    if (!confirm("確定要刪除此兌換代碼嗎？")) return;
    try {
      const res = await fetch(`/api/admin/redeem-codes?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setMessage({ text: "已刪除兌換代碼", type: "success" });
        loadData();
      }
    } catch {
      setMessage({ text: "刪除失敗", type: "error" });
    }
  };

  // 建立新兌換代碼
  const handleCreateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/admin/redeem-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: newCodeName.trim().toUpperCase(),
          credits: newCodeCredits,
          maxUses: newCodeMaxUses,
          description: newCodeDesc,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setMessage({ text: `成功建立兌換代碼【${newCodeName.toUpperCase()}】！`, type: "success" });
        setShowCreateCode(false);
        setNewCodeName("");
        setNewCodeCredits(100);
        setNewCodeMaxUses(0);
        setNewCodeDesc("");
        loadData();
      } else {
        setMessage({ text: d.error || "建立失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "連線異常", type: "error" });
    }
  };

  // 全站批量派送點數
  const handleGrantAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !confirm(
        `確定要向全體 ${totalUsers} 位註冊會員每人發放 ${grantAmount} 點嗎？點數永久有效累積無期限，系統將產生正式流水與通知。`
      )
    ) {
      return;
    }

    setGranting(true);
    setMessage(null);

    try {
      const res = await fetch("/api/admin/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grant_all",
          amount: grantAmount,
          note: grantNote,
          notifyTitle: grantTitle,
          notifyContent: grantContent,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setMessage({ text: d.message, type: "success" });
      } else {
        setMessage({ text: d.error || "發放失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "發放連線錯誤", type: "error" });
    } finally {
      setGranting(false);
    }
  };

  // 建立新活動
  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/admin/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: newSlug,
          title: newTitle,
          description: newDesc,
          type: newType,
          discountPercent: newDiscount,
          bannerMessage: newBanner,
          isActive: false,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        setMessage({ text: "成功建立新活動！", type: "success" });
        setShowCreate(false);
        setNewTitle("");
        setNewSlug("");
        setNewDesc("");
        setNewBanner("");
        loadData();
      } else {
        setMessage({ text: d.error || "建立失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "連線異常", type: "error" });
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#0284C7]" />
      </div>
    );
  }

  const themeList = Object.values(FESTIVAL_THEMES);
  // 今天（本地日期），排程狀態「進行中／即將開始／已結束」用。
  const todayISO = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-black text-[#0F172A]">營運活動、節慶主題與代碼管理</h1>
        <p className="mt-1 text-sm text-[#475569] font-medium">
          一鍵切換全站節慶主題（聖誕飄雪/新春拜年/萬聖/黑五/雙11/雙10/跨年）、代碼兌換發放、免費試用與全體送點。
        </p>
      </div>

      {message && (
        <div
          className={`rounded-2xl p-4 text-sm font-bold flex items-center gap-2 border-2 ${
            message.type === "success"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : "border-red-300 bg-red-50 text-red-900"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {message.text}
        </div>
      )}

      {/* 區塊 1: 大節慶主題一鍵切換器 */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] pb-4">
          <div>
            <h2 className="text-lg font-black text-[#0F172A] flex items-center gap-2">
              <Palette className="h-5 w-5 text-[#0284C7]" />
              全站大節慶主題一鍵切換
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] font-medium">
              點擊立即套用至全站（包含飄雪動畫、節慶裝飾、大特惠橫幅與專屬禮券碼）。
              手動切換會立即生效並覆蓋自動排程；想回到自動排程，請到下方「主題排程管理」按「恢復自動排程」。
            </p>
          </div>
          <div className="rounded-full bg-[#E0F2FE] px-3.5 py-1 text-xs font-black text-[#0284C7]">
            目前生效：{FESTIVAL_THEMES[effectiveTheme]?.name || "標準版"}
            {currentTheme !== "default" ? "（手動指定）" : "（自動排程）"}
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {themeList.map((th) => {
            const isEffective = effectiveTheme === th.key;
            const isManual = currentTheme === th.key && currentTheme !== "default";
            const isAutoFollowing = th.key === "default" && currentTheme === "default";
            const disabled = switchingTheme || clearingOverride || isManual || isAutoFollowing;
            return (
              <div
                key={th.key}
                className={`relative flex flex-col justify-between rounded-2xl border-2 p-4 transition-all ${
                  isEffective
                    ? "border-[#0284C7] bg-[#F0F9FF] shadow-md ring-2 ring-[#0284C7]/20"
                    : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${th.badgeBg}`}>
                      {th.tag}
                    </span>
                    {isEffective && (
                      <span className="flex items-center gap-1 text-[10px] font-black text-emerald-600">
                        <CheckCircle2 className="h-3.5 w-3.5" /> 生效中{isManual ? "（手動）" : "（自動）"}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 text-sm font-black text-[#0F172A]">{th.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569] font-medium line-clamp-2">
                    {th.subtitle}
                  </p>
                  <p className="mt-2 text-[11px] font-bold text-[#0284C7]">
                    預設代碼：【{th.promoCode}】(+{th.promoCredits}點)
                  </p>
                </div>

                <button
                  onClick={() =>
                    th.key === "default" && currentTheme !== "default"
                      ? handleClearOverride()
                      : handleSwitchTheme(th.key)
                  }
                  disabled={disabled}
                  className={`mt-4 w-full rounded-xl py-2 text-xs font-black transition ${
                    isManual || isAutoFollowing
                      ? "bg-[#0284C7] text-white shadow-xs cursor-default"
                      : "border-2 border-[#CBD5E1] bg-white text-[#334155] hover:border-[#0284C7] hover:text-[#0284C7]"
                  }`}
                >
                  {isManual
                    ? "✓ 目前正在套用"
                    : isAutoFollowing
                      ? "✓ 已跟隨自動排程"
                      : th.key === "default"
                        ? "恢復自動排程"
                        : "立即切換為此主題"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 區塊 1b: 主題排程管理（自動排程的日期窗口） */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] pb-4">
          <div>
            <h2 className="text-lg font-black text-[#0F172A] flex items-center gap-2">
              <Calendar className="h-5 w-5 text-[#0284C7]" />
              主題排程管理
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] font-medium">
              沒有手動指定時，全站主題依下面的日期自動切換。改開始／結束日期可以延長或縮短節慶期間，儲存後立即生效；手動指定的主題優先於排程。
            </p>
          </div>
          {currentTheme !== "default" && (
            <button
              onClick={handleClearOverride}
              disabled={clearingOverride || switchingTheme}
              className="rounded-2xl border-2 border-[#0284C7] bg-white px-4 py-2 text-xs font-black text-[#0284C7] hover:bg-[#F0F9FF] disabled:opacity-50"
            >
              {clearingOverride ? "恢復中…" : "恢復自動排程"}
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-xs font-bold text-[#334155]">
          <span>
            手動指定：{currentTheme !== "default" ? FESTIVAL_THEMES[currentTheme]?.name : "無（跟隨自動排程）"}
          </span>
          <span>
            下一個排程：
            {nextEvent
              ? `${FESTIVAL_THEMES[nextEvent.key]?.name}將於 ${nextEvent.date} ${nextEvent.kind === "start" ? "開始" : "結束"}`
              : "目前排程內無下一事件"}
          </span>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-xs">
            <thead>
              <tr className="border-b-2 border-[#E2E8F0] text-left text-[#475569]">
                <th className="py-2.5 px-3">節慶主題</th>
                <th className="py-2.5 px-3">開始日期</th>
                <th className="py-2.5 px-3">結束日期</th>
                <th className="py-2.5 px-3">狀態</th>
                <th className="py-2.5 px-3">排程</th>
                <th className="py-2.5 px-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {schedule.map((row) => {
                const edit = scheduleEdits[row.key] || { start: row.start, end: row.end };
                const status = row.isActive ? "進行中" : row.end < todayISO ? "已結束" : "即將開始";
                return (
                  <tr key={row.key} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 px-3 font-black text-[#0F172A]">
                      {row.name}
                      {effectiveTheme === row.key && (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">生效中</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="date"
                        value={edit.start}
                        onChange={(e) =>
                          setScheduleEdits((prev) => ({ ...prev, [row.key]: { ...edit, start: e.target.value } }))
                        }
                        className="rounded-xl border-2 border-[#CBD5E1] bg-white px-2 py-1.5 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="date"
                        value={edit.end}
                        onChange={(e) =>
                          setScheduleEdits((prev) => ({ ...prev, [row.key]: { ...edit, end: e.target.value } }))
                        }
                        className="rounded-xl border-2 border-[#CBD5E1] bg-white px-2 py-1.5 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          row.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      {row.isOverridden ? (
                        <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">已自訂</span>
                      ) : (
                        <span className="font-medium text-[#94A3B8]">預設</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {row.isOverridden && (
                        <button
                          onClick={() => handleRestoreRowDefault(row)}
                          disabled={savingSchedule}
                          className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#334155] hover:border-[#0284C7] disabled:opacity-50"
                        >
                          恢復預設
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            onClick={handleSaveSchedule}
            disabled={savingSchedule}
            className="rounded-2xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] shadow-xs disabled:opacity-50"
          >
            {savingSchedule ? "儲存中…" : "儲存排程"}
          </button>
          <p className="text-[11px] leading-relaxed text-[#64748B] font-medium">
            「標準版」代表跟隨自動排程，不會強制關閉節慶主題；節慶期間若想顯示標準版，可把該節慶的結束日改到今天之前。
          </p>
        </div>
      </div>

      {/* 區塊 2: 兌換代碼管理 (Redeem Codes Manager) */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#F1F5F9] pb-4">
          <div>
            <h2 className="text-lg font-black text-[#0F172A] flex items-center gap-2">
              <Ticket className="h-5 w-5 text-[#0284C7]" />
              活動禮券 / 兌換代碼管理
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] font-medium">
              建立宣傳禮券代碼供會員於前台直接兌換點數，點數永久有效累積無期限。
              把某個代碼設為「橫幅限時代碼」後，首頁公告橫幅會顯示「限時代碼：XXX，趕緊把握機會輸入來領取禮物」，全站同時只顯示一個。
            </p>
          </div>
          <button
            onClick={() => setShowCreateCode(!showCreateCode)}
            className="flex items-center gap-1.5 rounded-2xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white hover:bg-[#0369A1] shadow-xs"
          >
            <PlusCircle className="h-4 w-4" />
            {showCreateCode ? "取消" : "新增兌換代碼"}
          </button>
        </div>

        {/* 建立新代碼表單 */}
        {showCreateCode && (
          <form onSubmit={handleCreateCode} className="mt-4 rounded-2xl border-2 border-[#0284C7] bg-[#F8FAFC] p-4 space-y-3">
            <h4 className="text-xs font-black text-[#0F172A]">新增專屬兌換代碼</h4>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#334155]">代碼 (英數大寫)</label>
                <input
                  required
                  value={newCodeName}
                  onChange={(e) => setNewCodeName(e.target.value.toUpperCase())}
                  placeholder="NEWGIFT100"
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-black uppercase text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#334155]">贈送點數</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  required
                  value={newCodeCredits}
                  onChange={(e) => setNewCodeCredits(Number(e.target.value))}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#334155]">使用次數上限 (0=無上限)</label>
                <input
                  type="number"
                  min={0}
                  value={newCodeMaxUses}
                  onChange={(e) => setNewCodeMaxUses(Number(e.target.value))}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-[#334155]">備註說明</label>
              <input
                value={newCodeDesc}
                onChange={(e) => setNewCodeDesc(e.target.value)}
                placeholder="例如：YouTube 頻道宣傳專屬禮包 (100點)"
                className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
              />
            </div>
            <button type="submit" className="rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white hover:bg-[#0369A1]">
              確認新增此代碼
            </button>
          </form>
        )}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b-2 border-[#E2E8F0] text-left text-[#475569]">
                <th className="py-2.5 px-3">代碼 (CODE)</th>
                <th className="py-2.5 px-3">贈送點數</th>
                <th className="py-2.5 px-3">使用狀況</th>
                <th className="py-2.5 px-3">說明</th>
                <th className="py-2.5 px-3">狀態</th>
                <th className="py-2.5 px-3">橫幅限時代碼</th>
                <th className="py-2.5 px-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {redeemCodes.map((rc) => (
                <tr key={rc.id} className="hover:bg-[#F8FAFC]">
                  <td className="py-2.5 px-3 font-black text-[#0F172A] font-mono tracking-wider">
                    {rc.code}
                  </td>
                  <td className="py-2.5 px-3 font-bold text-[#0284C7]">+{rc.credits} 點</td>
                  <td className="py-2.5 px-3 font-semibold text-[#475569]">
                    已兌換 {rc.usedCount} 次 {rc.maxUses > 0 ? `/ 上限 ${rc.maxUses}` : "(無上限)"}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-[#64748B]">{rc.description}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        rc.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {rc.isActive ? "使用中" : "已停用"}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    {featuredCodeId === rc.id ? (
                      <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        橫幅顯示中
                      </span>
                    ) : (
                      <button
                        onClick={() => featureCode(rc, true)}
                        disabled={!rc.isActive}
                        title={rc.isActive ? "設為橫幅限時代碼" : "請先啟用此代碼"}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                      >
                        設為橫幅限時代碼
                      </button>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right space-x-1">
                    {featuredCodeId === rc.id && (
                      <button
                        onClick={() => featureCode(rc, false)}
                        className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#334155] hover:border-[#0284C7]"
                      >
                        取消橫幅顯示
                      </button>
                    )}
                    <button
                      onClick={() => toggleCode(rc)}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#334155] hover:border-[#0284C7]"
                    >
                      {rc.isActive ? "停用" : "啟用"}
                    </button>
                    <button
                      onClick={() => deleteCode(rc.id)}
                      className="rounded-lg border border-red-200 p-1 text-red-500 hover:bg-red-50"
                      title="刪除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 區塊 3: 營運活動列表與開關 (免費試用 / 折扣) */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#F1F5F9] pb-4">
          <div>
            <h2 className="text-lg font-black text-[#0F172A] flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#0284C7]" />
              全站免費試用與折扣特惠
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] font-medium">
              開啟「全站免費試用」時，全站 100 個工具全部免扣除點數 (0 點)！
            </p>
          </div>
          <button
            onClick={() => setShowCreate(!showCreate)}
            className="flex items-center gap-1.5 rounded-2xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white hover:bg-[#0369A1] shadow-xs"
          >
            <PlusCircle className="h-4 w-4" />
            {showCreate ? "取消" : "新增自訂活動"}
          </button>
        </div>

        {/* 新增活動面板 */}
        {showCreate && (
          <form onSubmit={handleCreateCampaign} className="mt-4 rounded-2xl border-2 border-[#0284C7] bg-[#F8FAFC] p-4 space-y-3">
            <h4 className="text-xs font-black text-[#0F172A]">新增自訂營運活動</h4>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#334155]">代碼 (Slug)</label>
                <input
                  required
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  placeholder="special-event"
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#334155]">活動名稱</label>
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="夏日狂歡免費體驗日"
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#334155]">活動類型</label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                >
                  <option value="free_trial">全站功能免費試用 (0 點)</option>
                  <option value="discount">點數折扣特惠 (%)</option>
                  <option value="banner">公告宣傳橫幅</option>
                </select>
              </div>
            </div>
            {newType === "discount" && (
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#334155]">折扣比例 (% 折扣，例如 50 代表半價)</label>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={newDiscount}
                  onChange={(e) => setNewDiscount(Number(e.target.value))}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-[11px] font-bold text-[#334155]">宣傳橫幅文字</label>
              <input
                value={newBanner}
                onChange={(e) => setNewBanner(e.target.value)}
                placeholder="🎉【限定好康】活動進行中！"
                className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
              />
            </div>
            <button type="submit" className="rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white hover:bg-[#0369A1]">
              確認建立活動
            </button>
          </form>
        )}

        <div className="mt-5 space-y-3">
          {campaigns.map((c) => (
            <div
              key={c.id}
              className={`rounded-2xl border-2 p-4 transition-all flex flex-wrap items-center justify-between gap-4 ${
                c.isActive ? "border-[#0284C7] bg-[#F0F9FF]" : "border-[#E2E8F0] bg-white"
              }`}
            >
              <div className="min-w-0 max-w-xl">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black ${
                      c.type === "free_trial"
                        ? "bg-emerald-100 text-emerald-800"
                        : c.type === "discount"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-blue-100 text-blue-800"
                    }`}
                  >
                    {c.type === "free_trial"
                      ? "全站免費試用"
                      : c.type === "discount"
                      ? `${100 - c.discountPercent} 折特惠`
                      : "公告橫幅"}
                  </span>
                  <h3 className="font-black text-[#0F172A] text-sm">{c.title}</h3>
                </div>
                <p className="mt-1 text-xs text-[#334155] font-medium leading-relaxed">
                  {c.description}
                </p>
                {c.bannerMessage && (
                  <p className="mt-1 text-xs text-[#0284C7] font-bold">橫幅：{c.bannerMessage}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => toggleCampaign(c)}
                  className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-black transition ${
                    c.isActive
                      ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs"
                      : "border-2 border-[#CBD5E1] bg-white text-[#475569] hover:border-[#0284C7] hover:text-[#0284C7]"
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {c.isActive ? "已啟動 (點擊關閉)" : "已停用 (點擊啟動)"}
                </button>
                <button
                  onClick={() => deleteCampaign(c.id)}
                  className="rounded-xl border border-red-200 p-2 text-red-500 hover:bg-red-50"
                  title="刪除"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 區塊 4: 全體會員批量贈送點數 */}
      <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Gift className="h-6 w-6 text-[#0284C7]" />
          <div>
            <h2 className="text-lg font-black text-[#0F172A]">全體會員批量派送點數</h2>
            <p className="text-xs text-[#475569] font-medium">
              目前全平台共有 <b className="text-[#0284C7]">{totalUsers}</b> 位註冊會員。填寫額度後一鍵批量入帳並寄發站內通知！
            </p>
          </div>
        </div>

        <form onSubmit={handleGrantAll} className="mt-6 space-y-4 max-w-2xl">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-black text-[#0F172A]">每人贈送點數</label>
              <input
                type="number"
                min={1}
                max={10000}
                required
                value={grantAmount}
                onChange={(e) => setGrantAmount(Number(e.target.value))}
                className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-black text-[#0F172A]">錢包流水備註</label>
              <input
                required
                value={grantNote}
                onChange={(e) => setGrantNote(e.target.value)}
                className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-black text-[#0F172A]">站內通知標題</label>
            <input
              required
              value={grantTitle}
              onChange={(e) => setGrantTitle(e.target.value)}
              className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-black text-[#0F172A]">站內通知內容</label>
            <textarea
              required
              rows={2}
              value={grantContent}
              onChange={(e) => setGrantContent(e.target.value)}
              className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
            />
          </div>

          <button
            type="submit"
            disabled={granting || totalUsers === 0}
            className="btn-shine flex items-center gap-2 rounded-2xl bg-[#0284C7] px-6 py-3 text-sm font-black text-white hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20 disabled:opacity-50"
          >
            {granting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            向全體 {totalUsers} 位會員每人發放 {grantAmount} 點（點數永久有效累積無期限）
          </button>
        </form>
      </div>
    </div>
  );
}
