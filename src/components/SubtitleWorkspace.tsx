"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { UploadCloud, X, Download, Play, Loader2, CheckCircle2, AlertTriangle, Sparkles, Captions, Plus, Trash2, PencilLine, Languages } from "lucide-react";
import { getTool } from "@/lib/tools";
import { formatBytes, type OutFile } from "@/lib/engine";
import { transcribeVideo, burnSubtitles } from "@/lib/engine/subtitles";
import { toSRT, toVTT, clampProgress, validateSegments, SUPPORTED_LANGUAGES, type SubtitleSegment } from "@/lib/subtitles";
import { downloadBlob } from "@/lib/download";
import { calculateDynamicToolCost, type ActiveCampaignState } from "@/lib/pricing";
import { useJobRunner } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";
import { useTokenEstimate, useAiTokenMinPoints, TokenEstimateLine, ActualPointsLine } from "./token-pricing-ui";

interface Me { id: string; name: string; balance: number; canProMode: boolean; maxFileSizeMb: number; maxBatch: number; planName: string; planSlug: string; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }

type Step = "upload" | "transcribing" | "edit" | "exporting" | "done";

function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = (s % 60).toFixed(1).padStart(4, "0");
  return `${m}:${sec}`;
}

export function SubtitleWorkspace() {
  const tool = getTool("vid-subtitles")!;
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [vttUrl, setVttUrl] = useState("");
  const [step, setStep] = useState<Step>("upload");
  const [language, setLanguage] = useState("zh-TW");
  const [subtitleSize, setSubtitleSize] = useState<"small" | "medium" | "large">("medium");
  const [subtitlePosition, setSubtitlePosition] = useState<"bottom" | "top">("bottom");
  const [burnIn, setBurnIn] = useState(true);
  const [segments, setSegments] = useState<SubtitleSegment[]>([]);
  const [error, setError] = useState("");
  // AI 翻譯（字幕翻譯功能）：翻譯整份字幕，時間軸不變；成功才扣點。
  const [translateSettings, setTranslateSettings] = useState<{ enabled: boolean } | null>(null);
  const [targetLanguage, setTargetLanguage] = useState("en");
  const [translated, setTranslated] = useState<SubtitleSegment[] | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState("");
  const [translateActualPoints, setTranslateActualPoints] = useState<number | null>(null);
  const tokenMinPoints = useAiTokenMinPoints();
  // 工作狀態住在背景執行器（JobRunner，掛在 layout）：辨識與匯出
  // 都在背景跑，站內換頁不中斷；回到本頁就從這裡接回顯示。
  // 進度由它保證只升不降；辨識結果（segments）存在工作的 data 裡，
  // 回來後從那裡還原進編輯步驟。
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "vid-subtitles" ? runnerJob : null;
  const running = myJob?.status === "running";
  const progress = myJob?.progress ?? 0;
  const msg = myJob?.msg ?? "";
  const results = myJob?.status === "completed" ? myJob.results : [];
  const displayError = error || (myJob?.status === "failed" ? myJob.error ?? "" : "");
  // 回到本頁時，從已完成的工作還原辨識結果／匯出狀態。
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!myJob || myJob.status !== "completed" || !myJob.data) return;
    if (restoredKeyRef.current === myJob.key) return;
    restoredKeyRef.current = myJob.key;
    const data = myJob.data as { segments?: SubtitleSegment[]; exported?: boolean; burnInUsed?: boolean };
    if (data.segments) {
      setSegments(data.segments);
      refreshVtt(data.segments);
      setStep((s) => (s === "upload" ? "edit" : s));
    }
    if (typeof data.burnInUsed === "boolean") setBurnInUsed(data.burnInUsed);
    if (data.exported) setStep("done");
  }, [myJob]);
  const [burnInUsed, setBurnInUsed] = useState(true);
  const [me, setMe] = useState<Me | null>(null);
  const [campaign, setCampaign] = useState<ActiveCampaignState>({ isFreeTrial: false, discountPercent: 0 });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).then((d) => d && setMe(d.user)).catch(() => {});
    fetch("/api/campaigns").then((r) => (r.ok ? r.json() : null)).then((d) => d?.state && setCampaign(d.state)).catch(() => {});
    fetch("/api/features/public").then((r) => (r.ok ? r.json() : null)).then((d) => d?.subtitleTranslation && setTranslateSettings(d.subtitleTranslation)).catch(() => {});
  }, []);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); if (vttUrl) URL.revokeObjectURL(vttUrl); }, [videoUrl, vttUrl]);

  const maxMb = me?.maxFileSizeMb ?? 50;
  const canPro = me?.canProMode ?? false;
  const pricing = useMemo(
    () => calculateDynamicToolCost(tool, {}, 1, canPro, campaign),
    [tool, canPro, campaign]
  );
  const rawCost = pricing.totalCost;
  // 會員定價（與伺服器共用同一份計算）：會員日折扣／生日當天上限 10 點，取較低價、不疊加。
  const memberPricing = useMemo(() => applyMemberPricing({ planSlug: me?.planSlug ?? "free", baseCost: rawCost, birthdayToday: me?.isBirthdayToday ?? false, birthdayUsesLeft: me?.birthdayUsesLeft ?? 0 }), [me, rawCost]);
  const cost = memberPricing.finalCost;
  const memberNote = memberPricing.note;
  const translateEstimate = useTokenEstimate(
    segments.length ? { kind: "subtitle-translate", text: segments.map((seg) => seg.text).join("\n") } : null,
  );
  const translateEstimateLabel = translateEstimate
    ? `預估約 ${translateEstimate.estimatedPoints} 點`
    : `${tokenMinPoints} 點起`;

  function refreshVtt(segs: SubtitleSegment[]) {
    if (vttUrl) URL.revokeObjectURL(vttUrl);
    setVttUrl(URL.createObjectURL(new Blob([toVTT(segs)], { type: "text/vtt" })));
  }

  function pickFile(f: File) {
    if (f.size > maxMb * 1024 * 1024) { setError(`「${f.name}」超過 ${maxMb}MB 上限（目前方案：${me?.planName ?? "訪客"}）`); return; }
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|webm|mkv)$/i.test(f.name)) { setError("請選擇 MP4 / MOV / WebM 影片檔案"); return; }
    setError(""); dismissJob(); setSegments([]); setBurnInUsed(true);
    setFile(f);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(URL.createObjectURL(f));
    setStep("upload");
  }

  async function runTranscribe() {
    if (!file) { setError("請先選擇影片檔案"); return; }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    setStep("transcribing");
    const promise = startJob({
      toolId: "vid-subtitles",
      toolName: tool.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        // 辨識模型由內部固定指定，不向使用者顯示模型選項
        const segs = await transcribeVideo(file, { model: "base", language }, report);
        report(100, `辨識完成，共 ${segs.length} 句字幕`);
        return { outs: [], data: { segments: segs } };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    promise.then(({ data }) => {
      const segs = (data as { segments: SubtitleSegment[] }).segments;
      setSegments(segs);
      refreshVtt(segs);
      setStep("edit");
    }).catch(() => {
      setStep("upload");
    });
  }

  function updateSegment(i: number, patch: Partial<SubtitleSegment>) {
    const next = segments.map((s, x) => (x === i ? { ...s, ...patch } : s));
    setSegments(next);
    setTranslated(null);
    refreshVtt(next);
  }

  function removeSegment(i: number) {
    const next = segments.filter((_, x) => x !== i);
    setSegments(next);
    setTranslated(null);
    refreshVtt(next);
  }

  function addSegment() {
    const lastEnd = segments.length ? segments[segments.length - 1].end : 0;
    const next = [...segments, { start: lastEnd, end: lastEnd + 2, text: "" }];
    setSegments(next);
    setTranslated(null);
    refreshVtt(next);
  }

  async function runTranslate() {
    if (!segments.length) return;
    if (!me) { setTranslateError("請先登入才能使用 AI 翻譯"); return; }
    setTranslateError("");
    setTranslating(true);
    setTranslated(null);
    try {
      const res = await fetch("/api/subtitles/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segments, targetLanguage, sourceLanguage: language }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setTranslateError(data.error ?? "翻譯失敗，請稍後再試"); return; }
      setTranslated(data.segments as SubtitleSegment[]);
      setTranslateActualPoints(typeof data.creditsCharged === "number" ? data.creditsCharged : null);
      if (typeof data.balance === "number") setMe((m) => (m ? { ...m, balance: data.balance } : m));
    } catch {
      setTranslateError("網路連線失敗，請稍後再試。");
    } finally {
      setTranslating(false);
    }
  }

  async function runExport() {
    if (!file) { setError("請先選擇影片檔案"); return; }
    const errs = validateSegments(segments);
    if (errs.length) { setError(errs.join("；")); return; }
    if (me && me.balance < cost) { setError(`點數不足：本次匯出需要 ${cost} 點，目前餘額 ${me.balance} 點`); return; }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    setStep("exporting");
    let jid: string | null = null;
    let charged = cost;
    const promise = startJob({
      toolId: "vid-subtitles",
      toolName: tool.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: "vid-subtitles", inputNames: [file.name], inputSize: file.size, params: { language, subtitleSize, subtitlePosition, burnIn } }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        const { outs, burnInUsed: used } = await burnSubtitles(
          file,
          segments,
          { subtitleSize, subtitlePosition, burnIn, language },
          report,
        );
        const base = file.name.replace(/\.[^.]+$/, "");
        const all: OutFile[] = [
          ...outs,
          { name: `${base}.srt`, blob: new Blob([toSRT(segments)], { type: "text/plain" }) },
          { name: `${base}.vtt`, blob: new Blob([toVTT(segments)], { type: "text/vtt" }) },
        ];
        report(100, "匯出完成");
        // segments 一併存進工作資料：換頁回來後還能回到編輯步驟。
        return { outs: all, data: { exported: true, burnInUsed: used, segments } };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    // 伺服器任務結算掛在 promise 上：換頁後 continuation 照樣會跑。
    promise.then(({ outs, data }) => {
      setBurnInUsed((data as { burnInUsed: boolean }).burnInUsed);
      if (jid) {
        fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: outs.map((o) => o.name), outputSize: outs.reduce((a, o) => a + o.blob.size, 0) }),
        });
        setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
      }
      setStep("done");
    }).catch(async (e) => {
      const message = e instanceof Error ? e.message : "匯出失敗";
      setStep("edit");
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message }),
        }).catch(() => {});
      }
    });
  }

  const selectCls = "w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2.5 min-h-11 text-xs font-bold text-[#0F172A] outline-none transition focus:border-[#0284C7]";
  const stepLabel = step === "transcribing" ? "步驟 1 / 3：辨識語音" : step === "edit" ? "步驟 2 / 3：預覽與編輯字幕" : step === "exporting" || step === "done" ? "步驟 3 / 3：匯出影片" : "上傳影片開始";

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-5">
        <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Captions className="h-5 w-5 text-[#0284C7]" />
            {stepLabel}
          </div>
          <p className="mt-2 text-xs font-semibold leading-relaxed text-[#475569]">
            辨識在您的瀏覽器端執行，影片不上傳。系統會把說話內容轉成帶時間軸的字幕，
            匯出時維持原片解析度；想提升畫質請使用「影片畫質提升」工具。
            辨識準確度視音質而定；繁體中文是辨識後轉換的，極少數字可能轉換不準，請在匯出前檢查修正。
          </p>
        </div>

        <div
          onDragOver={(e) => { e.preventDefault(); }}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) pickFile(f); }}
          className="rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-white p-8 text-center transition hover:border-[#0284C7]"
        >
          <UploadCloud className="mx-auto h-12 w-12 text-[#0284C7]" />
          <p className="mt-3 text-base font-black text-[#0F172A]">拖放影片到這裡，或點擊選擇</p>
          <p className="mt-1 text-xs font-semibold text-[#475569]">MP4 / MOV / WebM · 單檔上限 {maxMb}MB（{me?.planName ?? "訪客"}）· 一次一部影片</p>
          <button onClick={() => inputRef.current?.click()} className="btn-shine mt-4 min-h-11 rounded-xl bg-[#0284C7] px-6 py-2.5 text-sm font-black text-white hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20">
            選擇影片
          </button>
          <input ref={inputRef} type="file" accept="video/*" className="hidden" onChange={(e) => e.target.files?.[0] && pickFile(e.target.files[0])} />
          {file && (
            <div className="mx-auto mt-4 flex max-w-md items-center gap-3 rounded-2xl bg-[#F8FAFC] p-3 text-left border border-[#E2E8F0]">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] text-xs font-black text-[#0284C7]">VIDEO</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-[#0F172A]">{file.name}</p>
                <p className="text-xs font-medium text-[#475569]">{formatBytes(file.size)}</p>
              </div>
              <button onClick={() => { setFile(null); setVideoUrl(""); setSegments([]); setStep("upload"); }} className="flex min-h-11 min-w-11 items-center justify-center text-[#64748B] hover:text-red-500"><X className="h-4 w-4" /></button>
            </div>
          )}
        </div>

        {file && step === "upload" && (
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
            <h3 className="mb-4 text-base font-black text-[#0F172A]">步驟 1：辨識設定</h3>
            <div>
              <label className="mb-1.5 block text-xs font-black text-[#0F172A]">說話語言（必填）</label>
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className={selectCls}>
                {SUPPORTED_LANGUAGES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">選錯語言辨識會大幅失真，請選擇影片說話的語言。首次使用需先下載，之後瀏覽器會快取；長片分段辨識，時間較長請耐心等候。</p>
            </div>
            <button onClick={runTranscribe} disabled={running} className="btn-shine mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0284C7] py-3.5 text-sm font-black text-white disabled:opacity-40 hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20">
              {running ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
              開始辨識語音（免費，瀏覽器端執行）
            </button>
          </div>
        )}

        {running && (
          <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-6 shadow-md">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-sm font-black text-[#0F172A]">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0284C7] text-white"><Loader2 className="h-3.5 w-3.5 animate-spin" /></span>
                <span>{msg || "處理中…"}</span>
              </div>
              <span className="rounded-full bg-[#0284C7] px-3 py-0.5 text-xs font-black text-white">{clampProgress(progress)}%</span>
            </div>
            <div className="relative h-4 overflow-hidden rounded-full bg-[#E2E8F0] shadow-inner p-0.5">
              <div className="relative h-full rounded-full bg-gradient-to-r from-[#0284C7] via-[#00D2FF] to-[#0284C7] transition-all duration-300" style={{ width: `${Math.max(5, clampProgress(progress))}%` }} />
            </div>
            <p className="mt-3 text-[11px] font-bold text-[#475569]">可以離開此頁面，工作會在背景繼續，右下角可隨時點回來看。下載與辨識都在本機執行，長片需要較長時間。</p>
          </div>
        )}

        {displayError && (
          <div className="flex gap-2.5 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm font-bold text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">{displayError}</div>
          </div>
        )}

        {(step === "edit" || step === "exporting" || step === "done") && segments.length > 0 && (
          <div className="space-y-5">
            {videoUrl && (
              <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
                <h3 className="mb-3 flex items-center gap-2 font-black text-[#0F172A]"><PencilLine className="h-4 w-4 text-[#0284C7]" /> 預覽（字幕軌已套用，可直接播放檢查）</h3>
                <video key={vttUrl} src={videoUrl} controls className="w-full rounded-2xl bg-black">
                  {vttUrl && <track kind="subtitles" src={vttUrl} srcLang={language} label="字幕" default />}
                </video>
                <p className="mt-2 text-[11px] font-medium text-[#64748B]">若瀏覽器沒有顯示字幕，請點播放器的 CC 按鈕開啟；匯出時字幕會燒錄進畫面（燒錄開啟時）。</p>
              </div>
            )}
            <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-black text-[#0F172A]">編輯字幕（{segments.length} 句）</h3>
                <button onClick={addSegment} className="flex min-h-11 items-center gap-1 rounded-xl border-2 border-[#0284C7] px-3 py-2.5 text-xs font-black text-[#0284C7] hover:bg-[#E0F2FE]">
                  <Plus className="h-3.5 w-3.5" /> 新增一句
                </button>
              </div>
              {language === "zh-TW" && <p className="mb-3 text-xs font-semibold text-[#475569]">繁體中文由辨識結果轉換而來，極少數字可能轉換不準，請檢查修正；時間可微調，結束時間必須大於開始時間。</p>}
              {language !== "zh-TW" && <p className="mb-3 text-xs font-semibold text-[#475569]">時間可微調，結束時間必須大於開始時間。</p>}
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {segments.map((s, i) => (
                  <div key={i} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="flex items-center gap-2">
                      <span className="w-8 shrink-0 text-center text-xs font-black text-[#0284C7]">{i + 1}</span>
                      <input type="number" step="0.1" min="0" value={s.start} onChange={(e) => updateSegment(i, { start: Number(e.target.value) })} className="w-20 rounded-lg border-2 border-[#CBD5E1] bg-white px-2 py-2.5 min-h-11 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]" aria-label="開始秒數" />
                      <span className="text-xs font-bold text-[#64748B]">→</span>
                      <input type="number" step="0.1" min="0" value={s.end} onChange={(e) => updateSegment(i, { end: Number(e.target.value) })} className="w-20 rounded-lg border-2 border-[#CBD5E1] bg-white px-2 py-2.5 min-h-11 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]" aria-label="結束秒數" />
                      <span className="text-[11px] font-bold text-[#64748B]">{fmtTime(s.start)} – {fmtTime(s.end)}</span>
                      <button onClick={() => removeSegment(i)} className="ml-auto flex min-h-11 min-w-11 items-center justify-center text-[#64748B] hover:text-red-500" aria-label="刪除這句"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <input type="text" value={s.text} onChange={(e) => updateSegment(i, { text: e.target.value })} className="mt-2 w-full rounded-lg border-2 border-[#CBD5E1] bg-white px-2.5 py-2.5 min-h-11 text-sm font-bold text-[#0F172A] outline-none focus:border-[#0284C7]" aria-label="字幕文字" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {(step === "edit" || step === "exporting" || step === "done") && segments.length > 0 && translateSettings?.enabled && (
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm">
            <h3 className="flex items-center gap-2 font-black text-[#0F172A]"><Languages className="h-4 w-4 text-[#0284C7]" /> AI 翻譯字幕</h3>
            <p className="mt-1.5 text-xs font-semibold leading-relaxed text-[#475569]">
              把整份字幕翻譯成另一種語言，時間軸不變。點數依實際用量計算，翻譯成功才扣點，失敗不扣點。
            </p>
            <div className="mt-1.5">
              <TokenEstimateLine estimate={translateEstimate} minPoints={tokenMinPoints} balance={me?.balance ?? null} />
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <select
                value={targetLanguage}
                onChange={(e) => { setTargetLanguage(e.target.value); setTranslated(null); }}
                className={`${selectCls} sm:flex-1`}
                aria-label="翻譯目標語言"
              >
                {SUPPORTED_LANGUAGES.filter((o) => o.value !== language).map((o) => (
                  <option key={o.value} value={o.value}>翻譯成{o.label}</option>
                ))}
              </select>
              <button
                onClick={runTranslate}
                disabled={translating || !me}
                className="btn-shine flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white disabled:opacity-40 hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20"
              >
                {translating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" />}
                {translating ? "翻譯中…" : `開始翻譯（${translateEstimateLabel}）`}
              </button>
            </div>
            {!me && (
              <p className="mt-2 text-xs font-semibold text-[#475569]">
                <Link href="/login" className="text-[#0284C7] underline font-bold">登入帳號</Link> 後才能使用 AI 翻譯。
              </p>
            )}
            {translateError && (
              <div className="mt-3 flex gap-2 rounded-2xl border-2 border-red-300 bg-red-50 p-3 text-sm font-bold text-red-800">
                <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
                <div className="flex-1">{translateError}</div>
              </div>
            )}
            {translated && translated.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-black text-[#0F172A]">
                    翻譯完成（{translated.length} 句，{SUPPORTED_LANGUAGES.find((o) => o.value === targetLanguage)?.label}）
                  </p>
                  {translateActualPoints !== null && <ActualPointsLine points={translateActualPoints} />}
                </div>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {translated.map((s, i) => (
                    <div key={i} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                      <p className="text-[11px] font-bold text-[#64748B]">{fmtTime(s.start)} – {fmtTime(s.end)}</p>
                      <p className="mt-0.5 text-sm font-bold text-[#0F172A]">{s.text}</p>
                      <p className="mt-0.5 text-xs font-medium text-[#64748B]">{segments[i]?.text ?? ""}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <button
                    onClick={() => downloadBlob(new Blob([toSRT(translated)], { type: "text/plain" }), `${(file?.name ?? "subtitles").replace(/\.[^.]+$/, "")}-translated.srt`)}
                    className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition"
                  >
                    <Download className="h-4 w-4" /> 下載翻譯 SRT
                  </button>
                  <button
                    onClick={() => downloadBlob(new Blob([toVTT(translated)], { type: "text/vtt" }), `${(file?.name ?? "subtitles").replace(/\.[^.]+$/, "")}-translated.vtt`)}
                    className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-[#0284C7] bg-white px-4 py-2.5 text-xs font-black text-[#0284C7] hover:bg-[#E0F2FE] transition"
                  >
                    <Download className="h-4 w-4" /> 下載翻譯 VTT
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {step === "done" && results.length > 0 && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              匯出完成，共 {results.length} 個檔案
            </div>
            {!burnInUsed && (
              <p className="mt-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 text-xs font-bold leading-relaxed text-amber-900">
                提醒：字幕燒錄失敗，已改用可開關的軟字幕 MP4 匯出（字幕存在獨立字幕軌，播放器需手動開啟字幕）。
                SRT / VTT 字幕檔可另外下載使用。
              </p>
            )}
            <div className="mt-3.5 space-y-2">
              {results.map((r, i) => (
                <div key={i} className="flex items-center justify-between rounded-2xl bg-white p-3.5 text-sm font-bold text-[#0F172A] border border-emerald-200 shadow-xs">
                  <span className="truncate mr-3">{r.name} · {formatBytes(r.blob.size)}</span>
                  <button onClick={() => downloadBlob(r.blob, r.name)} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs">
                    <Download className="h-4 w-4" /> 下載
                  </button>
                </div>
              ))}
            </div>
            <button onClick={async () => { const { default: JSZip } = await import("jszip"); const zip = new JSZip(); results.forEach((r) => zip.file(r.name, r.blob)); downloadBlob(await zip.generateAsync({ type: "blob" }), "fluxkit_subtitles.zip"); }} className="mt-3 w-full min-h-11 rounded-xl border-2 border-[#0284C7] bg-white py-2.5 text-sm font-black text-[#0284C7] hover:bg-[#E0F2FE]">
              全部打包為 ZIP 下載
            </button>
            <button onClick={() => { dismissJob(); setStep("edit"); }} className="mt-2 w-full min-h-11 rounded-xl border-2 border-[#E2E8F0] bg-white py-2.5 text-sm font-black text-[#0F172A] hover:border-[#0284C7]">
              回到編輯，改字幕後重新匯出
            </button>
          </div>
        )}
      </div>

      <aside className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="mb-4 text-base font-black text-[#0F172A]">步驟 3：匯出設定</h3>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-black text-[#0F172A]">字幕大小</label>
              <select value={subtitleSize} onChange={(e) => setSubtitleSize(e.target.value as "small" | "medium" | "large")} className={selectCls} disabled={step === "exporting"}>
                <option value="small">小</option>
                <option value="medium">中</option>
                <option value="large">大</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-black text-[#0F172A]">字幕位置</label>
              <select value={subtitlePosition} onChange={(e) => setSubtitlePosition(e.target.value as "bottom" | "top")} className={selectCls} disabled={step === "exporting"}>
                <option value="bottom">底部置中</option>
                <option value="top">頂部置中</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-[#0F172A] cursor-pointer">
              <input type="checkbox" checked={burnIn} onChange={(e) => setBurnIn(e.target.checked)} className="h-4 w-4 accent-[#0284C7]" disabled={step === "exporting"} />
              燒錄字幕進畫面（關閉則為可開關的軟字幕軌）
            </label>
          </div>
        </div>

        {campaign.isFreeTrial && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 font-bold">
            <div className="flex items-center gap-1.5 text-emerald-800"><Sparkles className="h-4 w-4 text-emerald-600" />全站功能免費試用中！</div>
            <p className="mt-1">本任務由全站營運活動全額贊助，結算點數為 0 點！</p>
          </div>
        )}

        {me && tool.requiresPro && !canPro && !campaign.isFreeTrial && (
          <div className="rounded-3xl border-2 border-purple-300 bg-purple-50 p-5 text-xs text-purple-950">
            <div className="flex items-center gap-2 font-black text-purple-900"><Sparkles className="h-4 w-4 text-purple-600" />PRO 旗艦專屬功能</div>
            <p className="mt-1.5 leading-relaxed">本次匯出：<b>{cost} 點</b>。升級 PRO 會員享受優惠價只要 <b>{pricing.baseCost} 點</b>！</p>
            <Link href="/pricing" className="mt-2.5 inline-flex items-center gap-1 font-black text-purple-700 underline">升級 PRO 會員享受特惠價 ➔</Link>
          </div>
        )}

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="mb-3 text-base font-black text-[#0F172A]">任務結算明細</h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between font-semibold text-[#334155]"><span>工具項目</span><span className="font-bold text-[#0F172A]">{tool.name}</span></div>
            {pricing.notes.length > 0 && (
              <div className="rounded-xl bg-[#F8FAFC] p-2.5 text-xs font-semibold text-[#0284C7] space-y-0.5 border border-[#E2E8F0]">
                {pricing.notes.map((note, idx) => <p key={idx}>• {note}</p>)}
              </div>
            )}
            <div className="flex justify-between font-semibold text-[#334155]">
              <span>預估消耗點數</span>
              <span className={`font-black text-base ${!me || cost === 0 ? "text-emerald-600" : "text-[#0284C7]"}`}>{!me ? "免費體驗" : cost === 0 ? "免費 (0 點)" : `${cost} 點`}</span>
            </div>
            {memberNote && (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs font-bold text-amber-800 border border-amber-200">{memberNote}</p>
            )}
            <div className="flex justify-between font-semibold text-[#334155] border-t border-[#F1F5F9] pt-2">
              <span>您的目前餘額</span>
              <span className="font-black text-[#0F172A]">{me ? `${me.balance} 點` : "未登入"}</span>
            </div>
          </div>
          <p className="mt-3 text-[11px] font-medium leading-relaxed text-[#64748B]">辨識步驟免費；點數只在匯出成功時結算，失敗即時退回。未登入為免費體驗，不記錄任務歷史。</p>
          <button onClick={runExport} disabled={running || !file || segments.length === 0 || step === "upload" || step === "transcribing"} className="btn-shine mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0284C7] py-3.5 text-sm font-black text-white disabled:opacity-40 hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20">
            {running ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
            {segments.length === 0 ? "請先完成語音辨識" : !me ? "匯出影片（免費體驗）" : cost === 0 ? "匯出影片（免費）" : `匯出影片（消耗 ${cost} 點）`}
          </button>
          {!me && <p className="mt-2 text-center text-xs font-semibold text-[#475569]"><Link href="/login" className="text-[#0284C7] underline font-bold">登入帳號</Link> 後記錄任務歷史並扣點。</p>}
        </div>
      </aside>
    </div>
  );
}
