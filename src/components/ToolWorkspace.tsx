"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { UploadCloud, X, Download, Play, Loader2, CheckCircle2, AlertTriangle, Save, Trash2, Crown, Sparkles } from "lucide-react";
import { getTool, type ProParam } from "@/lib/tools";
import { processTool, formatBytes, type OutFile } from "@/lib/engine";
import { sizeSavingPercent } from "@/lib/format";
import { removeBackground } from "@/lib/engine/repair";
import { measureSharpness, BLURRY_LAP_VAR_THRESHOLD } from "@/lib/engine/deblur";
import { processUpscaleImage } from "@/lib/engine/upscale";
import { RegionSelector } from "./RegionSelector";
import { BeforeAfter } from "./BeforeAfter";
import { cropFileToMask, maskCanvasToFile } from "@/lib/engine/region";
import { runAiTool, fileToBase64, base64ToBlob } from "@/lib/ai-client";
import { downloadBlob } from "@/lib/download";
import { socialPresetRatio, socialPresetResizeParams, type SocialPresetLike } from "@/lib/personalization";
import { calculateDynamicToolCost, calculateAiToolCost, type ActiveCampaignState } from "@/lib/pricing";
import { applyMemberPricing } from "@/lib/membership";
import { useJobRunner } from "./JobRunner";
import { useTokenEstimate, useAiTokenMinPoints, TokenEstimateLine, ActualPointsLine } from "./token-pricing-ui";

interface Me { id: string; name: string; balance: number; canProMode: boolean; maxFileSizeMb: number; maxBatch: number; planName: string; planSlug: string; isMemberDay?: boolean; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }
interface Preset { id: string; name: string; toolId: string; params: Record<string, unknown>; isDefault: boolean; }

