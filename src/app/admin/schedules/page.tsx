"use client";
import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Loader2,
  Pencil,
  PlusCircle,
  Trash2,
  X,
} from "lucide-react";
import { FESTIVAL_THEMES, type FestivalThemeKey } from "@/lib/festival";
import {
  SCHEDULE_STATUS_LABELS,
  SCHEDULE_TYPE_LABELS,
  formatTaipei,
  scheduleStatus,
  toTaipeiInputValue,
  type ScheduleStatus,
  type ScheduleType,
} from "@/lib/schedules";

interface ScheduleItem {
  id: string;
  type: ScheduleType;
  title: string;
  payload: Record<string, unknown>;
  startAt: string;
  endAt: string;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

interface RedeemCodeOption {
  id: string;
  code: string;
  credits: number;
  isActive: boolean;
}

interface AnnouncementOption {
  id: string;
  title: string;
  isPublished: boolean;
}

const TYPE_ORDER: ScheduleType[] = ["theme", "banner", "gift", "redeem", "announcement"];

function statusBadge(status: ScheduleStatus) {
  const colors: Record<ScheduleStatus, string> = {
    active: "bg-emerald-100 text-emerald-800",
    upcoming: "bg-sky-100 text-sky-800",
    ended: "bg-slate-100 text-slate-500",
    disabled: "bg-amber-100 text-amber-900",
  };
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${colors[status]}`}>
      {SCHEDULE_STATUS_LABELS[status]}
    </span>
  );
}

function payloadSummary(item: ScheduleItem): string {
  const p = item.payload ?? {};
  switch (item.type) {
    case "theme":
      return FESTIVAL_THEMES[(p.themeKey as FestivalThemeKey) ?? "default"]?.name ?? String(p.themeKey ?? "");
    case "banner":
      return String(p.text ?? "");
    case "gift":
      return "禮物領取窗口（內容在節慶禮物頁設定）";
    case "redeem": {
      const featured = p.featured === true ? "（橫幅顯示）" : "";
      return `代碼 ${String(p.codeId ?? "")} ${featured}`.trim();
    }
    case "announcement":
      return `公告 ${String(p.announcementId ?? "")}`;
    default:
      return "";
  }
}

export default function AdminSchedulesPage() {
  const [items, setItems] = useState<ScheduleItem[]>([]);
  const [codes, setCodes] = useState<RedeemCodeOption[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [tableError, setTableError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // 建立／編輯表單（編輯時 editingId 有值，否則為新增）
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formType, setFormType] = useState<ScheduleType>("banner");
  const [formTitle, setFormTitle] = useState("");
  const [formStart, setFormStart] = useState("");
  const [formEnd, setFormEnd] = useState("");
  const [formEnabled, setFormEnabled] = useState(true);
  // 各型別 payload 欄位
  const [formThemeKey, setFormThemeKey] = useState<FestivalThemeKey>("christmas");
  const [formText, setFormText] = useState("");
  const [formBadge, setFormBadge] = useState("");
  const [formActionText, setFormActionText] = useState("");
  const [formActionHref, setFormActionHref] = useState("");
  const [formCodeId, setFormCodeId] = useState("");
  const [formFeatured, setFormFeatured] = useState(false);
  const [formAnnouncementId, setFormAnnouncementId] = useState("");

  const codeName = useMemo(() => {
    const m = new Map(codes.map((c) => [c.id, c.code]));
    return (id: string) => m.get(id) ?? id;
  }, [codes]);
  const announcementTitle = useMemo(() => {
    const m = new Map(announcements.map((a) => [a.id, a.title]));
    return (id: string) => m.get(id) ?? id;
  }, [announcements]);

  const loadData = async () => {
    try {
      const [schedRes, codeRes, annRes] = await Promise.all([
        fetch("/api/admin/schedules"),
        fetch("/api/admin/redeem-codes"),
        fetch("/api/admin/announcements"),
      ]);
      if (schedRes.ok) {
        const d = await schedRes.json();
        setItems(d.schedules || []);
        setTableMissing(Boolean(d.tableMissing));
        setTableError(d.error || "");
      }
      if (codeRes.ok) {
        const d = await codeRes.json();
        setCodes(d.codes || []);
      }
      if (annRes.ok) {
        const d = await annRes.json();
        setAnnouncements(d.announcements || []);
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

  const resetForm = () => {
    setEditingId(null);
    setFormType("banner");
    setFormTitle("");
    setFormStart("");
    setFormEnd("");
    setFormEnabled(true);
    setFormThemeKey("christmas");
    setFormText("");
    setFormBadge("");
    setFormActionText("");
    setFormActionHref("");
    setFormCodeId("");
    setFormFeatured(false);
    setFormAnnouncementId("");
  };

  const openCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const openEdit = (item: ScheduleItem) => {
    setEditingId(item.id);
    setFormType(item.type);
    setFormTitle(item.title);
    setFormStart(toTaipeiInputValue(item.startAt));
    setFormEnd(toTaipeiInputValue(item.endAt));
    setFormEnabled(item.isEnabled);
    const p = item.payload ?? {};
    setFormThemeKey((p.themeKey as FestivalThemeKey) || "christmas");
    setFormText(String(p.text ?? ""));
    setFormBadge(String(p.badge ?? ""));
    setFormActionText(String(p.actionText ?? ""));
    setFormActionHref(String(p.actionHref ?? ""));
    setFormCodeId(String(p.codeId ?? ""));
    setFormFeatured(p.featured === true);
    setFormAnnouncementId(String(p.announcementId ?? ""));
    setShowForm(true);
  };

  const buildPayload = (): Record<string, unknown> | null => {
    switch (formType) {
      case "theme":
        return { themeKey: formThemeKey };
      case "banner":
        if (!formText.trim()) {
          setMessage({ text: "請填寫橫幅文字", type: "error" });
          return null;
        }
        return {
          text: formText.trim(),
          badge: formBadge.trim() || undefined,
          actionText: formActionText.trim() || undefined,
          actionHref: formActionHref.trim() || undefined,
        };
      case "gift":
        return {};
      case "redeem":
        if (!formCodeId) {
          setMessage({ text: "請選擇一個兌換代碼", type: "error" });
          return null;
        }
        return { codeId: formCodeId, featured: formFeatured };
      case "announcement":
        if (!formAnnouncementId) {
          setMessage({ text: "請選擇一則公告", type: "error" });
          return null;
        }
        return { announcementId: formAnnouncementId };
      default:
        return null;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = buildPayload();
    if (!payload) return;
    if (!formStart || !formEnd) {
      setMessage({ text: "請填寫開始與結束時間", type: "error" });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/schedules", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId ?? undefined,
          type: formType,
          title: formTitle.trim(),
          payload,
          startAt: formStart,
          endAt: formEnd,
          isEnabled: formEnabled,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage({ text: editingId ? "排程已更新，時間一到自動生效" : "排程已建立，時間一到自動生效", type: "success" });
        setShowForm(false);
        resetForm();
        loadData();
      } else {
        setMessage({ text: d.error || "儲存失敗", type: "error" });
      }
    } catch {
      setMessage({ text: "連線失敗", type: "error" });
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (item: ScheduleItem) => {
    try {
      const res = await fetch("/api/admin/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, isEnabled: !item.isEnabled }),
      });
      if (res.ok) {
        setMessage({ text: `已${!item.isEnabled ? "啟用" : "停用"}排程：${item.title}`, type: "success" });
        loadData();
      }
    } catch {
      setMessage({ text: "操作失敗", type: "error" });
    }
  };

  const deleteItem = async (item: ScheduleItem) => {
    if (!confirm(`確定要刪除排程「${item.title}」嗎？`)) return;
    try {
      const res = await fetch(`/api/admin/schedules?id=${item.id}`, { method: "DELETE" });
      if (res.ok) {
        setMessage({ text: "已刪除排程", type: "success" });
        loadData();
      }
    } catch {
      setMessage({ text: "刪除失敗", type: "error" });
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#0284C7]" />
      </div>
    );
  }

  const now = new Date();
  const activeItems = items.filter((i) => scheduleStatus(i, now) === "active");
  const sorted = [...items].sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-black text-[#0F172A]">排程管理</h1>
        <p className="mt-1 text-sm font-medium text-[#475569]">
          自己設定活動與時間，時間一到活動自己開始、時間過了自己結束，不用在當下手動開關。
          執行方式是「看時間自動算」：每次載入網站時，系統對照現在時間算出哪些排程正在進行中——沒有背景程式在跑，所以不怕伺服器睡覺。
          所有時間都是台北時間。
        </p>
      </div>

      {message && (
        <div
          className={`flex items-center gap-2 rounded-2xl border-2 p-4 text-sm font-bold ${
            message.type === "success"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : "border-red-300 bg-red-50 text-red-900"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {message.text}
        </div>
      )}

