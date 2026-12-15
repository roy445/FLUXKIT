"use client";
import { useEffect, useState} from "react";
import {
BrainCircuit,
AlertTriangle,
Loader2,
CheckCircle2,
XCircle,
Clock3,
Coins,
Activity,
Info,
} from "lucide-react";

interface Totals {
calls: number;
success: number;
failed: number;
rateLimited: number;
errors: number;
avgLatency: number;
totalCredits: number;
totalTokens?: number;
}

interface PerModel {
model: string;
calls: number;
success: number;
avgLatency: number;
totalCredits: number;
}

interface PerTool {
toolId: string;
calls: number;
success: number;
avgLatency: number;
totalCredits: number;
}

interface DailyRow {
day: string;
calls: number;
success: number;
}

interface RecentRow {
id: string;
toolId: string;
model: string;
status: string;
latencyMs: number;
inputBytes: number;
outputBytes: number;
creditsCharged: number;
promptTokens?: number;
completionTokens?: number;
totalTokens?: number;
usageEstimated?: boolean;
error: string | null;
createdAt: string;
}

interface AiConfig {
toolId: string;
model: string;
enabled: boolean;
creditCost: number;
tokenPricing?: boolean;
note: string;
allowedModels: string[];
}

interface AiUsageData {
keyConfigured: boolean;
totals: Totals;
perModel: PerModel[];
perTool: PerTool[];
daily: DailyRow[];
recent: RecentRow[];
configs: AiConfig[];
}

const TOOL_NAMES: Record<string, string> = {
"img-upscale": "圖片插值升頻（AI 增強）",
"img-repair": "圖片修復（AI 修復）",
"img-bgremove": "圖片去背（AI 輔助去背）",
"img-ocr": "圖片 OCR（AI OCR）",
"img-generate": "AI 文生圖",
"doc-ai-copy": "AI 文案產生",
"vid-subtitles": "字幕翻譯",
"vid-subtitle-translate": "字幕檔翻譯",
"img-outpaint": "AI 擴圖",
"img-object-remove": "AI 物件移除",
"img-colorize": "AI 上色",
"img-style": "AI 風格轉換",
};

function fmtBytes(n: number): string {
if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
return `${n} B`;
}

function fmtLatency(ms: number): string {
if (ms >= 1000) return `${(ms / 1000).toFixed(1)} 秒`;
return `${ms} ms`;
}

function statusBadge(status: string) {
if (status === "success")
return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-700">成功</span>;
if (status === "rate_limited")
return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-700">速率受限</span>;
if (status === "failed")
return <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-black text-red-700">失敗</span>;
return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-black text-slate-700">錯誤</span>;
}

