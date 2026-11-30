"use client";
import { useEffect, useState } from "react";
import {
  Wrench,
  Sparkles,
  Bot,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Search,
  Filter,
  BarChart3,
  Sliders,
  ShieldCheck,
  Server,
} from "lucide-react";

interface Tool {
  id: string;
  name: string;
  category: string;
  description: string;
  creditCost: number;
  isEnabled: boolean;
  isMaintenance: boolean;
  isAi: boolean;
  aiModel: string | null;
  maxFileSizeMb: number;
}

interface ToolStat {
  toolId: string;
  totalCalls: number;
  totalCredits: number;
  completedCalls: number;
  failedCalls: number;
}

interface AiSummary {
  totalAiTools: number;
  aiTotalCalls: number;
  aiTotalCredits: number;
}

export default function AdminToolsPage() {
  const [tools, setTools] = useState<Tool[]>([]);
  const [statsMap, setStatsMap] = useState<Record<string, ToolStat>>({});
  const [aiSummary, setAiSummary] = useState<AiSummary>({ totalAiTools: 0, aiTotalCalls: 0, aiTotalCredits: 0 });
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // 搜尋與篩選
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [aiOnly, setAiOnly] = useState(false);

  const loadData = async () => {
    try {
      const res = await fetch("/api/admin/tools");
      const d = await res.json();
      if (res.ok) {
        setTools(d.tools || []);
        setStatsMap(d.statsMap || {});
        setAiSummary(d.aiSummary || { totalAiTools: 0, aiTotalCalls: 0, aiTotalCredits: 0 });
      }
    } catch {
      setMsg({ text: "載入資料失敗", type: "error" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const saveTool = async (t: Tool) => {
    setSavingId(t.id);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/tools", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(t),
      });
      if (res.ok) {
        setMsg({ text: `已成功儲存【${t.name}】之設定！`, type: "success" });
        loadData();
      } else {
        setMsg({ text: "儲存失敗", type: "error" });
      }
    } catch {
      setMsg({ text: "連線異常", type: "error" });
    } finally {
      setSavingId(null);
    }
  };

  const updateField = (id: string, field: keyof Tool, value: unknown) => {
    setTools((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const filteredTools = tools.filter((t) => {
    const matchSearch =
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.id.toLowerCase().includes(search.toLowerCase()) ||
      t.description.toLowerCase().includes(search.toLowerCase());
    const matchCategory = categoryFilter === "all" || t.category === categoryFilter;
    const matchAi = !aiOnly || t.isAi;
    return matchSearch && matchCategory && matchAi;
  });

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#0284C7]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-[#0F172A]">工具設定與 AI 用量總控中心</h1>
        <p className="mt-1 text-sm text-[#475569] font-medium">
          管控全站所有工具的啟用/維護狀態、點數收費、單檔容量限制，並監控與配置哪些工具採用 AI 運算模型及累計使用量。
        </p>
      </div>

      {msg && (
        <div
          className={`flex items-center gap-2 rounded-2xl p-4 text-xs font-bold border-2 ${
            msg.type === "success"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : "border-red-300 bg-red-50 text-red-900"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{msg.text}</span>
        </div>
      )}

      {/* AI 用量與運算狀態總覽指標 */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-3xl border-2 border-purple-200 bg-gradient-to-br from-purple-50 to-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-purple-900">AI 運算核心功能</span>
            <Bot className="h-5 w-5 text-purple-600" />
          </div>
          <p className="mt-3 text-3xl font-black text-purple-950">{aiSummary.totalAiTools} 項</p>
          <p className="mt-1 text-[11px] font-bold text-purple-700">
            包含 4K超解析度、擴散式修復、智慧摳圖與神經網絡 OCR
          </p>
        </div>

        <div className="rounded-3xl border-2 border-[#BAE6FD] bg-gradient-to-br from-[#F0F9FF] to-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-[#0369A1]">AI 總調用執行次數</span>
            <Activity className="h-5 w-5 text-[#0284C7]" />
          </div>
          <p className="mt-3 text-3xl font-black text-[#0F172A]">{aiSummary.aiTotalCalls} 次</p>
          <p className="mt-1 text-[11px] font-bold text-[#64748B]">全平台會員調用 AI 工具總次數</p>
        </div>

        <div className="rounded-3xl border-2 border-amber-200 bg-gradient-to-br from-amber-50 to-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-amber-900">AI 任務累計點數消耗</span>
            <Sparkles className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-3 text-3xl font-black text-amber-950">{aiSummary.aiTotalCredits} 點</p>
          <p className="mt-1 text-[11px] font-bold text-amber-700">AI 相關任務實收總點數</p>
        </div>
      </div>

      {/* 搜尋、分類與 AI 篩選列 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center justify-between rounded-3xl border-2 border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜尋工具名稱、ID 或描述…"
            className="w-full rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] py-2 pl-9 pr-3 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7] focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
          >
            <option value="all">所有分類 ({tools.length})</option>
            <option value="image">圖片工具</option>
            <option value="video">影片工具</option>
            <option value="pdf">PDF 工具</option>
            <option value="audio">音訊工具</option>
            <option value="document">文件工具</option>
            <option value="converter">格式轉換</option>
            <option value="file">檔案工具</option>
          </select>

          <button
            onClick={() => setAiOnly(!aiOnly)}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition ${
              aiOnly
                ? "bg-purple-600 text-white shadow-xs"
                : "border border-purple-300 bg-purple-50 text-purple-900 hover:bg-purple-100"
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            僅顯示 AI 工具 ({tools.filter((t) => t.isAi).length})
          </button>
        </div>
      </div>

      {/* 工具列表清單 */}
      <div className="space-y-4">
        {filteredTools.map((t) => {
          const stats = statsMap[t.id] || { totalCalls: 0, totalCredits: 0, completedCalls: 0, failedCalls: 0 };
          const isSaving = savingId === t.id;

          return (
            <div
              key={t.id}
              className={`rounded-3xl border-2 p-5 transition-all shadow-sm ${
                t.isAi
                  ? "border-purple-200 bg-gradient-to-r from-purple-50/40 via-white to-white"
                  : "border-[#E2E8F0] bg-white"
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* 左側：基本資訊與 AI 標籤 */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-[10px] font-black text-[#0284C7]">
                      {t.category.toUpperCase()}
                    </span>
                    <h3 className="text-base font-black text-[#0F172A]">{t.name}</h3>
                    <span className="text-xs font-mono text-slate-400">({t.id})</span>

                    {t.isAi ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-purple-600 text-white px-2.5 py-0.5 text-[10px] font-black shadow-xs">
                        <Bot className="h-3 w-3" />
                        AI 功能模組
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 text-slate-600 px-2 py-0.5 text-[10px] font-semibold">
                        標準演算法
                      </span>
                    )}

                    {!t.isEnabled && (
                      <span className="rounded-full bg-red-100 text-red-700 px-2 py-0.5 text-[10px] font-black">
                        已停用
                      </span>
                    )}
                    {t.isMaintenance && (
                      <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-black">
                        維護中
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-xs text-[#475569] font-medium leading-relaxed">
                    {t.description}
                  </p>

                  {/* 實際統計指標 */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500">
                    <span>
                      累計執行：<b className="text-[#0F172A]">{stats.totalCalls}</b> 次
                    </span>
                    <span>
                      成功率：<b className="text-emerald-600">{stats.totalCalls > 0 ? Math.round((stats.completedCalls / stats.totalCalls) * 100) : 100}%</b>
                    </span>
                    <span>
                      產生點數：<b className="text-[#0284C7]">{stats.totalCredits}</b> 點
                    </span>
                  </div>
                </div>

                {/* 右側：可調整的管理控制項 */}
                <div className="flex flex-wrap items-center gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#F1F5F9]">
                  {/* 點數費用 */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black text-[#334155]">基底點數</span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={t.creditCost}
                      onChange={(e) => updateField(t.id, "creditCost", Number(e.target.value))}
                      className="w-16 rounded-xl border-2 border-[#CBD5E1] px-2 py-1 text-xs font-black text-[#0284C7] text-center outline-none focus:border-[#0284C7]"
                    />
                  </div>

                  {/* 單檔容量上限 */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[#334155]">上限</span>
                    <input
                      type="number"
                      min={1}
                      max={2000}
                      value={t.maxFileSizeMb}
                      onChange={(e) => updateField(t.id, "maxFileSizeMb", Number(e.target.value))}
                      className="w-14 rounded-xl border-2 border-[#CBD5E1] px-1.5 py-1 text-xs font-bold text-[#0F172A] text-center outline-none focus:border-[#0284C7]"
                    />
                    <span className="text-[11px] font-bold text-slate-400">MB</span>
                  </div>

                  {/* AI 標記開關與模型配置 */}
                  <label className="flex items-center gap-1.5 text-xs font-black text-purple-950 cursor-pointer bg-purple-50 px-2.5 py-1 rounded-xl border border-purple-200">
                    <input
                      type="checkbox"
                      checked={t.isAi}
                      onChange={(e) => updateField(t.id, "isAi", e.target.checked)}
                      className="h-3.5 w-3.5 accent-purple-600 rounded"
                    />
                    <span>AI 運算</span>
                  </label>

                  {t.isAi && (
                    <input
                      value={t.aiModel || ""}
                      onChange={(e) => updateField(t.id, "aiModel", e.target.value)}
                      placeholder="模型代碼，如 Tesseract-LSTM"
                      className="w-24 rounded-xl border border-purple-300 bg-white px-2 py-1 text-[11px] font-bold text-purple-900 outline-none"
                    />
                  )}

                  {/* 啟用與維護狀態 */}
                  <label className="flex items-center gap-1 text-xs font-bold text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={t.isEnabled}
                      onChange={(e) => updateField(t.id, "isEnabled", e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#0284C7] rounded"
                    />
                    <span>啟用</span>
                  </label>

                  <label className="flex items-center gap-1 text-xs font-bold text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={t.isMaintenance}
                      onChange={(e) => updateField(t.id, "isMaintenance", e.target.checked)}
                      className="h-3.5 w-3.5 accent-amber-500 rounded"
                    />
                    <span>維護</span>
                  </label>

                  {/* 儲存按鈕 */}
                  <button
                    onClick={() => saveTool(t)}
                    disabled={isSaving}
                    className="btn-shine rounded-xl bg-[#0284C7] px-4 py-1.5 text-xs font-black text-white hover:bg-[#0369A1] shadow-xs disabled:opacity-50"
                  >
                    {isSaving ? "儲存中…" : "儲存設定"}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {filteredTools.length === 0 && (
          <div className="rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-white p-12 text-center text-xs font-bold text-[#64748B]">
            無符合條件的工具項目。
          </div>
        )}
      </div>
    </div>
  );
}
