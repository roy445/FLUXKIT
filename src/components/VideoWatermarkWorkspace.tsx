// 影片加浮水印工作區：上傳 → 在影格預覽上拖曳定位、調整大小與透明度 →
// 確認預覽 → 生成最終版（FFmpeg overlay）。預覽用影格截圖，位置與大小
// 以影格比例換算回影片像素；點數只在成功生成最終版時才扣。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, Type } from "lucide-react";
import { StepIndicator } from "./SelectionStep";
import { captureVideoFrame, renderTextWatermarkPNG, addVideoWatermark } from "@/lib/engine/watermark";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { getTool } from "@/lib/tools";
import { useJobRunner } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";
import {
  brandKitPositionToVideoFraction,
  brandKitToWatermark,
  type BrandKitPosition,
} from "@/lib/personalization";

const VID_WM_TOOL = getTool("vid-watermark")!;

const WM_STEPS = ["上傳", "調整浮水印", "確認預覽", "完成"];

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; planSlug: string; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }

export function VideoWatermarkWorkspace() {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [frame, setFrame] = useState<{ frameUrl: string; width: number; height: number; duration: number } | null>(null);
  const [text, setText] = useState("FLUXKIT");
  const [sizePct, setSizePct] = useState(6); // 字高佔影片高度的 %
  const [color, setColor] = useState("#ffffff");
  const [opacity, setOpacity] = useState(0.6);
  const [angle, setAngle] = useState(0);
  // 浮水印中心點（影格比例 0–1）
  const [pos, setPos] = useState({ x: 0.5, y: 0.85 });
  const [error, setError] = useState("");
  // 工作狀態住在背景執行器（JobRunner，掛在 layout）：FFmpeg 燒錄在背景跑，
  // 站內換頁不中斷；回到本頁就從這裡接回顯示。生成結果 blob 存在
  // 工作的 results 裡；進度由它保證只升不降。
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "vid-watermark" ? runnerJob : null;
  const running = myJob?.status === "running";
  const progress = myJob?.progress ?? 0;
  const msg = myJob?.msg ?? "";
  const displayError = error || (myJob?.status === "failed" ? myJob.error ?? "" : "");
  const resultBlob = myJob?.status === "completed" ? myJob.results[0]?.blob ?? null : null;
  const resultUrl = useMemo(() => (resultBlob ? URL.createObjectURL(resultBlob) : null), [resultBlob]);
  const result = resultBlob && resultUrl ? { blob: resultBlob, url: resultUrl } : null;
  // 回到本頁時，從已完成／進行中的工作還原步驟。
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!myJob) return;
    if (myJob.status === "running") { setStep((s) => (s === 1 ? 3 : s)); return; }
    if (myJob.status === "completed" && restoredKeyRef.current !== myJob.key) {
      restoredKeyRef.current = myJob.key;
      setStep(4);
    }
  }, [myJob]);
  const [me, setMe] = useState<Me | null>(null);
  const [isFreeTrial, setIsFreeTrial] = useState(false);
  // 品牌工具箱預設（僅功能開啟時）：文字／位置／不透明度。
  // 只有使用者還沒動過的欄位才套用一次，套用後仍可自由修改。
  const [brandKit, setBrandKit] = useState<{ text: string | null; opacity: number | null; position: BrandKitPosition | null } | null>(null);
  const [kitApplied, setKitApplied] = useState(false);
  const textTouchedRef = useRef(false);
  const opacityTouchedRef = useRef(false);
  const posTouchedRef = useRef(false);
  const kitAppliedRef = useRef(false);
  const dragRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMe(d.user))
      .catch(() => {});
    fetch("/api/campaigns")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.state?.isFreeTrial && setIsFreeTrial(true))
      .catch(() => {});
    fetch("/api/brand-kit")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.enabled && d?.kit && setBrandKit(brandKitToWatermark(d.kit)))
      .catch(() => {});
  }, []);

  // 品牌工具箱載入後套用一次（只動使用者還沒改過的欄位）。
  useEffect(() => {
    if (!brandKit || kitAppliedRef.current) return;
    kitAppliedRef.current = true;
    let applied = false;
    if (brandKit.text && !textTouchedRef.current) { setText(brandKit.text); applied = true; }
    if (brandKit.opacity !== null && !opacityTouchedRef.current) { setOpacity(brandKit.opacity); applied = true; }
    if (brandKit.position && !posTouchedRef.current) {
      setPos(brandKitPositionToVideoFraction(brandKit.position));
      applied = true;
    }
    if (applied) setKitApplied(true);
  }, [brandKit]);

  const isPro = me?.canProMode ?? false;
  const baseCost = 30;
  const rawCost = isFreeTrial ? 0 : (isPro ? baseCost : baseCost * 5);
  // 會員定價（與伺服器共用同一份計算）：會員日折扣／生日當天上限 10 點，取較低價、不疊加。
  const memberPricing = useMemo(() => applyMemberPricing({ planSlug: me?.planSlug ?? "free", baseCost: rawCost, birthdayToday: me?.isBirthdayToday ?? false, birthdayUsesLeft: me?.birthdayUsesLeft ?? 0 }), [me, rawCost]);
  const cost = memberPricing.finalCost;
  const memberNote = memberPricing.note;

  async function loadFile(f: File) {
    const maxMb = me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    setFile(f); dismissJob(); setError("");
    try {
      const fr = await captureVideoFrame(f, 1);
      setFrame(fr);
      setStep(2);
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  function resetAll() {
    setFile(null); setFrame(null); dismissJob(); setError("");
    setStep(1);
  }

  function framePos(e: React.PointerEvent): { x: number; y: number } {
    const el = frameRef.current!;
    const rect = el.getBoundingClientRect();
    return {
      x: Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1),
      y: Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1),
    };
  }

  function onPointerDown(e: React.PointerEvent) {
    if (step !== 2 || !frame) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = framePos(e);
    dragRef.current = true;
    dragOffsetRef.current = { x: p.x - pos.x, y: p.y - pos.y };
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragRef.current || step !== 2) return;
    posTouchedRef.current = true;
    const p = framePos(e);
    setPos({
      x: Math.min(Math.max(p.x - dragOffsetRef.current.x, 0), 1),
      y: Math.min(Math.max(p.y - dragOffsetRef.current.y, 0), 1),
    });
  }

  function onPointerUp() {
    dragRef.current = false;
  }

  async function generateFinal() {
    if (!file || !frame) { setError("請先上傳影片"); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    let jid: string | null = null;
    let charged = cost;
    const promise = startJob({
      toolId: "vid-watermark",
      toolName: VID_WM_TOOL.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: "vid-watermark", inputNames: [file.name], inputSize: file.size, params: { wmText: text, wmSizePct: sizePct, wmColor: color, wmOpacity: opacity, wmAngle: angle, wmX: pos.x, wmY: pos.y } })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        report(5, "產生浮水印圖層…");
        const fontPx = Math.max(10, Math.round((sizePct / 100) * frame.height));
        const png = await renderTextWatermarkPNG(text || "FLUXKIT", { fontSizePx: fontPx, color, opacity, angleDeg: angle });
        // PNG 尺寸：以圖片中心對齊拖曳的中心點
        const pngUrl = URL.createObjectURL(png);
        const pngImg = new Image();
        await new Promise<void>((res, rej) => { pngImg.onload = () => res(); pngImg.onerror = rej; pngImg.src = pngUrl; });
        URL.revokeObjectURL(pngUrl);
        const x = Math.round(pos.x * frame.width - pngImg.naturalWidth / 2);
        const y = Math.round(pos.y * frame.height - pngImg.naturalHeight / 2);
        report(10, "FFmpeg 燒錄浮水印中…");
        const out = await addVideoWatermark(file, png, x, y, { crf: 23, preset: "fast" }, report);
        report(100, "加浮水印完成");
        return { outs: [out] };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    // 伺服器任務結算掛在 promise 上：換頁後 continuation 照樣會跑。
    promise.then(({ outs }) => {
      if (jid) {
        fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: outs.map((o) => o.name), outputSize: outs.reduce((a, o) => a + o.blob.size, 0) })
        });
        setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
      }
      setStep(4);
    }).catch(async (e) => {
      const message = e instanceof Error ? e.message : "生成失敗";
      setError(message);
      setStep(2);
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message })
        }).catch(() => {});
      }
    });
  }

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
              <p className="mt-1 text-xs text-[#475569] font-medium">在影片上任意位置加上文字浮水印，整段影片都會帶上同一浮水印。</p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
                <UploadCloud className="h-12 w-12 text-[#0284C7]" />
                <span className="mt-3 text-sm font-black text-[#0F172A]">上傳要加浮水印的影片</span>
                <span className="text-xs text-[#64748B] mt-0.5">支援 MP4 / MOV / WebM</span>
                <input type="file" accept="video/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
              </label>
            </>
          ) : frame ? (
            <>
              <h3 className="mt-4 text-base font-black text-[#0F172A]">
                {step === 2 ? "步驟 2：拖曳調整浮水印位置與大小" : step === 3 ? "步驟 3：確認預覽" : "步驟 4：完成"}
              </h3>
              <p className="mt-1 text-xs font-medium text-[#475569]">
                {step === 2
                  ? "直接拖曳浮水印移動位置，用右側滑桿調整大小與透明度。預覽是第 1 秒的影格，最終版整段影片都會帶上同一浮水印。"
                  : step === 3
                    ? "請檢查浮水印的位置、大小與透明度，確認無誤後再生成最終版。生成後才會扣點。"
                    : "最終版已生成，點數已扣除。"}
              </p>
              <div
                ref={frameRef}
                className="relative mt-4 select-none overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-inner"
                style={{ touchAction: "none", containerType: "inline-size" }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              >
                <img src={frame.frameUrl} alt="影片影格預覽" className="block w-full" draggable={false} />
                <div
                  className="absolute cursor-move whitespace-nowrap font-black"
                  style={{
                    left: `${pos.x * 100}%`,
                    top: `${pos.y * 100}%`,
                    transform: `translate(-50%, -50%) rotate(${angle}deg)`,
                    // 字高佔影片高度 sizePct%：cqw 以容器寬度為準，依長寬比換算
                    fontSize: `${((sizePct * frame.height) / frame.width).toFixed(2)}cqw`,
                    color,
                    opacity,
                  }}
                >
                  {text || "FLUXKIT"}
                </div>
              </div>
              {file && <p className="mt-2.5 text-xs font-bold text-[#475569]">{file.name} · {formatBytes(file.size)} · {frame.width}×{frame.height} · {frame.duration.toFixed(1)} 秒</p>}
              <div className="mt-4 flex flex-wrap gap-2.5">
                {step === 2 && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="btn-shine flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 hover:bg-[#0369A1]"
                  >
                    確認預覽
                  </button>
                )}
                {step === 3 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="flex min-h-11 items-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      <RotateCcw className="h-4 w-4" /> 回去調整
                    </button>
                    <button
                      type="button"
                      onClick={generateFinal}
                      disabled={running}
                      className="btn-shine flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 hover:bg-[#0369A1] disabled:opacity-40"
                    >
                      {running ? (
                        <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> 生成最終版中…</span>
                      ) : cost === 0 ? "生成最終版（免費）" : `生成最終版（消耗 ${cost} 點）`}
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

            <div className="mt-3 flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#00D2FF] animate-ping" />
                FFmpeg 燒錄浮水印中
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

        {result && step === 4 && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              浮水印已加上（{formatBytes(result.blob.size)}）
            </div>
            <video src={result.url} controls className="mt-3.5 block w-full rounded-2xl bg-black" />
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, (myJob?.inputNames[0] ?? file?.name ?? "video").replace(/\.[^.]+$/, "") + "_wm.mp4")}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs"
              >
                <Download className="h-4 w-4" /> 下載最終版
              </button>
            </div>
          </div>
        )}
      </div>

      <aside className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <Type className="h-4 w-4 text-[#0284C7]" />
            浮水印設定
          </h3>
          {kitApplied && (
            <p className="rounded-xl bg-sky-50 p-2.5 text-xs font-bold text-[#0369A1] border border-sky-200">
              已套用品牌工具箱的浮水印預設（文字／位置／不透明度），仍可自由修改。
            </p>
          )}
          <div>
            <label className="mb-1 block text-xs font-black text-[#0F172A]">浮水印文字</label>
            <input
              value={text}
              onChange={(e) => { textTouchedRef.current = true; setText(e.target.value); }}
              placeholder="例如：© Wei"
              className="w-full rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2.5 min-h-11 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7]"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
              <span>字體大小（佔影片高度）</span>
              <span className="text-[#0284C7]">{sizePct}%</span>
            </div>
            <input type="range" min={2} max={20} value={sizePct} onChange={(e) => setSizePct(Number(e.target.value))} className="w-full accent-[#0284C7]" />
          </div>
          <div>
            <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
              <span>不透明度</span>
              <span className="text-[#0284C7]">{Math.round(opacity * 100)}%</span>
            </div>
            <input type="range" min={0.05} max={1} step={0.05} value={opacity} onChange={(e) => { opacityTouchedRef.current = true; setOpacity(Number(e.target.value)); }} className="w-full accent-[#0284C7]" />
          </div>
          <div>
            <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
              <span>旋轉角度</span>
              <span className="text-[#0284C7]">{angle}°</span>
            </div>
            <input type="range" min={-90} max={90} value={angle} onChange={(e) => setAngle(Number(e.target.value))} className="w-full accent-[#0284C7]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-black text-[#0F172A]">字體顏色</label>
            <div className="flex items-center gap-2">
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-11 w-14 cursor-pointer rounded-xl border-2 border-[#E2E8F0] bg-white p-1" />
              <span className="text-xs font-bold text-[#475569]">{color}</span>
            </div>
          </div>
          <div className="border-t border-[#F1F5F9] pt-3 text-xs space-y-1.5">
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>任務點數</span>
              <span className="font-black text-[#0284C7]">{me ? `${cost} 點` : "免費體驗"}</span>
            </div>
            {memberNote && (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs font-bold text-amber-800 border border-amber-200">{memberNote}</p>
            )}
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>目前餘額</span>
              <span className="font-black text-[#0F172A]">{me ? `${me.balance} 點` : "未登入"}</span>
            </div>
          </div>
          <p className="text-[11px] font-medium leading-relaxed text-[#64748B]">
            浮水印固定在同一位置、整段影片都看得到；會移動位置的浮水印無法用這個方式一次蓋住。預覽是第 1 秒影格，實際位置以比例換算。
          </p>
        </div>
      </aside>
    </div>
  );
}