export default function AdminAiUsagePage() {
const [data, setData] = useState<AiUsageData | null>(null);
const [loading, setLoading] = useState(true);
const [savingId, setSavingId] = useState<string | null>(null);
const [testing, setTesting] = useState(false);
const [msg, setMsg] = useState<{ text: string; type: "success" | "error"} | null>(null);

const testConnection = async () => {
setTesting(true);
setMsg(null);
try {
const res = await fetch("/api/admin/ai-test", { method: "POST" });
const d = await res.json().catch(() => ({}));
if (res.ok) {
setMsg({ text: `連線正常（耗時 ${fmtLatency(d.latencyMs ?? 0)}）`, type: "success"});
} else {
setMsg({ text: d.error ?? "連線測試失敗", type: "error"});
}
} catch {
setMsg({ text: "連線異常", type: "error"});
} finally {
setTesting(false);
}
};

const loadData = async () => {
try {
const res = await fetch("/api/admin/ai-usage");
const d = await res.json();
if (res.ok) setData(d);
} catch {
setMsg({ text: "載入資料失敗", type: "error"});
} finally {
setLoading(false);
}
};

useEffect(() => {
// 初始載入：loadData 內的 setState 都在 await fetch 之後才執行，不是渲染期間的同步 setState。
// eslint-disable-next-line react-hooks/set-state-in-effect
loadData();
}, []);

const saveConfig = async (c: AiConfig) => {
setSavingId(c.toolId);
setMsg(null);
try {
const res = await fetch("/api/admin/ai-usage", {
method: "PATCH",
headers: { "Content-Type": "application/json"},
body: JSON.stringify({ toolId: c.toolId, model: c.model, enabled: c.enabled, creditCost: c.creditCost}),
});
if (res.ok) {
setMsg({ text: `已儲存的 AI 設定`, type: "success"});
loadData();
} else {
const d = await res.json().catch(() => ({}));
setMsg({ text: d.error?? "儲存失敗", type: "error"});
}
} catch {
setMsg({ text: "連線異常", type: "error"});
} finally {
setSavingId(null);
}
};

const updateConfig = (toolId: string, field: keyof AiConfig, value: unknown) => {
setData((prev) =>
prev
? {...prev, configs: prev.configs.map((c) => (c.toolId === toolId? {...c, [field]: value}: c))}
: prev
);
};

if (loading) {
return (
<div className="flex h-64 items-center justify-center">
<Loader2 className="h-8 w-8 animate-spin text-[#0284C7]" />
</div>
);
}

const t = data?.totals?? { calls: 0, success: 0, failed: 0, rateLimited: 0, errors: 0, avgLatency: 0, totalCredits: 0};
const successRate = t.calls > 0? Math.round((t.success / t.calls) * 100): 0;

return (
<div className="space-y-6">
<div>
<h1 className="flex flex-wrap items-center gap-2 text-2xl font-black text-[#0F172A]">
<BrainCircuit className="h-6 w-6 text-[#7C3AED]" />
AI 使用情況
{data?.keyConfigured && (
<span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-700">
金鑰已設定 ✓
</span>
)}
</h1>
<p className="mt-1 text-sm font-medium text-[#475569]">
真實 AI 運算（NVIDIA 託管 API：FLUX.2 Klein 4B 圖片生成／編輯、Nemotron 3.5 Super VL 圖片文字辨識）的呼叫統計與模型設定。FLUX.1 系列已於 2026-12-06 下架（410），勿再選用。
</p>
</div>

{data &&!data.keyConfigured && (
<div className="flex gap-2.5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-900">
<AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
<div>
<p>尚未設定 NVIDIA API 金鑰（NVIDIA_API_KEY），AI 模式目前無法使用，使用者會看到明確提示並可改用本地模式。</p>
<p className="mt-1 font-medium">
請到 build.nvidia.com 免費產生一組 API Key，加入 Render 環境變數 NVIDIA_API_KEY（切勿貼進聊天室或寫進程式碼）。
</p>
</div>
</div>
)}

{data && data.keyConfigured && (
<div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-4">
<CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
<p className="flex-1 text-sm font-bold text-emerald-900">NVIDIA API 金鑰已設定 ✓（金鑰值不會顯示）</p>
<button
onClick={testConnection}
disabled={testing}
className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-50"
>
{testing ? <Loader2 className="h-4 w-4 animate-spin" /> : "測試連線"}
</button>
</div>
)}

<div className="flex gap-2.5 rounded-2xl border-2 border-sky-300 bg-sky-50 p-4 text-sm font-medium leading-relaxed text-sky-950">
<Info className="h-5 w-5 shrink-0 text-[#0284C7]" />
<div>
<p className="font-bold">免費金鑰僅供原型驗證，不適合正式量產服務。</p>
<p>
NVIDIA 免費 API Key 有速率限制（約 40 RPM）且不保證服務等級；正式對外服務請改用 NVIDIA AI Enterprise
或合作夥伴端點——可在 Render 環境變數以 NVIDIA_API_BASE_URL / NVIDIA_INTEGRATE_BASE_URL 覆寫端點，
金鑰本身仍以 NVIDIA_API_KEY 傳入，不需改程式碼。
</p>
</div>
</div>

{msg && (
<div
className={`rounded-2xl border-2 p-4 text-sm font-bold ${
msg.type === "success"? "border-emerald-300 bg-emerald-50 text-emerald-800": "border-red-300 bg-red-50 text-red-800"
}`}
>
{msg.text}
</div>
)}

{/* 總覽卡片 */}
<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
<p className="flex items-center gap-1.5 text-xs font-black text-[#64748B]">
<Activity className="h-4 w-4 text-[#0284C7]" /> AI 呼叫總數
</p>
<p className="mt-2 text-3xl font-black text-[#0F172A]">{t.calls}</p>
</div>
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
<p className="flex items-center gap-1.5 text-xs font-black text-[#64748B]">
<CheckCircle2 className="h-4 w-4 text-emerald-600" /> 成功率
</p>
<p className="mt-2 text-3xl font-black text-[#0F172A]">{successRate}%</p>
<p className="text-xs font-medium text-[#64748B]">
成功 {t.success} · 失敗 {t.failed} · 速率受限 {t.rateLimited} · 錯誤 {t.errors}
</p>
</div>
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
<p className="flex items-center gap-1.5 text-xs font-black text-[#64748B]">
<Clock3 className="h-4 w-4 text-[#0284C7]" /> 平均耗時
</p>
<p className="mt-2 text-3xl font-black text-[#0F172A]">{fmtLatency(t.avgLatency)}</p>
</div>
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
<p className="flex items-center gap-1.5 text-xs font-black text-[#64748B]">
<Coins className="h-4 w-4 text-[#0284C7]" /> AI 點數收入
</p>
<p className="mt-2 text-3xl font-black text-[#0F172A]">{t.totalCredits} 點</p>
<p className="text-xs font-medium text-[#64748B]">文字 AI 共消耗 {(t.totalTokens ?? 0).toLocaleString()} token</p>
</div>
</div>

{/* 模型與工具統計 */}
<div className="grid gap-6 lg:grid-cols-2">
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
<h2 className="mb-4 text-base font-black text-[#0F172A]">依模型統計</h2>
{data && data.perModel.length === 0 && <p className="text-sm font-medium text-[#64748B]">尚無 AI 呼叫紀錄。</p>}
<div className="space-y-3">
{data?.perModel.map((m) => (
<div key={m.model} className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#E2E8F0]">
<div className="flex items-center justify-between gap-2">
<p className="truncate text-sm font-black text-[#0F172A]">{m.model}</p>
<span className="shrink-0 text-xs font-bold text-[#64748B]">{m.calls} 次</span>
</div>
<p className="mt-1 text-xs font-medium text-[#475569]">
成功 {m.success} 次 · 平均 {fmtLatency(m.avgLatency)} · {m.totalCredits} 點
</p>
</div>
))}
</div>
</div>
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
<h2 className="mb-4 text-base font-black text-[#0F172A]">依工具統計</h2>
{data && data.perTool.length === 0 && <p className="text-sm font-medium text-[#64748B]">尚無 AI 呼叫紀錄。</p>}
<div className="space-y-3">
{data?.perTool.map((p) => (
<div key={p.toolId} className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#E2E8F0]">
<div className="flex items-center justify-between gap-2">
<p className="truncate text-sm font-black text-[#0F172A]">{TOOL_NAMES[p.toolId]?? p.toolId}</p>
<span className="shrink-0 text-xs font-bold text-[#64748B]">{p.calls} 次</span>
</div>
<p className="mt-1 text-xs font-medium text-[#475569]">
成功 {p.success} 次 · 平均 {fmtLatency(p.avgLatency)} · {p.totalCredits} 點
</p>
</div>
))}
</div>
</div>
</div>

{/* 近 14 日 */}
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
<h2 className="mb-4 text-base font-black text-[#0F172A]">近 14 日呼叫量</h2>
{data && data.daily.length === 0 && <p className="text-sm font-medium text-[#64748B]">尚無資料。</p>}
<div className="flex items-end gap-1.5 overflow-x-auto pb-1">
{data?.daily.map((d) => {
const max = Math.max(...(data?.daily.map((x) => x.calls)?? [1]), 1);
return (
<div key={d.day} className="flex min-w-10 flex-col items-center gap-1" title={`${d.day}：${d.calls} 次（成功 ${d.success}）`}>
<span className="text-[10px] font-black text-[#0F172A]">{d.calls}</span>
<div className="w-8 rounded-t-lg bg-[#0284C7]" style={{ height: `${Math.max(6, Math.round((d.calls / max) * 90))}px`}} />
<span className="text-[10px] font-medium text-[#64748B]">{d.day.slice(5)}</span>
</div>
);
})}
</div>
</div>

{/* 模型設定 */}
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
<h2 className="mb-1 text-base font-black text-[#0F172A]">模型設定（每工具）</h2>
<p className="mb-4 text-xs font-medium text-[#64748B]">選擇模型、開關 AI 模式、設定點數。變更立即生效，下一次 AI 呼叫就採用新設定。</p>
<div className="space-y-4">
{data?.configs.map((c) => (
<div key={c.toolId} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<p className="text-sm font-black text-[#0F172A]">{TOOL_NAMES[c.toolId]?? c.toolId}</p>
<label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#0F172A]">
<input
type="checkbox"
checked={c.enabled}
onChange={(e) => updateConfig(c.toolId, "enabled", e.target.checked)}
className="h-4 w-4 accent-[#0284C7]"
/>
啟用 AI 模式
</label>
</div>
<p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">{c.note}</p>
<div className="mt-3 flex flex-wrap items-end gap-3">
<div>
<label className="mb-1 block text-[11px] font-black text-[#64748B]">模型</label>
<select
value={c.model}
onChange={(e) => updateConfig(c.toolId, "model", e.target.value)}
className="rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
>
{c.allowedModels.map((m) => (
<option key={m} value={m}>
{m}
</option>
))}
</select>
</div>
{c.tokenPricing ? (
<div>
<label className="mb-1 block text-[11px] font-black text-[#64748B]">收費方式</label>
<p className="rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#0F172A]">依實際用量計價（費率在功能管理第 44 區調整）</p>
</div>
) : (
<div>
<label className="mb-1 block text-[11px] font-black text-[#64748B]">點數 / 次</label>
<input
type="number"
min={0}
max={1000}
value={c.creditCost}
onChange={(e) => updateConfig(c.toolId, "creditCost", Number(e.target.value))}
className="w-24 rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
/>
</div>
)}
<button
onClick={() => saveConfig(c)}
disabled={savingId === c.toolId}
className="rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white hover:bg-[#0369A1] disabled:opacity-50"
>
{savingId === c.toolId? <Loader2 className="h-4 w-4 animate-spin" />: "儲存"}
</button>
</div>
</div>
))}
</div>
</div>

{/* 最近呼叫 */}
<div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
<h2 className="mb-4 text-base font-black text-[#0F172A]">最近 50 次 AI 呼叫</h2>
{data && data.recent.length === 0 && <p className="text-sm font-medium text-[#64748B]">尚無 AI 呼叫紀錄。</p>}
<div className="overflow-x-auto">
<table className="w-full min-w-[720px] text-left text-xs">
<thead>
<tr className="border-b border-[#E2E8F0] text-[#64748B]">
<th className="py-2 pr-3 font-black">時間</th>
<th className="py-2 pr-3 font-black">工具</th>
<th className="py-2 pr-3 font-black">模型</th>
<th className="py-2 pr-3 font-black">狀態</th>
<th className="py-2 pr-3 font-black">耗時</th>
<th className="py-2 pr-3 font-black">輸入 / 輸出</th>
<th className="py-2 pr-3 font-black">用量（token）</th>
<th className="py-2 pr-3 font-black">點數</th>
<th className="py-2 font-black">錯誤／備註</th>
</tr>
</thead>
<tbody>
{data?.recent.map((r) => (
<tr key={r.id} className="border-b border-[#F1F5F9] font-medium text-[#334155]">
<td className="py-2 pr-3 whitespace-nowrap">{new Date(r.createdAt).toLocaleString("zh-TW", { hour12: false})}</td>
<td className="py-2 pr-3 font-bold text-[#0F172A]">{TOOL_NAMES[r.toolId]?? r.toolId}</td>
<td className="py-2 pr-3">{r.model}</td>
<td className="py-2 pr-3">{statusBadge(r.status)}</td>
<td className="py-2 pr-3">{fmtLatency(r.latencyMs)}</td>
<td className="py-2 pr-3">
{fmtBytes(r.inputBytes)} / {fmtBytes(r.outputBytes)}
</td>
<td className="py-2 pr-3">{(r.totalTokens ?? 0) > 0 ? `${(r.totalTokens ?? 0).toLocaleString()}${r.usageEstimated ? "（估算）" : ""}` : "—"}</td>
<td className="py-2 pr-3">{r.creditsCharged} 點</td>
<td className={`max-w-56 truncate py-2 ${r.error?.startsWith("結算差額免除") ? "font-bold text-amber-700" : "text-red-700"}`} title={r.error?? ""}>
{r.error?? "—"}
</td>
</tr>
))}
</tbody>
</table>
</div>
</div>
</div>
);
}
