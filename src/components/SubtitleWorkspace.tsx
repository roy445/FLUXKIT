"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { UploadCloud, X, Download, Play, Loader2, CheckCircle2, AlertTriangle, Sparkles, Captions, Plus, Trash2, PencilLine } from "lucide-react";
import { getTool } from "@/lib/tools";
import { formatBytes, type OutFile } from "@/lib/engine";
import { transcribeVideo, burnSubtitles } from "@/lib/engine/subtitles";
import { toSRT, toVTT, validateSegments, type SubtitleSegment } from "@/lib/subtitles";
import { downloadBlob } from "@/lib/download";
import { calculateDynamicToolCost, type ActiveCampaignState } from "@/lib/pricing";

interface Me { id: string; name: string; balance: number; canProMode: boolean; maxFileSizeMb: number; maxBatch: number; planName: string; }

type Step = "upload" | "transcribing" | "edit" | "exporting" | "done";

const LANGUAGE_OPTIONS = [
  { value: "zh", label: "中文（國語）" },
  { value: "en", label: "英文" },
  { value: "ja", label: "日文" },
  { value: "ko", label: "韓文" },
  { value: "yue", label: "廣東話" },
];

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
  const [language, setLanguage] = useState("zh");
  const [model, setModel] = useState<"tiny" | "base">("base");
  const [resolution, setResolution] = useState("1080p");
  const [subtitleSize, setSubtitleSize] = useState<"small" | "medium" | "large">("medium");
  const [subtitlePosition, setSubtitlePosition] = useState<"bottom" | "top">("bottom");
  const [denoise, setDenoise] = useState(true);
  const [sharpen, setSharpen] = useState(0.8);
  const [burnIn, setBurnIn] = useState(true);
  const [segments, setSegments] = useState<SubtitleSegment[]>([]);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<OutFile[]>([]);
  const [burnInUsed, setBurnInUsed] = useState(true);
  const [me, setMe] = useState<Me | null>(null);
  const [campaign, setCampaign] = useState<ActiveCampaignState>({ isFreeTrial: false, discountPercent: 0 });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).then((d) => d && setMe(d.user)).catch(() => {});
    fetch("/api/campaigns").then((r) => (r.ok ? r.json() : null)).then((d) => d?.state && setCampaign(d.state)).catch(() => {});
  }, []);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); if (vttUrl) URL.revokeObjectURL(vttUrl); }, [videoUrl, vttUrl]);

  const maxMb = me?.maxFileSizeMb ?? 25;
  const canPro = me?.canProMode ?? false;
  const pricing = useMemo(
    () => calculateDynamicToolCost(tool, { resolution }, 1, canPro, campaign),
    [tool, resolution, canPro, campaign]
  );
  const cost = pricing.totalCost;

  function refreshVtt(segs: SubtitleSegment[]) {
    if (vttUrl) URL.revokeObjectURL(vttUrl);
    setVttUrl(URL.createObjectURL(new Blob([toVTT(segs)], { type: "text/vtt" })));
  }

  function pickFile(f: File) {
    if (f.size > maxMb * 1024 * 1024) { setError(`「${f.name}」超過 ${maxMb}MB 上限（目前方案：${me?.planName ?? "訪客"}）`); return; }
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|webm|mkv)$/i.test(f.name)) { setError("請選擇 MP4 / MOV / WebM 影片檔案"); return; }
    setError(""); setResults([]); setSegments([]); setBurnInUsed(true);
    setFile(f);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(URL.createObjectURL(f));
    setStep("upload");
  }

  async function runTranscribe() {
    if (!file) { setError("請先選擇影片檔案"); return; }
    setRunning(true); setError(""); setProgress(0); setStep("transcribing");
    try {
      const segs = await transcribeVideo(file, { model, language }, (pct, m) => { setProgress(pct); setMsg(m); });
      setSegments(segs);
      refreshVtt(segs);
      setStep("edit");
      setProgress(100); setMsg(`辨識完成，共 ${segs.length} 句字幕`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "語音辨識失敗");
      setStep("upload");
    } finally { setRunning(false); }
  }

  function updateSegment(i: number, patch: Partial<SubtitleSegment>) {
    const next = segments.map((s, x) => (x === i ? { ...s, ...patch } : s));
    setSegments(next);
    refreshVtt(next);
  }

  function removeSegment(i: number) {
    const next = segments.filter((_, x) => x !== i);
    setSegments(next);
    refreshVtt(next);
  }

  function addSegment() {
    const lastEnd = segments.length ? segments[segments.length - 1].end : 0;
    const next = [...segments, { start: lastEnd, end: lastEnd + 2, text: "" }];
    setSegments(next);
    refreshVtt(next);
  }

  async function runExport() {
    if (!file) { setError("請先選擇影片檔案"); return; }
    const errs = validateSegments(segments);
    if (errs.length) { setError(errs.join("；")); return; }
    if (me && me.balance < cost) { setError(`點數不足：本次匯出需要 ${cost} 點，目前餘額 ${me.balance} 點`); return; }
    setRunning(true); setError(""); setResults([]); setProgress(0); setStep("exporting");
    let jid: string | null = null;
    try {
      if (me) {
        const res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ toolId: "vid-subtitles", inputNames: [file.name], inputSize: file.size, params: { language, model, resolution, subtitleSize, subtitlePosition, denoise, burnIn } }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
        jid = data.job.id;
      }
      const { outs, burnInUsed: used } = await burnSubtitles(
        file,
        segments,
        { resolution: resolution as "original" | "1080p" | "2k" | "4k", denoise, sharpen, subtitleSize, subtitlePosition, burnIn, language },
        (pct, m) => { setProgress(pct); setMsg(m); }
      );
      setBurnInUsed(used);
      const base = file.name.replace(/\.[^.]+$/, "");
      const all: OutFile[] = [
        ...outs,
        { name: `${base}.srt`, blob: new Blob([toSRT(segments)], { type: "text/plain" }) },
        { name: `${base}.vtt`, blob: new Blob([toVTT(segments)], { type: "text/vtt" }) },
      ];
      setResults(all);
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: all.map((o) => o.name), outputSize: all.reduce((a, o) => a + o.blob.size, 0) }),
        });
        setMe((m) => (m ? { ...m, balance: m.balance - cost } : m));
      }
      setProgress(100); setMsg("匯出完成");
      setStep("done");
    } catch (e) {
      const message = e instanceof Error ? e.message : "匯出失敗";
      setError(message);
      setStep("edit");
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message }),
        }).catch(() => {});
      }
    } finally { setRunning(false); }
  }

  const selectCls = "w-full rounded-xl border-2 border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] outline-none transition focus:border-[#0284C7]";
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
            辨識在您的瀏覽器端執行，影片不上傳。Whisper 會把說話內容轉成帶時間軸的字幕；
            畫質提升為 Lanczos 插值升頻＋去噪＋銳化，不是 AI 重建，無法還原原片沒有的細節。
            辨識準確度視音質而定，中文可能辨識為簡體，請在匯出前檢查並修正。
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
          <button onClick={() => inputRef.current?.click()} className="btn-shine mt-4 rounded-xl bg-[#0284C7] px-6 py-2.5 text-sm font-black text-white hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20">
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
              <button onClick={() => { setFile(null); setVideoUrl(""); setSegments([]); setStep("upload"); }} className="p-1.5 text-[#64748B] hover:text-red-500"><X className="h-4 w-4" /></button>
            </div>
          )}
        </div>

        {file && step === "upload" && (
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
            <h3 className="mb-4 text-base font-black text-[#0F172A]">步驟 1：辨識設定</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-black text-[#0F172A]">說話語言（必填）</label>
                <select value={language} onChange={(e) => setLanguage(e.target.value)} className={selectCls}>
                  {LANGUAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">選錯語言辨識會大幅失真；本工具不提供自動偵測（未指定語言時 Whisper 預設為英文）。</p>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-black text-[#0F172A]">辨識模型</label>
                <select value={model} onChange={(e) => setModel(e.target.value as "tiny" | "base")} className={selectCls}>
                  <option value="base">base 平衡（推薦，約 74MB）</option>
                  <option value="tiny">tiny 快速（約 39MB，準確度較低）</option>
                </select>
                <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">首次使用需下載模型，之後瀏覽器會快取；長片分段辨識，時間較長請耐心等候。</p>
              </div>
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
              <span className="rounded-full bg-[#0284C7] px-3 py-0.5 text-xs font-black text-white">{progress}%</span>
            </div>
            <div className="relative h-4 overflow-hidden rounded-full bg-[#E2E8F0] shadow-inner p-0.5">
              <div className="relative h-full rounded-full bg-gradient-to-r from-[#0284C7] via-[#00D2FF] to-[#0284C7] transition-all duration-300" style={{ width: `${Math.max(5, progress)}%` }} />
            </div>
            <p className="mt-3 text-[11px] font-bold text-[#475569]">請勿關閉視窗；模型下載與辨識都在本機執行，長片需要較長時間。</p>
          </div>
        )}

        {error && (
          <div className="flex gap-2.5 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm font-bold text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">{error}</div>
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
                <button onClick={addSegment} className="flex items-center gap-1 rounded-xl border-2 border-[#0284C7] px-3 py-1.5 text-xs font-black text-[#0284C7] hover:bg-[#E0F2FE]">
                  <Plus className="h-3.5 w-3.5" /> 新增一句
                </button>
              </div>
              <p className="mb-3 text-xs font-semibold text-[#475569]">中文常被辨識為簡體字，請改為繁體再匯出；時間可微調，結束時間必須大於開始時間。</p>
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {segments.map((s, i) => (
                  <div key={i} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="flex items-center gap-2">
                      <span className="w-8 shrink-0 text-center text-xs font-black text-[#0284C7]">{i + 1}</span>
                      <input type="number" step="0.1" min="0" value={s.start} onChange={(e) => updateSegment(i, { start: Number(e.target.value) })} className="w-20 rounded-lg border-2 border-[#CBD5E1] bg-white px-2 py-1 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]" aria-label="開始秒數" />
                      <span className="text-xs font-bold text-[#64748B]">→</span>
                      <input type="number" step="0.1" min="0" value={s.end} onChange={(e) => updateSegment(i, { end: Number(e.target.value) })} className="w-20 rounded-lg border-2 border-[#CBD5E1] bg-white px-2 py-1 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]" aria-label="結束秒數" />
                      <span className="text-[11px] font-bold text-[#64748B]">{fmtTime(s.start)} – {fmtTime(s.end)}</span>
                      <button onClick={() => removeSegment(i)} className="ml-auto p-1.5 text-[#64748B] hover:text-red-500" aria-label="刪除這句"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <input type="text" value={s.text} onChange={(e) => updateSegment(i, { text: e.target.value })} className="mt-2 w-full rounded-lg border-2 border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm font-bold text-[#0F172A] outline-none focus:border-[#0284C7]" aria-label="字幕文字" />
                  </div>
                ))}
              </div>
            </div>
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
                  <button onClick={() => downloadBlob(r.blob, r.name)} className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs">
                    <Download className="h-4 w-4" /> 下載
                  </button>
                </div>
              ))}
            </div>
            <button onClick={async () => { const { default: JSZip } = await import("jszip"); const zip = new JSZip(); results.forEach((r) => zip.file(r.name, r.blob)); downloadBlob(await zip.generateAsync({ type: "blob" }), "fluxkit_subtitles.zip"); }} className="mt-3 w-full rounded-xl border-2 border-[#0284C7] bg-white py-2.5 text-sm font-black text-[#0284C7] hover:bg-[#E0F2FE]">
              全部打包為 ZIP 下載
            </button>
            <button onClick={() => { setStep("edit"); setResults([]); }} className="mt-2 w-full rounded-xl border-2 border-[#E2E8F0] bg-white py-2.5 text-sm font-black text-[#0F172A] hover:border-[#0284C7]">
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
              <label className="mb-1.5 block text-xs font-black text-[#0F172A]">畫質目標解析度</label>
              <select value={resolution} onChange={(e) => setResolution(e.target.value)} className={selectCls} disabled={step === "exporting"}>
                <option value="1080p">1080p Full HD（1920×1080）</option>
                <option value="2k">2K QHD（2560×1440）</option>
                <option value="4k">4K UHD（3840×2160）</option>
                <option value="original">維持原片尺寸</option>
              </select>
              <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">Lanczos 插值升頻＋去噪＋銳化，非 AI 重建；4K 檔案較大、耗時較久。</p>
            </div>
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
              <input type="checkbox" checked={denoise} onChange={(e) => setDenoise(e.target.checked)} className="h-4 w-4 accent-[#0284C7]" disabled={step === "exporting"} />
              去噪（平滑壓縮噪點與雜訊）
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-[#0F172A] cursor-pointer">
              <input type="checkbox" checked={burnIn} onChange={(e) => setBurnIn(e.target.checked)} className="h-4 w-4 accent-[#0284C7]" disabled={step === "exporting"} />
              燒錄字幕進畫面（關閉則為可開關的軟字幕軌）
            </label>
            {canPro && (
              <div>
                <label className="mb-1.5 block text-xs font-black text-[#0F172A]">銳化強度（PRO）：{sharpen.toFixed(1)}</label>
                <input type="range" min="0" max="1.5" step="0.1" value={sharpen} onChange={(e) => setSharpen(Number(e.target.value))} className="w-full accent-[#0284C7]" disabled={step === "exporting"} />
              </div>
            )}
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
