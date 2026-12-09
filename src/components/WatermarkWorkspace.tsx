// 圖片浮水印工作區（專用）：上傳 → 拖曳調整位置與大小（即時預覽）→
// 確認預覽 → 生成最終版。預覽與最終版用同一支 drawTextWatermark 繪製，
// 預覽看到的就是最終版的樣子；點數只在成功生成最終版時才扣。
// 一次處理一張圖片（拖曳定位是單張操作；批次固定位置仍走通用工作區）。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, Type } from "lucide-react";
import { BeforeAfter } from "./BeforeAfter";
import { StepIndicator } from "./SelectionStep";
import { drawTextWatermark } from "@/lib/engine/watermark";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { getTool } from "@/lib/tools";
import { useJobRunner } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";
import {
  brandKitPositionToImagePoint,
  brandKitToWatermark,
  type BrandKitPosition,
} from "@/lib/personalization";

const WM_TOOL = getTool("img-watermark")!;
const WM_STEPS = ["上傳", "調整浮水印", "確認預覽", "完成"];

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; planSlug: string; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }

export function WatermarkWorkspace() {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const [text, setText] = useState("FLUXKIT");
  const [fontSize, setFontSize] = useState(36);
  const [color, setColor] = useState("#ffffff");
  const [opacity, setOpacity] = useState(0.5);
  const [angle, setAngle] = useState(-30);
  // 浮水印中心點（圖片像素座標）
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [error, setError] = useState("");
  // 工作狀態住在背景執行器（JobRunner，掛在 layout）：生成最終版在背景跑，
  // 站內換頁不中斷；回到本頁就從這裡接回顯示。生成結果 blob 存在
  // 工作的 results 裡。
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "img-watermark" ? runnerJob : null;
  const running = myJob?.status === "running";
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
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [isFreeTrial, setIsFreeTrial] = useState(false);
  // 品牌工具箱預設（僅功能開啟時）：文字／位置／不透明度。
  // 本工作區只有文字浮水印，Logo 圖片用不上，只預填這三項；
  // 只有使用者還沒動過的欄位才套用，套用後仍可自由修改。
  const [brandKit, setBrandKit] = useState<{ text: string | null; opacity: number | null; position: BrandKitPosition | null } | null>(null);
  const [kitApplied, setKitApplied] = useState(false);
  const textTouchedRef = useRef(false);
  const opacityTouchedRef = useRef(false);
  const posTouchedRef = useRef(false);
  const kitAppliedRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<"move" | "resize" | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });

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

  // 圖片載入後（才知道尺寸、才能換算位置）套用一次品牌工具箱預設。
  useEffect(() => {
    if (!brandKit || !imgSize.w || kitAppliedRef.current) return;
    kitAppliedRef.current = true;
    let applied = false;
    if (brandKit.text && !textTouchedRef.current) { setText(brandKit.text); applied = true; }
    if (brandKit.opacity !== null && !opacityTouchedRef.current) { setOpacity(brandKit.opacity); applied = true; }
    if (brandKit.position && !posTouchedRef.current) {
      setPos(brandKitPositionToImagePoint(brandKit.position, imgSize.w, imgSize.h, fontSize));
      applied = true;
    }
    if (applied) setKitApplied(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandKit, imgSize]);

  const isPro = me?.canProMode ?? false;
  const baseCost = WM_TOOL.creditCost; // 15
  const rawCost = isFreeTrial ? 0 : (isPro ? baseCost : baseCost * 5);
  // 會員定價（與伺服器共用同一份計算）：會員日折扣／生日當天上限 10 點，取較低價、不疊加。
  const memberPricing = useMemo(() => applyMemberPricing({ planSlug: me?.planSlug ?? "free", baseCost: rawCost, birthdayToday: me?.isBirthdayToday ?? false, birthdayUsesLeft: me?.birthdayUsesLeft ?? 0 }), [me, rawCost]);
  const cost = memberPricing.finalCost;
  const memberNote = memberPricing.note;

  function loadFile(f: File) {
    const maxMb = me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    setFile(f); dismissJob(); setError("");
    kitAppliedRef.current = false; setKitApplied(false);
    const url = URL.createObjectURL(f);
    setOriginalUrl(url);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
      setPos({ x: img.naturalWidth / 2, y: img.naturalHeight / 2 });
      setStep(2);
    };
    img.src = url;
  }

  function resetAll() {
    setFile(null); dismissJob(); setError(""); setOriginalUrl(null);
    imgRef.current = null;
    kitAppliedRef.current = false; setKitApplied(false);
    setStep(1);
  }

  // 即時預覽：同一支 drawTextWatermark，預覽即最終版
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imgSize.w) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    drawTextWatermark(ctx, text || "FLUXKIT", pos.x, pos.y, { fontSizePx: fontSize, color, opacity, angleDeg: angle });
    // 調整大小手把（右下角圓點）
    ctx.save();
    ctx.fillStyle = "#00D2FF";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pos.x + textWidth(ctx) / 2 + 8, pos.y + fontSize / 2 + 8, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, text, fontSize, color, opacity, angle, pos, imgSize]);

  function textWidth(ctx: CanvasRenderingContext2D): number {
    ctx.save();
    ctx.font = `bold ${fontSize}px sans-serif`;
    const w = ctx.measureText(text || "FLUXKIT").width;
    ctx.restore();
    return w;
  }

  function canvasPos(e: React.PointerEvent): { x: number; y: number } {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function onPointerDown(e: React.PointerEvent) {
    if (step !== 2 || !imgSize.w) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = canvasPos(e);
    const ctx = canvasRef.current!.getContext("2d")!;
    const tw = textWidth(ctx);
    const hx = pos.x + tw / 2 + 8, hy = pos.y + fontSize / 2 + 8;
    if (Math.hypot(p.x - hx, p.y - hy) < Math.max(14, fontSize * 0.4)) {
      dragRef.current = "resize";
      return;
    }
    if (Math.abs(p.x - pos.x) <= tw / 2 + 12 && Math.abs(p.y - pos.y) <= fontSize / 2 + 12) {
      dragRef.current = "move";
      dragOffsetRef.current = { x: p.x - pos.x, y: p.y - pos.y };
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragRef.current || !imgSize.w) return;
    posTouchedRef.current = true;
    const p = canvasPos(e);
    if (dragRef.current === "move") {
      setPos({
        x: Math.min(Math.max(p.x - dragOffsetRef.current.x, 0), imgSize.w),
        y: Math.min(Math.max(p.y - dragOffsetRef.current.y, 0), imgSize.h),
      });
    } else {
      // 以中心到指標的距離換算字體大小
      const dist = Math.hypot(p.x - pos.x, p.y - pos.y);
      setFontSize(Math.min(200, Math.max(10, Math.round(dist * 1.4))));
    }
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  function setPreset(preset: "center" | "corner" | "top-left" | "top-right" | "bottom-left") {
    if (!imgSize.w) return;
    posTouchedRef.current = true;
    const m = 20;
    if (preset === "center") setPos({ x: imgSize.w / 2, y: imgSize.h / 2 });
    else if (preset === "corner") setPos({ x: imgSize.w - m - 60, y: imgSize.h - m - fontSize / 2 });
    else if (preset === "top-left") setPos({ x: m + 60, y: m + fontSize / 2 });
    else if (preset === "top-right") setPos({ x: imgSize.w - m - 60, y: m + fontSize / 2 });
    else setPos({ x: m + 60, y: imgSize.h - m - fontSize / 2 });
  }

  async function generateFinal() {
    if (!file || !imgRef.current) { setError("請先上傳圖片"); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    let jid: string | null = null;
    let charged = cost;
    const outName = file.name.replace(/\.[^.]+$/, "") + "_wm.png";
    const promise = startJob({
      toolId: "img-watermark",
      toolName: WM_TOOL.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: "img-watermark", inputNames: [file.name], inputSize: file.size, params: { wmText: text, wmSize: fontSize, wmColor: color, wmOpacity: opacity, wmAngle: angle, wmX: Math.round(pos.x), wmY: Math.round(pos.y) } })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        report(20, "生成浮水印最終版…");
        const img = imgRef.current!;
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        drawTextWatermark(ctx, text || "FLUXKIT", pos.x, pos.y, { fontSizePx: fontSize, color, opacity, angleDeg: angle });
        const blob = await new Promise<Blob>((res, rej) =>
          canvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), "image/png"),
        );
        report(100, "浮水印已加上");
        return { outs: [{ name: outName, blob }] };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    // 伺服器任務結算掛在 promise 上：換頁後 continuation 照樣會跑。
    promise.then(({ outs }) => {
      if (jid) {
        fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: [outName], outputSize: outs.reduce((a, o) => a + o.blob.size, 0) })
        });
        setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
      }
      setStep(4);
    }).catch(async (e) => {
      const message = e instanceof Error ? e.message : "生成失敗";
      setError(message);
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
                <h3 className="text-base font-black text-[#0F172A]">步驟 1：上傳圖片</h3>
                <span className="badge-pro rounded-full px-2.5 py-0.5 text-[10px] font-black">PRO 旗艦</span>
              </div>
              <p className="mt-1 text-xs text-[#475569] font-medium">在圖片上任意位置加上文字浮水印，保障版權防盜圖。一次處理一張圖片。</p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
                <UploadCloud className="h-12 w-12 text-[#0284C7]" />
                <span className="mt-3 text-sm font-black text-[#0F172A]">上傳要加浮水印的圖片</span>
                <span className="text-xs text-[#64748B] mt-0.5">支援 JPG / PNG / WebP</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
              </label>
            </>
          ) : (
            <>
              <h3 className="mt-4 text-base font-black text-[#0F172A]">
                {step === 2 ? "步驟 2：拖曳調整浮水印位置與大小" : step === 3 ? "步驟 3：確認預覽" : "步驟 4：完成"}
              </h3>
              <p className="mt-1 text-xs font-medium text-[#475569]">
                {step === 2
                  ? "直接拖曳浮水印移動位置，拖曳右下角藍色圓點調整大小；也可以用右側滑桿微調。下面看到的就是最終版的樣子。"
                  : step === 3
                    ? "請檢查浮水印的位置、大小與透明度，確認無誤後再生成最終版。生成後才會扣點。"
                    : "最終版已生成，點數已扣除。"}
              </p>
              <div className="relative mt-4 select-none overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-inner">
                <canvas
                  ref={canvasRef}
                  className="block w-full cursor-move"
                  style={{ touchAction: "none" }}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                />
              </div>
              {file && <p className="mt-2.5 text-xs font-bold text-[#475569]">{file.name} · {formatBytes(file.size)} · {imgSize.w}×{imgSize.h}</p>}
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
                  換一張圖片
                </button>
              </div>
            </>
          )}
        </div>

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
            {originalUrl && WM_TOOL.compareBeforeAfter === true && (
              <div className="mt-3.5">
                <BeforeAfter beforeUrl={originalUrl} afterUrl={result.url} beforeLabel="原圖" afterLabel="加浮水印後" />
              </div>
            )}
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, (myJob?.inputNames[0] ?? file?.name ?? "image").replace(/\.[^.]+$/, "") + "_wm.png")}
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
              <span>字體大小</span>
              <span className="text-[#0284C7]">{fontSize}px</span>
            </div>
            <input type="range" min={10} max={200} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-full accent-[#0284C7]" />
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
          <div>
            <span className="mb-1 block text-xs font-black text-[#0F172A]">快速定位</span>
            <div className="flex flex-wrap gap-2">
              {(["center", "corner", "top-left", "top-right", "bottom-left"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreset(p)}
                  disabled={!file}
                  className="min-h-11 rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40"
                >
                  {p === "center" ? "中央" : p === "corner" ? "右下角" : p === "top-left" ? "左上角" : p === "top-right" ? "右上角" : "左下角"}
                </button>
              ))}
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
            浮水印是版權標示，無法完全防止截圖或裁切。預覽與最終版用同一支繪製程式，位置、大小、透明度所見即所得。
          </p>
        </div>
      </aside>
    </div>
  );
}