function ParamField({ p, value, onChange }: { p: ProParam; value: unknown; onChange: (v: unknown) => void }) {
  const id = "p-" + p.key;
  const [showTooltip, setShowTooltip] = useState(false);

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3.5 transition-all hover:bg-slate-50 hover:border-slate-300">
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="block text-xs font-black text-[#0F172A]">
          {p.label}
        </label>
        {p.tooltip && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowTooltip(!showTooltip)}
              onMouseEnter={() => setShowTooltip(true)}
              onMouseLeave={() => setShowTooltip(false)}
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-sky-100 px-3 py-2 text-[10px] font-black text-[#0284C7] hover:bg-sky-200 transition"
              title="點擊查看專有名詞白話名詞解釋"
            >
              <span>名詞解釋</span>
              <span className="h-3.5 w-3.5 rounded-full bg-[#0284C7] text-white flex items-center justify-center text-[9px]">?</span>
            </button>
            {showTooltip && (
              <div className="absolute right-0 top-full mt-1.5 z-30 w-72 rounded-2xl border-2 border-sky-300 bg-white p-3 text-xs font-semibold leading-relaxed text-[#0F172A] shadow-xl animate-fade-in">
                <div className="flex items-center gap-1 text-[11px] font-black text-[#0284C7] mb-1">
                  <span>💡 專家名詞解析：</span>
                </div>
                <p className="text-slate-700 text-[11px]">{p.tooltip}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {p.type === "select" ? (
        <select
          id={id}
          value={String(value ?? p.default)}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2.5 min-h-11 text-xs font-bold text-[#0F172A] outline-none transition focus:border-[#0284C7] focus:bg-white"
        >
          {p.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : p.type === "boolean" ? (
        <label className="flex items-center gap-2 text-xs font-bold text-[#0F172A] cursor-pointer pt-1">
          <input
            id={id}
            type="checkbox"
            checked={Boolean(value ?? p.default)}
            onChange={(e) => onChange(e.target.checked)}
            className="h-4 w-4 accent-[#0284C7] rounded"
          />
          <span>{p.help}</span>
        </label>
      ) : p.type === "range" ? (
        <div className="flex min-h-11 items-center gap-3 pt-1">
          <input
            id={id}
            type="range"
            min={p.min}
            max={p.max}
            value={Number(value ?? p.default)}
            onChange={(e) => onChange(Number(e.target.value))}
            className="flex-1 accent-[#0284C7] h-2 bg-slate-200 rounded-lg cursor-pointer"
          />
          <span className="w-12 text-right text-xs font-black text-[#0284C7]">{String(value ?? p.default)}</span>
        </div>
      ) : (
        <input
          id={id}
          type={p.type === "number" ? "number" : "text"}
          min={p.min}
          max={p.max}
          value={String(value ?? p.default)}
          onChange={(e) => onChange(p.type === "number" ? Number(e.target.value) : e.target.value)}
          className="w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] outline-none transition focus:border-[#0284C7]"
        />
      )}
      <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">{p.help}</p>
    </div>
  );
}

export function ToolWorkspace({ toolId }: { toolId: string }) {
  const tool = getTool(toolId)!;
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<"basic" | "pro">("basic");
  const [params, setParams] = useState<Record<string, unknown>>({});
  const [error, setError] = useState("");
  // 工作狀態住在背景執行器（JobRunner，掛在 layout）：站內換頁時
  // provider 不卸載，工作繼續跑；回到本頁就從這裡接回顯示。
  // 進度、訊息、結果都從它來，顯示的百分比由它保證只升不降。
  const { job: runnerJob, startJob } = useJobRunner();
  const myJob = runnerJob?.toolId === toolId ? runnerJob : null;
  const running = myJob?.status === "running";
  const progress = myJob?.progress ?? 0;
  const msg = myJob?.msg ?? "";
  const results = myJob?.status === "completed" ? myJob.results : [];
  const displayError = error || (myJob?.status === "failed" ? myJob.error ?? "" : "");
  const [me, setMe] = useState<Me | null>(null);
  const [meChecked, setMeChecked] = useState(false);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [presetName, setPresetName] = useState("");
  // 社群尺寸預設（僅 img-resize / img-crop）：照管理員設定的清單原樣顯示，
  // 只顯示開啟中的預設；功能關閉或未登入時不顯示。
  const [socialPresets, setSocialPresets] = useState<SocialPresetLike[]>([]);
  const [activeSocialPreset, setActiveSocialPreset] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [campaign, setCampaign] = useState<ActiveCampaignState>({ isFreeTrial: false, discountPercent: 0 });
  // AI 模式（雲端運算）：僅 tool.ai 存在的工具有。
  // 沒有本地模式的工具（不需上傳的 AI 工具，如文生圖）：直接就是 AI 模式，
  // 不顯示「本地模式」切換——根本沒有本地運算的生圖。
  const [aiMode, setAiMode] = useState(tool.noFileInput === true);
  const [aiPrompt, setAiPrompt] = useState("");
  // 區域選取遮罩（僅支援區域的圖片工具、單張圖片時顯示；遮罩屬於目前那張圖，換檔即清除）
  const [regionMask, setRegionMask] = useState<File | null>(null);
  // 模糊輸入提示（僅 img-upscale）：圖片本身若已模糊，插值放大無法還原細節，先提醒使用者
  const [blurryInput, setBlurryInput] = useState(false);
  // RegionSelector 回傳遮罩畫布（放開時才 commit）：有選取才轉成 PNG File 供引擎使用
  const handleRegionMask = useCallback(async (maskCanvas: HTMLCanvasElement | null, hasMask: boolean) => {
    if (!maskCanvas || !hasMask) { setRegionMask(null); return; }
    try {
      setRegionMask(await maskCanvasToFile(maskCanvas));
    } catch {
      setRegionMask(null);
    }
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMe(d.user))
      .catch(() => {})
      .finally(() => setMeChecked(true));

    fetch("/api/campaigns")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.state && setCampaign(d.state))
      .catch(() => {});

    fetch("/api/social-presets")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.enabled && setSocialPresets(d.presets ?? []))
      .catch(() => {});
  }, []);

  const loadPresets = useCallback(() => {
    fetch("/api/presets")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setPresets(d.presets.filter((p: Preset) => p.toolId === toolId)))
      .catch(() => {});
  }, [toolId]);

  useEffect(() => { loadPresets(); }, [loadPresets]);

  // 模糊輸入偵測（僅 img-upscale）：量測第一張圖的銳利度，模糊就顯示提醒
  useEffect(() => {
    if (toolId !== "img-upscale" || !files[0]?.type.startsWith("image/")) { setBlurryInput(false); return; }
    let alive = true;
    (async () => {
      try {
        const url = URL.createObjectURL(files[0]);
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height);
        if (alive) setBlurryInput(measureSharpness(d.data, c.width, c.height).laplacianVariance < BLURRY_LAP_VAR_THRESHOLD);
        URL.revokeObjectURL(url);
      } catch { /* 量測失敗就當作不模糊，不擋流程 */ }
    })();
    return () => { alive = false; };
  }, [files, toolId]);

  const activeParams = mode === "pro" ? tool.proParams : tool.basicParams;
  // 不需上傳的工具（如文生圖）：提示詞在主欄直接輸入，側欄參數卡不重複顯示。
  const promptParam = tool.basicParams.find((p) => p.key === "prompt");
  const totalSize = useMemo(() => files.reduce((a, f) => a + f.size, 0), [files]);
  // 前後對照用的圖片網址（僅 compareBeforeAfter 明確開啟的 1:1 工具：輸出數 = 輸入數且全為圖片）
  const originalUrls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  const resultUrls = useMemo(() => results.map((r) => URL.createObjectURL(r.blob)), [results]);
  const showCompare =
    tool.compareBeforeAfter === true &&
    files.length > 0 &&
    results.length === files.length &&
    files.every((f) => f.type.startsWith("image/")) &&
    results.every((r) => r.blob.type.startsWith("image/"));
  const maxMb = me?.maxFileSizeMb ?? 50;
  const maxBatch = me?.maxBatch ?? 3;
  const canPro = me?.canProMode ?? false;

  // 動態點數計算（2K/4K/自訂規格/5倍一般會員體驗/營運活動）
  const pricing = useMemo(() => {
    return calculateDynamicToolCost(tool, params, files.length, canPro, campaign);
  }, [tool, params, files.length, canPro, campaign]);

  // 會員定價（與伺服器共用同一份計算）：會員日折扣／生日當天上限 10 點，
  // 取較低價、不疊加。前端顯示的折扣價就是結算價，伺服器端會再算一次為準。
  const memberPricing = useMemo(() => {
    return applyMemberPricing({
      planSlug: me?.planSlug ?? "free",
      baseCost: pricing.totalCost,
      birthdayToday: me?.isBirthdayToday ?? false,
      birthdayUsesLeft: me?.birthdayUsesLeft ?? 0,
    });
  }, [me, pricing]);
  const cost = memberPricing.finalCost;
  const baseCost = pricing.baseCost * Math.max(1, files.length);

  // AI 模式點數（伺服器端會再以 ai_model_config 重新計算，此處僅為預估顯示）
  const aiPricing = useMemo(() => {
    if (!tool.ai) return null;
    return calculateAiToolCost(tool, tool.ai.cost, canPro, campaign);
  }, [tool, canPro, campaign]);
  const aiMemberPricing = useMemo(() => {
    if (!aiPricing) return null;
    return applyMemberPricing({
      planSlug: me?.planSlug ?? "free",
      baseCost: aiPricing.totalCost,
      birthdayToday: me?.isBirthdayToday ?? false,
      birthdayUsesLeft: me?.birthdayUsesLeft ?? 0,
    });
  }, [me, aiPricing]);
  const aiCost = aiMemberPricing?.finalCost ?? 0;
  // AI OCR 依實際用量計價：預估點數由伺服器端估算，介面只顯示點數。
  const isTokenAi = Boolean(tool.ai?.tokenPricing);
  const tokenMinPoints = useAiTokenMinPoints();
  const ocrEstimate = useTokenEstimate(
    isTokenAi && aiMode && files[0] ? { kind: "ocr", imageBytes: files[0].size } : null,
  );
  const [aiActualPoints, setAiActualPoints] = useState<number | null>(null);
  const displayCost = aiMode ? aiCost : cost;
  const memberNote = aiMode && !isTokenAi ? (aiMemberPricing?.note ?? "") : memberPricing.note;

  function addFiles(list: FileList | File[]) {
    const arr = Array.from(list);
    const valid: File[] = [];
    let rejected = false;
    for (const f of arr) {
      if (f.size > maxMb * 1024 * 1024) {
        setError(`「${f.name}」超過 ${maxMb}MB 上限（目前方案：${me?.planName ?? "訪客"}）`);
        rejected = true;
        continue;
      }
      valid.push(f);
    }
    setFiles((prev) => [...prev, ...valid].slice(0, Math.max(maxBatch, tool.multiFile ? maxBatch : 1)));
    if (!tool.multiFile && valid.length) setFiles(valid.slice(0, 1));
    setRegionMask(null);
    // 注意：有檔案因超檔被擋時，上面那行上限錯誤必須留著讓使用者看到；
    // 舊版在這裡無條件 setError("")，同一次更新裡把錯誤清掉了，
    // 檔案被靜悄悄擋下、使用者完全不知道為什麼。
    if (!rejected) setError("");
  }

  async function runAi() {
    if (!me) { setError("AI 模式需登入：請先登入帳號（本地模式不需登入）"); return; }
    if (toolId === "img-generate") {
      const prompt = String(params.prompt ?? "").trim();
      if (!prompt) { setError("請輸入圖片描述"); return; }
    } else if (!files.length) {
      setError("請先選擇檔案");
      return;
    }
    if (isTokenAi) {
      if (ocrEstimate && me.balance < ocrEstimate.estimatedPoints) {
        setError(`點數不足：預估約 ${ocrEstimate.estimatedPoints} 點，目前餘額 ${me.balance} 點`);
        return;
      }
    } else if (me.balance < aiCost) {
      setError(`點數不足：AI 模式需要 ${aiCost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    setAiActualPoints(null);
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    // 實際扣點數：伺服器回傳為準（失敗退回時以它為準）。
    let charged = aiCost;
    const promise = startJob({
      toolId,
      toolName: tool.name,
      returnUrl: window.location.pathname,
      inputNames: toolId === "img-generate" ? [] : files.map((f) => f.name),
      execute: async (report) => {
        report(10, "AI 雲端運算中…");
        const prompt = aiPrompt.trim() || String(params.prompt ?? "").trim() || undefined;
        let data: Awaited<ReturnType<typeof runAiTool>>;
        if (toolId === "img-generate") {
          data = await runAiTool({ toolId, prompt });
        } else {
          // 區域 OCR：先裁到遮罩範圍再上傳辨識
          const srcFile = regionMask && tool.supportsRegion ? await cropFileToMask(files[0], regionMask) : files[0];
          const { base64, mime } = await fileToBase64(srcFile);
          report(30, "AI 雲端運算中…");
          data = await runAiTool({ toolId, imageBase64: base64, imageMime: mime, prompt });
        }
        report(80, "AI 回傳處理中…");
        const outs: OutFile[] = [];
        if (data.kind === "text" && data.text !== undefined) {
          outs.push({ name: "ai_ocr_result.txt", blob: new Blob([data.text], { type: "text/plain" }) });
        } else if (data.base64) {
          const blob = base64ToBlob(data.base64, data.mime ?? "image/png");
          const outName = data.name ?? "ai_result.png";
          if (toolId === "img-bgremove") {
            // AI 輔助去背：AI 先把主體重繪於純白背景，再以本地色度鍵轉為透明（有遮罩時只在遮罩範圍內去背）
            const aiFile = new File([blob], outName, { type: blob.type });
            outs.push(await removeBackground(aiFile, params, (pct, m) => { report(80 + Math.round(pct / 5), m); }, regionMask));
          } else if (toolId === "img-upscale") {
            // AI 增強：AI 先重繪細節，再以本地插值放大到目標尺寸（有遮罩時只在遮罩範圍內增強）
            const aiFile = new File([blob], outName, { type: blob.type });
            outs.push(await processUpscaleImage(aiFile, params, (pct, m) => { report(80 + Math.round(pct / 5), m); }, regionMask));
          } else {
            outs.push({ name: outName, blob });
          }
        } else {
          throw new Error("AI 未回傳結果");
        }
        charged = data.creditsCharged ?? aiCost;
        if (isTokenAi && typeof data.creditsCharged === "number") {
          setAiActualPoints(data.creditsCharged);
        }
        report(100, "AI 處理完成");
        return { outs };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    // 伺服器任務結算掛在 promise 上：元件卸載（換頁）後 continuation
    // 照樣會跑，點數照扣、失敗照樣顯示。
    promise.then(() => {
      setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
    }).catch(() => { /* 錯誤已由背景工作記錄並顯示 */ });
  }

  async function run() {
    // 登入門檻（縱深防禦）：即使工作區在沒有 ToolLoginGate 的地方被渲染，
    // 匿名也絕不能執行。登入狀態還沒確認完之前先擋下，避免誤判。
    if (!meChecked) { setError("正在確認登入狀態，請稍候再按開始處理"); return; }
    if (!me) { setError("請先登入才能使用工具：使用任何工具都需要登入帳號。"); return; }
    if (aiMode) { await runAi(); return; }
    if (!files.length) { setError("請先選擇檔案"); return; }
    if (tool.comingSoon) { setError("此工具尚未開放，敬請期待"); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：本工作需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    // 伺服器任務編號：execute 內建立，continuation 內結算；元件卸載
    // （換頁）後 continuation 照樣會跑，歷史紀錄不會漏。
    // 實際扣點以伺服器回傳的 creditsCharged 為準（會員日／生日特惠價），
    // 不用前端預估的數字更新餘額，避免折扣價顯示錯誤。
    let jid: string | null = null;
    let charged = cost;
    const promise = startJob({
      toolId,
      toolName: tool.name,
      returnUrl: window.location.pathname,
      inputNames: files.map((f) => f.name),
      execute: async (report) => {
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId, inputNames: files.map((f) => f.name), inputSize: totalSize, params })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        const outs = await processTool(toolId, files, params, report, regionMask);
        report(100, "處理完成");
        return { outs };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    promise.then(async ({ outs }) => {
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: outs.map((o) => o.name), outputSize: outs.reduce((a, o) => a + o.blob.size, 0) })
        });
        setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
      }
    }).catch(async (e) => {
      const message = e instanceof Error ? e.message : "處理失敗";
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message })
        }).catch(() => {});
      }
    });
  }

  async function savePreset() {
    if (!me) { setError("請先登入才能儲存預設"); return; }
    if (!presetName.trim()) { setError("請輸入預設名稱"); return; }
    const res = await fetch("/api/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: presetName, toolId, category: tool.category, params })
    });
    if (res.ok) { setPresetName(""); loadPresets(); } else setError("儲存預設失敗");
  }

  async function deletePreset(id: string) {
    await fetch(`/api/presets/${id}`, { method: "DELETE" });
    loadPresets();
  }

  // 社群尺寸預設（僅 img-resize / img-crop）：點一下就把預設尺寸寫進
  // 本次工作的實際參數，引擎會直接用這些參數輸出。
  // resize：寬＋高＋關掉鎖定比例，否則引擎只會等比縮進框內；
  // crop：寫入約分後的長寬比，引擎依該比例置中裁切。
  function applySocialPreset(p: SocialPresetLike) {
    if (toolId === "img-resize") {
      setParams({ ...params, ...socialPresetResizeParams(p) });
    } else if (toolId === "img-crop") {
      setParams({ ...params, ratio: socialPresetRatio(p) });
    }
    setActiveSocialPreset(p.id);
  }

  const showSocialPresets =
    (toolId === "img-resize" || toolId === "img-crop") && socialPresets.length > 0;

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-5">
        {!tool.noFileInput ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
          className={`rounded-3xl border-2 border-dashed p-8 text-center transition ${
            dragOver ? "border-[#0284C7] bg-[#E0F2FE]" : "border-[#CBD5E1] bg-white hover:border-[#0284C7]"
          }`}
        >
          <UploadCloud className="mx-auto h-12 w-12 text-[#0284C7]" />
          <p className="mt-3 text-base font-black text-[#0F172A]">拖放檔案到這裡，或點擊選擇</p>
          <p className="mt-1 text-xs font-semibold text-[#475569]">
            單檔上限 {maxMb}MB · 最多 {tool.multiFile ? maxBatch : 1} 個檔案
          </p>
          <button
            onClick={() => inputRef.current?.click()}
            className="btn-shine mt-4 rounded-xl bg-[#0284C7] px-6 py-3 min-h-11 text-sm font-black text-white hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20"
          >
            選擇檔案
          </button>
          <input ref={inputRef} type="file" multiple={tool.multiFile} accept={tool.accept} className="hidden" onChange={(e) => e.target.files && addFiles(e.target.files)} />
          <p className="mt-3 text-xs font-medium text-[#64748B]">
            {aiMode
              ? "AI 模式：圖片會傳送至 AI 雲端進行運算（僅用於本次處理），完成後即丟棄；本地模式則完全不上傳。"
              : "檔案在您的瀏覽器端安全運算，不上傳第三方伺服器。"}
          </p>
        </div>
        ) : (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <label htmlFor="prompt-input" className="mb-2 block text-base font-black text-[#0F172A]">
            {promptParam?.label ?? "圖片描述"}
          </label>
          <textarea
            id="prompt-input"
            rows={4}
            value={String(params.prompt ?? "")}
            onChange={(e) => setParams({ ...params, prompt: e.target.value })}
            placeholder={promptParam?.help ?? "描述想要的畫面"}
            className="w-full rounded-2xl border-2 border-[#CBD5E1] bg-white px-4 py-3 text-sm font-bold text-[#0F172A] outline-none transition focus:border-[#0284C7]"
          />
          <p className="mt-2 text-xs font-semibold leading-relaxed text-[#475569]">
            由 AI 依文字描述生成圖片。生成內容由 AI 即時產生，請勿用於冒充真實照片或侵權用途。
          </p>
          <button
            onClick={run}
            disabled={running || !String(params.prompt ?? "").trim() || tool.comingSoon}
            className="btn-shine mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0284C7] py-3.5 text-sm font-black text-white disabled:opacity-40 hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20"
          >
            {running ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
            {running ? "生成中…" : `開始生成圖片（${displayCost} 點）`}
          </button>
        </div>
        )}

        {files.length > 0 && (
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-black text-[#0F172A]">已選擇檔案（{files.length}）</h3>
              <button onClick={() => { setFiles([]); setRegionMask(null); }} className="flex min-h-11 items-center px-2 text-xs font-bold text-[#64748B] hover:text-red-500">
                全部清除
              </button>
            </div>
            <div className="space-y-2">
              {files.map((f, i) => (
                <div key={i} className="flex items-center gap-3 rounded-2xl bg-[#F8FAFC] p-3 border border-[#E2E8F0]">
                  {f.type.startsWith("image/") ? (
                    <img src={URL.createObjectURL(f)} alt={f.name} className="h-12 w-12 rounded-xl object-cover border border-[#CBD5E1]" />
                  ) : (
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#E0F2FE] text-xs font-black text-[#0284C7]">
                      FILE
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#0F172A]">{f.name}</p>
                    <p className="text-xs font-medium text-[#475569]">{formatBytes(f.size)}</p>
                  </div>
                  <button onClick={() => { setFiles(files.filter((_, x) => x !== i)); setRegionMask(null); }} className="flex min-h-11 min-w-11 items-center justify-center text-[#64748B] hover:text-red-500">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {toolId === "img-upscale" && blurryInput && (
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800">
            這張圖片本身較模糊：插值放大無法還原原圖沒有的細節，只能強化現有邊緣、讓觀感更銳利。已自動開啟去模糊；若處理後仍幾乎沒有差異，本次不會扣點。想要重繪細節，請登入後使用 AI 模式。
          </div>
        )}

        {tool.supportsRegion && files.length === 1 && files[0].type.startsWith("image/") && (
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
            <h3 className="font-black text-[#0F172A]">區域選取（可選）</h3>
            <p className="mt-1 text-xs font-medium text-[#64748B]">
              用畫筆塗抹或框選要處理的區域：效果只套用在選取範圍內，其餘部分保持原圖。不選取時處理整張圖片。
            </p>
            <div className="mt-3">
              <RegionSelector file={files[0]} onMaskChange={handleRegionMask} />
            </div>
          </div>
        )}

        {running && (
          <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-6 shadow-md transition-all">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-sm font-black text-[#0F172A]">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0284C7] text-white">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </span>
                <span>{msg || "任務處理中…"}</span>
              </div>
              <span className="rounded-full bg-[#0284C7] px-3 py-0.5 text-xs font-black text-white shadow-xs">
                {progress}%
              </span>
            </div>

            {/* 高質感流光動態進度條 */}
            <div className="relative h-4 overflow-hidden rounded-full bg-[#E2E8F0] shadow-inner p-0.5">
              <div
                className="relative h-full rounded-full bg-gradient-to-r from-[#0284C7] via-[#00D2FF] to-[#0284C7] transition-all duration-300 ease-out shadow-sm"
                style={{ width: `${Math.max(5, progress)}%` }}
              >
                {/* 條紋流光動畫 */}
                <div
                  className="absolute inset-0 opacity-40 bg-[linear-gradient(45deg,rgba(255,255,255,0.4)_25%,transparent_25%,transparent_50%,rgba(255,255,255,0.4)_50%,rgba(255,255,255,0.4)_75%,transparent_75%,transparent)] bg-[length:1rem_1rem] animate-marquee"
                />
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#00D2FF] animate-ping" />
                瀏覽器獨立沙盒硬體加速運算中
              </span>
              <span>可以離開此頁面，工作會在背景繼續，右下角可隨時點回來看</span>
            </div>
          </div>
        )}

        {displayError && (
          <div className="flex gap-2.5 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm font-bold text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">{displayError}</div>
          </div>
        )}

        {results.length > 0 && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              處理完成，共 {results.length} 個輸出檔案
            </div>
            {tool.showSizeSaving && files.length > 0 && (() => {
              const inTotal = totalSize;
              const outTotal = results.reduce((a, r) => a + r.blob.size, 0);
              const pct = sizeSavingPercent(inTotal, outTotal);
              return (
                <div className="mt-3.5 rounded-2xl border border-emerald-200 bg-white p-4 text-sm">
                  <div className="flex flex-wrap gap-x-6 gap-y-1 font-bold text-[#0F172A]">
                    <span>壓縮前：{formatBytes(inTotal)}</span>
                    <span>壓縮後：{formatBytes(outTotal)}</span>
                    {pct >= 0 ? (
                      <span className="text-emerald-700">已節省 {pct}%</span>
                    ) : (
                      <span className="text-red-600">檔案反而變大 {-pct}%（壓縮後比原檔大，建議改用較低碼率／較強壓縮，或保留原檔）</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-semibold text-[#64748B]">以上為實際檔案大小；多檔時為加總。</p>
                </div>
              );
            })()}
            {showCompare && results.map((r, i) => (
              <div key={`cmp-${i}`} className="mt-3.5">
                <BeforeAfter beforeUrl={originalUrls[i]} afterUrl={resultUrls[i]} beforeLabel="原圖" afterLabel="處理後" checkerboard={toolId === "img-bgremove"} />
              </div>
            ))}
            <div className="mt-3.5 space-y-2">
              {results.map((r, i) => (
                <div key={i} className="flex items-center justify-between rounded-2xl bg-white p-3.5 text-sm font-bold text-[#0F172A] border border-emerald-200 shadow-xs">
                  <span className="truncate mr-3">{r.name} · {formatBytes(r.blob.size)}</span>
                  <button
                    onClick={() => downloadBlob(r.blob, r.name)}
                    className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs"
                  >
                    <Download className="h-4 w-4" /> 下載
                  </button>
                </div>
              ))}
            </div>
            {results.length > 1 && (
              <button
                onClick={async () => {
                  const { default: JSZip } = await import("jszip");
                  const zip = new JSZip();
                  results.forEach((r) => zip.file(r.name, r.blob));
                  downloadBlob(await zip.generateAsync({ type: "blob" }), "fluxkit_results.zip");
                }}
                className="mt-3 w-full rounded-xl border-2 border-[#0284C7] bg-white py-2.5 text-sm font-black text-[#0284C7] hover:bg-[#E0F2FE]"
              >
                全部打包為 ZIP 下載
              </button>
            )}
          </div>
        )}
      </div>

      <aside className="space-y-5">
        {tool.ai && !tool.noFileInput && (
          <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-5 shadow-sm">
            <div className="mb-3 flex rounded-2xl bg-white p-1 border border-[#E2E8F0]">
              <button
                onClick={() => setAiMode(false)}
                className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${!aiMode ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
              >
                本地模式（免費）
              </button>
              <button
                onClick={() => setAiMode(true)}
                className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${aiMode ? "bg-[#7C3AED] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
              >
                AI 模式
              </button>
            </div>
            {aiMode ? (
              <div className="space-y-2 text-xs font-semibold leading-relaxed text-[#0F172A]">
                <p className="flex items-start gap-1.5">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#7C3AED]" />
                  <span>{tool.ai.note}</span>
                </p>
                <p className="text-[#475569]">AI 模式需登入，圖片會傳送至 AI 雲端運算，僅用於本次處理；失敗會自動退回點數。</p>
                {!me && (
                  <p className="rounded-xl bg-white p-2.5 text-[#0284C7] border border-[#E2E8F0]">
                    請先 <Link href="/login" className="underline font-black">登入帳號</Link> 才能使用 AI 模式。
                  </p>
                )}
                {toolId !== "img-generate" && (
                  <div>
                    <label className="mb-1 block text-xs font-black text-[#0F172A]">AI 提示詞（選填，留空用預設）</label>
                    <input
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="例如：enhance details, keep colors natural"
                      className="w-full rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] outline-none focus:border-[#7C3AED]"
                    />
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs font-semibold leading-relaxed text-[#475569]">
                本地模式在瀏覽器端免費運算，檔案不上傳。想用 AI 雲端運算，請切換到 AI 模式。
              </p>
            )}
          </div>
        )}

        {!tool.noFileInput && (
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          {showSocialPresets && (
            <div className="mb-4">
              <h3 className="mb-2 text-sm font-black text-[#0F172A]">社群尺寸</h3>
              <div className="flex flex-wrap gap-2">
                {socialPresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applySocialPreset(p)}
                    aria-pressed={activeSocialPreset === p.id}
                    title={
                      toolId === "img-resize"
                        ? `套用 ${p.width}×${p.height}px 精確尺寸`
                        : `套用 ${socialPresetRatio(p)} 裁切比例`
                    }
                    className={`min-h-11 rounded-full border-2 px-3.5 py-2 text-xs font-black transition ${
                      activeSocialPreset === p.id
                        ? "border-[#0284C7] bg-[#0284C7] text-white"
                        : "border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0284C7] hover:text-[#0284C7]"
                    }`}
                  >
                    {p.name} · {p.width}×{p.height}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">
                {toolId === "img-resize"
                  ? "點一下套用精確尺寸（輸出就是這個長寬）"
                  : "點一下套用裁切比例（依該比例置中裁切）"}
              </p>
            </div>
          )}
          <div className="mb-4 flex rounded-2xl bg-[#F1F5F9] p-1 border border-[#E2E8F0]">
            <button
              onClick={() => setMode("basic")}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${
                mode === "basic" ? "bg-white text-[#0F172A] shadow-xs" : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              標準模式
            </button>
            <button
              onClick={() => setMode("pro")}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${
                mode === "pro" ? "badge-pro text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              PRO 專業模式
            </button>
          </div>

          <div className="space-y-4">
            {activeParams.length === 0 && (
              <p className="text-sm font-medium text-[#475569]">此工具使用最佳化預設參數，直接開始處理即可。</p>
            )}
            {activeParams.map((p) => (
              <ParamField key={p.key} p={p} value={params[p.key]} onChange={(v) => { setActiveSocialPreset(null); setParams({ ...params, [p.key]: v }); }} />
            ))}
          </div>
        </div>
        )}

        {/* 全站免費試用活動橫幅 */}
        {campaign.isFreeTrial && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 font-bold">
            <div className="flex items-center gap-1.5 text-emerald-800">
              <Sparkles className="h-4 w-4 text-emerald-600" />
              全站功能免費試用中！
            </div>
            <p className="mt-1">本任務由全站營運活動全額贊助，結算點數為 0 點！</p>
          </div>
        )}

        {/* PRO 旗艦功能提示 */}
        {me && tool.requiresPro && !canPro && !campaign.isFreeTrial && (
          <div className="rounded-3xl border-2 border-purple-300 bg-purple-50 p-5 text-xs text-purple-950">
            <div className="flex items-center gap-2 font-black text-purple-900">
              <Sparkles className="h-4 w-4 text-purple-600" />
              PRO 旗艦專屬功能
            </div>
            <p className="mt-1.5 leading-relaxed">
              本次使用：<b>{cost} 點</b>。升級 PRO 會員享受優惠價只要 <b>{baseCost} 點</b>！
            </p>
            <Link href="/pricing" className="mt-2.5 inline-flex items-center gap-1 font-black text-purple-700 underline">
              升級 PRO 會員享受特惠價 ➔
            </Link>
          </div>
        )}

        {tool.comingSoon && (
          <div className="rounded-3xl border-2 border-amber-300 bg-amber-50 p-5 text-xs font-bold leading-relaxed text-amber-900">
            此工具尚未開放，敬請期待。PDF 加密功能正在準備中。
          </div>
        )}

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="mb-3 text-base font-black text-[#0F172A]">任務結算明細</h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between font-semibold text-[#334155]">
              <span>工具項目</span>
              <span className="font-bold text-[#0F172A]">{tool.name}</span>
            </div>
            {pricing.notes.length > 0 && !aiMode && (
              <div className="rounded-xl bg-[#F8FAFC] p-2.5 text-xs font-semibold text-[#0284C7] space-y-0.5 border border-[#E2E8F0]">
                {pricing.notes.map((note, idx) => (
                  <p key={idx}>• {note}</p>
                ))}
              </div>
            )}
            {aiMode && isTokenAi ? (
              <div className="rounded-xl bg-[#F5F3FF] p-2.5 border border-[#EDE9FE]">
                <TokenEstimateLine estimate={ocrEstimate} minPoints={tokenMinPoints} />
                {aiActualPoints !== null && (
                  <div className="mt-1">
                    <ActualPointsLine points={aiActualPoints} />
                  </div>
                )}
              </div>
            ) : aiMode && aiPricing ? (
              <div className="rounded-xl bg-[#F5F3FF] p-2.5 text-xs font-semibold text-[#7C3AED] space-y-0.5 border border-[#EDE9FE]">
                {aiPricing.notes.map((note, idx) => (
                  <p key={idx}>• {note}</p>
                ))}
              </div>
            ) : null}
            <div className="flex justify-between font-semibold text-[#334155]">
              <span>預估消耗點數</span>
              <span className={`font-black text-base ${!me || displayCost === 0 ? "text-emerald-600" : "text-[#0284C7]"}`}>
                {!me
                  ? "需登入"
                  : aiMode && isTokenAi
                    ? ocrEstimate
                      ? `預估約 ${ocrEstimate.estimatedPoints} 點`
                      : `${tokenMinPoints} 點起`
                    : displayCost === 0
                      ? "免費 (0 點)"
                      : `${displayCost} 點`}
              </span>
            </div>
            {memberNote && (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs font-bold text-amber-800 border border-amber-200">
                {memberNote}
              </p>
            )}
            <div className="flex justify-between font-semibold text-[#334155] border-t border-[#F1F5F9] pt-2">
              <span>您的目前餘額</span>
              <span className="font-black text-[#0F172A]">{me ? `${me.balance} 點` : "未登入"}</span>
            </div>
          </div>

          <button
            onClick={run}
            disabled={running || (!tool.noFileInput && !files.length) || tool.comingSoon}
            className="btn-shine mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0284C7] py-3.5 text-sm font-black text-white disabled:opacity-40 hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20"
          >
            {running ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
            {tool.comingSoon
              ? "尚未開放，敬請期待"
              : !me
                ? "請先登入才能使用"
                : aiMode && isTokenAi
                  ? `開始 AI 處理（${ocrEstimate ? `預估約 ${ocrEstimate.estimatedPoints} 點` : `${tokenMinPoints} 點起`}）`
                  : aiMode
                    ? `開始 AI 處理（消耗 ${displayCost} 點）`
                    : displayCost === 0
                      ? "開始處理（免費）"
                      : `開始處理（消耗 ${displayCost} 點）`}
          </button>
          {!me && (
            <p className="mt-2 text-center text-xs font-semibold text-[#475569]">
              <Link href="/login" className="text-[#0284C7] underline font-bold">登入帳號</Link> 後記錄任務歷史並扣點。
            </p>
          )}
          <p className="mt-1 text-center text-[11px] font-medium text-[#64748B]">任務成功才結算扣點，失敗即時退回。</p>
        </div>

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Save className="h-4 w-4 text-[#0284C7]" />
            常用自訂預設
          </h3>
          {me ? (
            <>
              <div className="flex gap-2">
                <input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="命名此組參數…"
                  className="flex-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] outline-none focus:border-[#0284C7]"
                />
                <button
                  onClick={savePreset}
                  className="min-h-11 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-black text-white hover:bg-[#0369A1]"
                >
                  儲存
                </button>
              </div>
              <div className="mt-3 space-y-1.5">
                {presets.length === 0 && <p className="text-xs font-medium text-[#64748B]">尚無預設，調好參數可一鍵存檔。</p>}
                {presets.map((p) => (
                  <div key={p.id} className="flex min-h-11 items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2 text-xs border border-[#E2E8F0]">
                    <button onClick={() => { setParams(p.params); setMode("pro"); }} className="truncate font-bold text-[#0F172A] hover:text-[#0284C7]">
                      {p.name}
                    </button>
                    <button onClick={() => deletePreset(p.id)} aria-label="刪除預設" className="flex min-h-11 min-w-11 items-center justify-center text-[#64748B] hover:text-red-500">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xs font-medium text-[#64748B]">登入後可隨時儲存常用專業參數。</p>
          )}
        </div>
      </aside>
    </div>
  );
}
