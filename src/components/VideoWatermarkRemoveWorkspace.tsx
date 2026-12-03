// 影片去浮水印工作區：上傳 → 在影格上框出浮水印範圍 → 確認處理 → 完成。
// 引擎用 FFmpeg delogo（預設，以周圍像素插值抹除）或局部 boxblur。
// 誠實限制：只對整段影片固定在同一位置的小範圍浮水印有效；會移動的
// 浮水印、大面積標誌或壓在複雜畫面上的浮水印，抹除後一定看得出來。
// boxblur 會留下明顯的模糊塊，delogo 則可能在邊緣留下淡淡痕跡。
"use client";
import { useEffect, useRef, useState } from "react";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, Eraser } from "lucide-react";
import { StepIndicator } from "./SelectionStep";
import { captureVideoFrame, removeVideoWatermark, clampWatermarkRect, type WatermarkRect } from "@/lib/engine/watermark";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";

const WM_STEPS = ["上傳", "框出浮水印", "確認處理", "完成"];

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; }

type FracRect = { x: number; y: number; w: number; h: number };

export function VideoWatermarkRemoveWorkspace() {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [frame, setFrame] = useState<{ frameUrl: string; width: number; height: number; duration: number } | null>(null);
  const [rect, setRect] = useState<FracRect | null>(null);
  const [method, setMethod] = useState<"delogo" | "boxblur">("delogo");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ blob: Blob; url: string } | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [isFreeTrial, setIsFreeTrial] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: "create" | "move" | "resize"; start: { x: number; y: number }; orig: FracRect | null } | null>(null);
  const [dragPreview, setDragPreview] = useState<FracRect | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMe(d.user))
      .catch(() => {});
    fetch("/api/campaigns")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.state?.isFreeTrial && setIsFreeTrial(true))
      .catch(() => {});
  }, []);

  const isPro = me?.canProMode ?? false;
  const baseCost = 40;
  const cost = isFreeTrial ? 0 : (isPro ? baseCost : baseCost * 5);

  async function loadFile(f: File) {
    const maxMb = me?.maxFileSizeMb ?? 25;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    setFile(f); setResult(null); setError(""); setRect(null);
    try {
      const fr = await captureVideoFrame(f, 1);
      setFrame(fr);
      setStep(2);
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  function resetAll() {
    setFile(null); setFrame(null); setRect(null); setResult(null); setError("");
    setStep(1);
  }

  function framePos(e: React.PointerEvent): { x: number; y: number } {
    const el = frameRef.current!;
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1),
      y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1),
    };
  }

  function onPointerDown(e: React.PointerEvent) {
    if (step !== 2 || !frame) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = framePos(e);
    if (rect) {
      const hx = rect.x + rect.w, hy = rect.y + rect.h;
      // 右下角手把（約 24px 顯示距離，換算為比例）
      const tol = 24 / (frameRef.current?.getBoundingClientRect().width ?? 300);
      if (Math.abs(p.x - hx) < tol && Math.abs(p.y - hy) < tol) {
        dragRef.current = { mode: "resize", start: p, orig: rect };
        return;
      }
      if (p.x >= rect.x && p.x <= hx && p.y >= rect.y && p.y <= hy) {
        dragRef.current = { mode: "move", start: p, orig: rect };
        return;
      }
    }
    dragRef.current = { mode: "create", start: p, orig: null };
    setDragPreview({ x: p.x, y: p.y, w: 0, h: 0 });
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d || step !== 2) return;
    const p = framePos(e);
    if (d.mode === "create") {
      setDragPreview({
        x: Math.min(d.start.x, p.x),
        y: Math.min(d.start.y, p.y),
        w: Math.abs(p.x - d.start.x),
        h: Math.abs(p.y - d.start.y),
      });
    } else if (d.mode === "move" && d.orig) {
      const dx = p.x - d.start.x, dy = p.y - d.start.y;
      const nr = {
        x: Math.min(Math.max(d.orig.x + dx, 0), 1 - d.orig.w),
        y: Math.min(Math.max(d.orig.y + dy, 0), 1 - d.orig.h),
        w: d.orig.w, h: d.orig.h,
      };
      setRect(nr);
      setDragPreview(nr);
    } else if (d.mode === "resize" && d.orig) {
      const nr = {
        x: d.orig.x,
        y: d.orig.y,
        w: Math.min(Math.max(p.x - d.orig.x, 0.01), 1 - d.orig.x),
        h: Math.min(Math.max(p.y - d.orig.y, 0.01), 1 - d.orig.y),
      };
      setRect(nr);
      setDragPreview(nr);
    }
  }

  function onPointerUp() {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.mode === "create") {
      const pv = dragPreview;
      setDragPreview(null);
      if (pv && pv.w > 0.01 && pv.h > 0.01) setRect(pv);
      else setDragPreview(null);
    } else {
      setDragPreview(null);
    }
  }

  function rectToVideoPx(r: FracRect): WatermarkRect {
    if (!frame) throw new Error("尚未取得影片尺寸");
    return clampWatermarkRect(
      { x: Math.round(r.x * frame.width), y: Math.round(r.y * frame.height), w: Math.round(r.w * frame.width), h: Math.round(r.h * frame.height) },
      frame.width,
      frame.height,
    );
  }

  async function run() {
    if (!file || !frame || !rect) { setError("請先在影格上框出浮水印範圍"); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    const videoRect = rectToVideoPx(rect);
    setStep(3);
    setRunning(true); setError(""); setProgress(0); setMsg("FFmpeg 去浮水印中…");
    let jid: string | null = null;
    try {
      if (me) {
        const res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ toolId: "vid-watermark-remove", inputNames: [file.name], inputSize: file.size, params: { method, wmX: videoRect.x, wmY: videoRect.y, wmW: videoRect.w, wmH: videoRect.h } })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
        jid = data.job.id;
      }
      const out = await removeVideoWatermark(file, videoRect, { method, crf: 23, preset: "fast" }, (pct, m) => { setProgress(pct); setMsg(m); });
      setResult({ blob: out.blob, url: URL.createObjectURL(out.blob) });
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: [out.name], outputSize: out.blob.size })
        });
        setMe((m) => (m ? { ...m, balance: m.balance - cost } : m));
      }
      setProgress(100); setMsg("去浮水印完成");
      setStep(4);
    } catch (e) {
      const message = e instanceof Error ? e.message : "去浮水印失敗";
      setError(message);
      setStep(2);
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message })
        }).catch(() => {});
      }
    } finally { setRunning(false); }
  }

  const showRect = dragPreview ?? rect;

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <StepIndicator current={step} steps={WM_STEPS} />
          {step === 1 ? (
            <>
              <div className="mt-4 flex items-center justify-between">
                <h3 className="text-base font-black text-[#0F172A]">步驟 1：上傳影片</h3>
                <span className="badge-pro rounded-full px-2.5 py-0.5 text-[10px] font-black">PRO 旗艦</span>
              </div>
              <p className="mt-1 text-xs text-[#475569] font-medium">
                框出整段影片固定在同一位置的浮水印後抹除。只對小範圍、位置固定的浮水印有效；會移動的浮水印或大面積標誌，抹除後一定看得出來。
              </p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
                <UploadCloud className="h-12 w-12 text-[#0284C7]" />
                <span className="mt-3 text-sm font-black text-[#0F172A]">上傳有浮水印的影片</span>
                <span className="text-xs text-[#64748B] mt-0.5">支援 MP4 / MOV / WebM</span>
                <input type="file" accept="video/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
              </label>
            </>
          ) : frame ? (
            <>
              <h3 className="mt-4 text-base font-black text-[#0F172A]">
                {step === 2 ? "步驟 2：在影格上框出浮水印" : step === 3 ? "步驟 3：確認處理中…" : "步驟 4：完成"}
              </h3>
              <p className="mt-1 text-xs font-medium text-[#475569]">
                {step === 2
                  ? "在影格上拖曳框出浮水印，框住整個浮水印並留一點邊距；框內拖曳可移動，拖右下角可調整大小。只對整段影片固定在同一位置的浮水印有效。"
                  : step === 3
                    ? "已確認選取範圍，正在處理，稍候即可在下方看到結果。"
                    : "處理完成，請檢查浮水印區域。"}
              </p>
              <div
                ref={frameRef}
                className="relative mt-4 select-none overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-inner"
                style={{ touchAction: "none" }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              >
                <img src={frame.frameUrl} alt="影片影格預覽" className="block w-full" draggable={false} />
                {showRect && (
                  <div
                    className="pointer-events-none absolute border-2 border-dashed border-[#00D2FF] bg-[#00D2FF]/15"
                    style={{
                      left: `${showRect.x * 100}%`,
                      top: `${showRect.y * 100}%`,
                      width: `${showRect.w * 100}%`,
                      height: `${showRect.h * 100}%`,
                    }}
                  />
                )}
                {rect && step === 2 && (
                  <div
                    className="pointer-events-none absolute h-4 w-4 rounded-full border-2 border-white bg-[#00D2FF]"
                    style={{ left: `calc(${(rect.x + rect.w) * 100}% - 8px)`, top: `calc(${(rect.y + rect.h) * 100}% - 8px)` }}
                  />
                )}
              </div>
              {file && <p className="mt-2.5 text-xs font-bold text-[#475569]">{file.name} · {formatBytes(file.size)} · {frame.width}×{frame.height} · {frame.duration.toFixed(1)} 秒</p>}
              {!rect && step === 2 && (
                <p role="alert" className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-800">
                  請先選取要處理的範圍：在影格上拖曳框出浮水印所在的位置，才能繼續。
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2.5">
                {step === 2 && (
                  <>
                    <button
                      type="button"
                      onClick={run}
                      disabled={running || !rect}
                      title={!rect ? "請先選取要處理的範圍" : undefined}
                      className="btn-shine flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 hover:bg-[#0369A1] disabled:opacity-40"
                    >
                      {cost === 0 ? "確認選取，開始去浮水印" : `確認選取，開始去浮水印（${cost} 點）`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRect(null)}
                      disabled={!rect}
                      className="flex min-h-11 items-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40"
                    >
                      <RotateCcw className="h-4 w-4" /> 清除框選
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={resetAll}
                  className="flex min-h-11 items-center rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  換一部影片
                </button>
              </div>
            </>
          ) : null}
        </div>

        {running && (
          <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-6 shadow-md">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-sm font-black text-[#0F172A]">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0284C7] text-white">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </span>
                <span>{msg || "處理中…"}</span>
              </div>
              <span className="rounded-full bg-[#0284C7] px-3 py-0.5 text-xs font-black text-white shadow-xs">{progress}%</span>
            </div>
            <div className="relative h-4 overflow-hidden rounded-full bg-[#E2E8F0] shadow-inner p-0.5">
              <div className="relative h-full rounded-full bg-gradient-to-r from-[#0284C7] via-[#00D2FF] to-[#0284C7] transition-all duration-300 ease-out" style={{ width: `${Math.max(5, progress)}%` }} />
            </div>
          </div>
        )}

        {error && (
          <div className="flex gap-2.5 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm font-bold text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">{error}</div>
          </div>
        )}

        {result && step === 4 && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              去浮水印完成（{formatBytes(result.blob.size)}）
            </div>
            <video src={result.url} controls className="mt-3.5 block w-full rounded-2xl bg-black" />
            <p className="mt-3 text-xs font-medium text-[#475569]">
              {method === "delogo"
                ? "delogo 是以周圍像素插值抹除，小範圍、背景單純時最乾淨；邊緣若仍有淡淡痕跡，可改用局部模糊再試一次。"
                : "局部模糊會在原浮水印位置留下一塊明顯的模糊區域，這是預期效果，不是處理失敗。"}
            </p>
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, file!.name.replace(/\.[^.]+$/, "") + "_nowm.mp4")}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs"
              >
                <Download className="h-4 w-4" /> 下載去浮水印成果
              </button>
              <button
                onClick={() => { setResult(null); setError(""); setStep(2); }}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-5 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <RotateCcw className="h-4 w-4" /> 調整框選重試
              </button>
            </div>
          </div>
        )}
      </div>

      <aside className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <Eraser className="h-4 w-4 text-[#0284C7]" />
            去浮水印設定
          </h3>
          <div>
            <span className="mb-1 block text-xs font-black text-[#0F172A]">抹除方式</span>
            <div className="flex rounded-2xl border border-[#E2E8F0] bg-white p-1">
              <button
                onClick={() => setMethod("delogo")}
                className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${method === "delogo" ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
              >
                插值抹除（推薦）
              </button>
              <button
                onClick={() => setMethod("boxblur")}
                className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${method === "boxblur" ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
              >
                局部模糊
              </button>
            </div>
            <p className="mt-2 text-xs font-medium leading-relaxed text-[#475569]">
              {method === "delogo"
                ? "插值抹除：用周圍畫素估算填補，小範圍、背景單純時最自然。"
                : "局部模糊：把框內畫面模糊，浮水印看不見，但會留下一塊明顯的模糊區域。"}
            </p>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-xs font-medium leading-relaxed text-[#475569]">
            <li>只對整段影片固定在同一位置的浮水印有效。</li>
            <li>會移動的浮水印、大面積標誌、壓在複雜畫面上的浮水印，抹除後一定看得出來。</li>
            <li>音訊原樣保留，不重新編碼。</li>
          </ul>
          <div className="border-t border-[#F1F5F9] pt-3 text-xs space-y-1.5">
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>任務點數</span>
              <span className="font-black text-[#0284C7]">{me ? `${cost} 點` : "免費體驗"}</span>
            </div>
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>目前餘額</span>
              <span className="font-black text-[#0F172A]">{me ? `${me.balance} 點` : "未登入"}</span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