      {tableMissing && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-900">
          排程表尚未建立：{tableError}
        </div>
      )}

      {/* 進行中一覽 */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-black text-[#0F172A]">
          <CalendarClock className="h-5 w-5 text-[#0284C7]" />
          目前進行中（{activeItems.length}）
        </h2>
        {activeItems.length === 0 ? (
          <p className="mt-2 text-sm font-medium text-[#64748B]">現在沒有進行中的排程。</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {activeItems.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F172A]">
                {statusBadge("active")}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-[#475569]">
                  {SCHEDULE_TYPE_LABELS[item.type]}
                </span>
                <span>{item.title}</span>
                <span className="text-xs font-medium text-[#64748B]">
                  至 {formatTaipei(item.endAt)} 結束
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-[#64748B]">
          規則：手動指定的主題永遠優先於主題排程；主題排程優先於內建的節慶自動排程。
          禮物排程建立後，領取開放時間由排程決定（原本的手動開關只在沒有排程時生效）。
          兌換代碼有排程時，只能在窗口內兌換；沒有排程的代碼照原本規則。
        </p>
      </div>

      {/* 建立／編輯表單 */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#F1F5F9] pb-4">
          <div>
            <h2 className="text-lg font-black text-[#0F172A]">
              {editingId ? "編輯排程" : "新增排程"}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-[#64748B]">
              選活動類型、填開始與結束時間（台北時間），儲存後時間一到自動生效。
            </p>
          </div>
          {!showForm && (
            <button
              onClick={openCreate}
              className="flex items-center gap-1.5 rounded-2xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white hover:bg-[#0369A1] shadow-xs"
            >
              <PlusCircle className="h-4 w-4" />
              新增排程
            </button>
          )}
        </div>

        {showForm && (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-black text-[#0F172A]">排程標題</label>
                <input
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="例如：聖誕橫幅、黑五主題"
                  maxLength={60}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-black text-[#0F172A]">活動類型</label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as ScheduleType)}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                >
                  {TYPE_ORDER.map((t) => (
                    <option key={t} value={t}>
                      {SCHEDULE_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-black text-[#0F172A]">開始時間（台北時間）</label>
                <input
                  type="datetime-local"
                  required
                  value={formStart}
                  onChange={(e) => setFormStart(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-black text-[#0F172A]">結束時間（台北時間）</label>
                <input
                  type="datetime-local"
                  required
                  value={formEnd}
                  onChange={(e) => setFormEnd(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>

            {formType === "theme" && (
              <div>
                <label className="mb-1 block text-xs font-black text-[#0F172A]">切換成哪個主題</label>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {Object.values(FESTIVAL_THEMES).map((th) => (
                    <button
                      key={th.key}
                      type="button"
                      onClick={() => setFormThemeKey(th.key)}
                      className={`rounded-2xl border-2 p-3 text-left transition ${
                        formThemeKey === th.key
                          ? "border-[#0284C7] bg-[#F0F9FF] ring-2 ring-[#0284C7]/20"
                          : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1]"
                      }`}
                    >
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${th.badgeBg}`}>{th.tag}</span>
                      <span className="mt-1.5 block text-xs font-black text-[#0F172A]">{th.name}</span>
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] font-medium text-[#64748B]">
                  排程主題只在沒有手動指定時生效；多個主題排程同時進行中時，最晚開始的那個贏。
                  內建的三個節慶自動窗口（萬聖／聖誕／春節）仍在活動管理頁調整。
                </p>
              </div>
            )}

            {formType === "banner" && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-black text-[#0F172A]">橫幅文字（最多 200 字）</label>
                  <textarea
                    required
                    rows={2}
                    maxLength={200}
                    value={formText}
                    onChange={(e) => setFormText(e.target.value)}
                    placeholder="例如：🎄 聖誕限時活動開跑！全站工具 8 折"
                    className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-black text-[#0F172A]">徽章（選填）</label>
                    <input
                      value={formBadge}
                      onChange={(e) => setFormBadge(e.target.value)}
                      placeholder="活動快訊"
                      maxLength={20}
                      className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-black text-[#0F172A]">按鈕文字（選填）</label>
                    <input
                      value={formActionText}
                      onChange={(e) => setFormActionText(e.target.value)}
                      placeholder="查看詳情"
                      maxLength={20}
                      className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-black text-[#0F172A]">按鈕連結（選填，站內）</label>
                    <input
                      value={formActionHref}
                      onChange={(e) => setFormActionHref(e.target.value)}
                      placeholder="/pricing"
                      className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                    />
                  </div>
                </div>
              </div>
            )}

            {formType === "gift" && (
              <p className="rounded-2xl bg-[#F8FAFC] p-4 text-xs font-medium leading-relaxed text-[#475569]">
                禮物內容（兩段話、獎勵）還是在「節慶禮物」頁設定，這裡只排「什麼時候可以領」。
                建立禮物排程後，領取開放時間由排程決定；沒有排程時，沿用節慶禮物頁的手動開關。
              </p>
            )}

            {formType === "redeem" && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-black text-[#0F172A]">兌換代碼</label>
                  <select
                    value={formCodeId}
                    onChange={(e) => setFormCodeId(e.target.value)}
                    className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                  >
                    <option value="">請選擇代碼</option>
                    {codes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code}（+{c.credits} 點{c.isActive ? "" : "・已停用"}）
                      </option>
                    ))}
                  </select>
                  {codes.length === 0 && (
                    <p className="mt-1 text-[11px] font-medium text-[#64748B]">
                      還沒有兌換代碼，請先到「營運活動與送點」建立。
                    </p>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={formFeatured}
                    onChange={(e) => setFormFeatured(e.target.checked)}
                    className="accent-[#0284C7]"
                  />
                  同時設為橫幅限時代碼（窗口內橫幅顯示「限時代碼：XXX」）
                </label>
                <p className="text-[11px] font-medium text-[#64748B]">
                  有排程的代碼只能在窗口內兌換；沒有排程的代碼照原本規則（啟用、未過期、未達上限）。
                </p>
              </div>
            )}

            {formType === "announcement" && (
              <div>
                <label className="mb-1 block text-xs font-black text-[#0F172A]">公告</label>
                <select
                  value={formAnnouncementId}
                  onChange={(e) => setFormAnnouncementId(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                >
                  <option value="">請選擇公告</option>
                  {announcements.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                      {a.isPublished ? "" : "（未發布）"}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] font-medium text-[#64748B]">
                  窗口內這則公告會出現在公告一覽和首頁橫幅輪播；時間過了自動下架。公告內容請先到「公告管理」建立。
                </p>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
              <input
                type="checkbox"
                checked={formEnabled}
                onChange={(e) => setFormEnabled(e.target.checked)}
                className="accent-[#0284C7]"
              />
              啟用此排程（停用等於暫時不跑，不用刪掉）
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-2xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] shadow-xs disabled:opacity-50"
              >
                {saving ? "儲存中…" : editingId ? "儲存修改" : "建立排程"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="flex items-center gap-1 rounded-2xl border-2 border-[#CBD5E1] bg-white px-4 py-2.5 text-xs font-black text-[#334155] hover:border-[#0284C7]"
              >
                <X className="h-3.5 w-3.5" />
                取消
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 排程列表 */}
      <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <h2 className="border-b border-[#F1F5F9] pb-4 text-lg font-black text-[#0F172A]">
          全部排程（{sorted.length}）
        </h2>
        {sorted.length === 0 ? (
          <p className="mt-4 text-sm font-medium text-[#64748B]">
            還沒有排程。按「新增排程」建立第一個：例如聖誕橫幅、黑五主題、禮物開放時間。
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-xs">
              <thead>
                <tr className="border-b-2 border-[#E2E8F0] text-left text-[#475569]">
                  <th className="px-3 py-2.5">標題</th>
                  <th className="px-3 py-2.5">類型</th>
                  <th className="px-3 py-2.5">開始（台北）</th>
                  <th className="px-3 py-2.5">結束（台北）</th>
                  <th className="px-3 py-2.5">狀態</th>
                  <th className="px-3 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {sorted.map((item) => {
                  const status = scheduleStatus(item, now);
                  const summary =
                    item.type === "redeem"
                      ? `代碼 ${codeName(String(item.payload.codeId ?? ""))}${item.payload.featured === true ? "（橫幅顯示）" : ""}`
                      : item.type === "announcement"
                        ? announcementTitle(String(item.payload.announcementId ?? ""))
                        : payloadSummary(item);
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2.5">
                        <span className="font-black text-[#0F172A]">{item.title}</span>
                        <span className="mt-0.5 block max-w-[280px] truncate font-medium text-[#64748B]">
                          {summary}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-bold text-[#334155]">{SCHEDULE_TYPE_LABELS[item.type]}</td>
                      <td className="px-3 py-2.5 font-medium text-[#334155]">{formatTaipei(item.startAt)}</td>
                      <td className="px-3 py-2.5 font-medium text-[#334155]">{formatTaipei(item.endAt)}</td>
                      <td className="px-3 py-2.5">{statusBadge(status)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => toggleEnabled(item)}
                            className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#334155] hover:border-[#0284C7]"
                          >
                            {item.isEnabled ? "停用" : "啟用"}
                          </button>
                          <button
                            onClick={() => openEdit(item)}
                            className="rounded-lg border border-[#CBD5E1] bg-white p-1.5 text-[#334155] hover:border-[#0284C7]"
                            title="編輯"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => deleteItem(item)}
                            className="rounded-lg border border-red-200 p-1.5 text-red-500 hover:bg-red-50"
                            title="刪除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
