// 人臉自動馬賽克工作區（專用）：上傳照片 → AI 在瀏覽器內自動偵測
// 人臉（照片不上傳）→ 點框開關遮罩、拖曳補手動框 → 選馬賽克/模糊
// 與強度、即時預覽 → 本機渲染成功才扣點 → 前後比對＋下載。
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScanFace, Download, CheckCircle2, Plus, Trash2, ShieldCheck } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  toggleFaceBox,
  makeManualBox,
  type FaceBox,
  type FaceCoverMode,
} from "@/lib/privacy-tools";
import { detectFaces, renderFaceCover } from "@/lib/engine/privacy-tools";
import { downloadBlob } from "@/lib/download";
import { BeforeAfter } from "./BeforeAfter";
import {
  useToolPricing,
  useChargedRunner,
  loadImageFile,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-face-blur")!;

export function FaceBlurWorkspace() {
  const pricing = useToolPricing("faceBlur", 15);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "img-face-blur" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgUrl, setImgUrl] = useState("");
  const [boxes, setBoxes] = useState<FaceBox[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [detectMsg, setDetectMsg] = useState("");
  const [mode, setMode] = useState<FaceCoverMode>("mosaic");
  const [strength, setStrength] = useState(6);
  const [format, setFormat] = useState<"image/jpeg" | "image/png">("image/jpeg");
  const [manualMode, setManualMode] = useState(false);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<OutFile | null>(null);
  const [resultUrl, setResultUrl] = useState("");
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const enabledCount = boxes.filter((b) => b.enabled).length;

  useEffect(() => () => { if (imgUrl) URL.revokeObjectURL(imgUrl); }, [imgUrl]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl); }, [resultUrl]);

  // 即時預覽：框／方式／強度改變時本機重渲染（不扣點，下載才扣）
  useEffect(() => {
    if (!img || detecting) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const blob = await renderFaceCover(img, boxes, mode, strength, "image/jpeg");
        if (!cancelled) setPreviewUrl(URL.createObjectURL(blob));
      } catch {
        /* 預覽失敗不擋操作，正式渲染會再報錯 */
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [img, boxes, mode, strength, detecting]);

  async function onFile(f: File) {
    setError("");
    setResult(null);
    setBoxes([]);
    setManualMode(false);
    try {
      const { img: loaded, url } = await loadImageFile(f);
      setFile(f);
      setImg(loaded);
      setImgUrl(url);
      setDetecting(true);
      setDetectMsg("載入 AI 人臉偵測…");
      const found = await detectFaces(loaded, (_pct, msg) => setDetectMsg(msg));
      setBoxes(found);
      setDetectMsg(
        found.length > 0
          ? `AI 偵測到 ${found.length} 張臉，已全部預設遮住。點任一框可以取消遮罩。`
          : "AI 沒有偵測到人臉。太小、側臉或被遮住的臉可能漏掉，你可以自己拖曳框選要遮住的區域。",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "照片讀取失敗");
    } finally {
      setDetecting(false);
    }
  }

  function stagePoint(e: React.PointerEvent) {
    const el = stageRef.current;
    if (!el || !img) return null;
    const rect = el.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * img.naturalWidth,
      y: ((e.clientY - rect.top) / rect.height) * img.naturalHeight,
    };
  }

  function onStagePointerDown(e: React.PointerEvent) {
    if (!manualMode) return;
    const p = stagePoint(e);
    if (!p) return;
    dragStart.current = p;
    setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onStagePointerMove(e: React.PointerEvent) {
    if (!manualMode || !dragStart.current) return;
    const p = stagePoint(e);
    if (!p) return;
    const s = dragStart.current;
    setDraft({
      x: Math.min(s.x, p.x),
      y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x),
      h: Math.abs(p.y - s.y),
    });
  }
  function onStagePointerUp() {
    if (!manualMode || !img) return;
    if (draft && draft.w >= 12 && draft.h >= 12) {
      setBoxes((prev) => [...prev, makeManualBox(draft.x, draft.y, draft.w, draft.h, img.naturalWidth, img.naturalHeight)]);
    }
    dragStart.current = null;
    setDraft(null);
  }

  const onRun = useCallback(() => {
    if (!file || !img || enabledCount === 0) return;
    setError("");
    setResult(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { mode, strength, format, faces: enabledCount, totalBoxes: boxes.length },
      render: async (report) => {
        report(40, mode === "mosaic" ? "打馬賽克中…" : "模糊處理中…");
        const blob = await renderFaceCover(img, boxes, mode, strength, format);
        const ext = format === "image/png" ? "png" : "jpg";
        const name = `${file.name.replace(/\.[^.]+$/, "")}_face-blur.${ext}`;
        return { outs: [{ name, blob }] };
      },
      onDone: (jobResult) => {
        setResult(jobResult.outs[0]);
        setResultUrl(URL.createObjectURL(jobResult.outs[0].blob));
      },
      onError: setError,
    });
  }, [file, img, boxes, enabledCount, mode, strength, format, run]);

  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
          <ScanFace className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">
            人臉自動馬賽克{" "}
            <span className="rounded-full bg-violet-100 px-2.5 py-0.5 align-middle text-[10px] font-black tracking-wider text-violet-700">
              AI 偵測
            </span>
          </h2>
          <p className="text-sm text-[#475569]">
            AI 自動找出照片裡的人臉，一鍵全部打上馬賽克或模糊，分享合照前保護路人與小朋友隱私。
            <b>照片不會上傳</b>：AI 偵測與處理都在你的瀏覽器裡完成。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="人臉自動馬賽克" /> : null}
      <ErrorBox message={error} />

      {!file || !img ? (
        <UploadBox
          label="上傳照片"
          hint="JPG、PNG、WebP；照片只在你的瀏覽器處理，不會上傳"
          onFile={onFile}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-bold text-[#0F172A]">
              {file.name}（{img.naturalWidth}×{img.naturalHeight}）
            </p>
            <button
              type="button"
              onClick={() => { setFile(null); setImg(null); setBoxes([]); setResult(null); setError(""); setDetectMsg(""); }}
              className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]"
            >
              換一張照片
            </button>
          </div>

          <div
            className="flex gap-2.5 rounded-2xl border-2 border-violet-200 bg-violet-50 p-4 text-sm font-bold text-violet-900"
            data-testid="face-detect-status"
          >
            <ShieldCheck className="h-5 w-5 shrink-0" />
            <div className="min-w-0 flex-1">
              {detecting ? detectMsg || "AI 偵測人臉中…" : detectMsg}
              {!detecting && boxes.length > 0 ? (
                <span data-testid="face-box-count"> 目前遮住 {enabledCount} / {boxes.length} 個框。</span>
              ) : null}
            </div>
          </div>

          <div
            ref={stageRef}
            className={`relative mx-auto w-full max-w-3xl select-none overflow-hidden rounded-3xl border-2 border-[#E2E8F0] bg-white ${manualMode ? "cursor-crosshair" : ""}`}
            style={{ touchAction: manualMode ? "none" : "auto" }}
            onPointerDown={onStagePointerDown}
            onPointerMove={onStagePointerMove}
            onPointerUp={onStagePointerUp}
            onPointerCancel={onStagePointerUp}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl || imgUrl}
              alt="人臉遮罩預覽"
              data-testid="face-preview"
              className="block w-full"
              draggable={false}
            />
            {boxes.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-label={b.enabled ? "取消遮罩這張臉" : "遮罩這張臉"}
                title={b.enabled ? "點一下取消遮罩" : "點一下遮罩"}
                onClick={() => !manualMode && setBoxes((prev) => toggleFaceBox(prev, b.id))}
                className={`absolute rounded-lg border-[3px] transition ${
                  b.enabled
                    ? "border-violet-500 bg-violet-500/10"
                    : "border-dashed border-[#94A3B8] bg-transparent"
                } ${manualMode ? "pointer-events-none" : "cursor-pointer"}`}
                style={{
                  left: pct(b.x, img.naturalWidth),
                  top: pct(b.y, img.naturalHeight),
                  width: pct(b.w, img.naturalWidth),
                  height: pct(b.h, img.naturalHeight),
                }}
                data-testid="face-box"
                data-enabled={b.enabled}
              >
                <span className="absolute -top-6 left-0 whitespace-nowrap rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-black text-white">
                  {b.source === "ai" ? "AI 偵測" : "手動框"}{b.enabled ? "" : "（未遮）"}
                </span>
              </button>
            ))}
            {draft && draft.w > 0 ? (
              <div
                className="pointer-events-none absolute rounded-lg border-[3px] border-amber-500 bg-amber-500/20"
                style={{
                  left: pct(draft.x, img.naturalWidth),
                  top: pct(draft.y, img.naturalHeight),
                  width: pct(draft.w, img.naturalWidth),
                  height: pct(draft.h, img.naturalHeight),
                }}
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setManualMode((v) => !v)}
              className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition ${
                manualMode
                  ? "bg-amber-500 text-white shadow-md shadow-amber-500/20"
                  : "border-2 border-[#E2E8F0] bg-white text-[#334155] hover:border-amber-500"
              }`}
            >
              <Plus className="h-4 w-4" />
              {manualMode ? "拖曳框選中…點這裡結束" : "手動補框（漏掉的臉）"}
            </button>
            {boxes.some((b) => b.source === "manual") ? (
              <button
                type="button"
                onClick={() => setBoxes((prev) => prev.filter((b) => b.source !== "manual"))}
                className="flex min-h-11 items-center gap-1.5 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-red-400"
              >
                <Trash2 className="h-4 w-4" />
                清除手動框
              </button>
            ) : null}
            {boxes.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setBoxes((prev) => prev.map((b) => ({ ...b, enabled: true })))}
                  className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-violet-500"
                >
                  全部遮住
                </button>
                <button
                  type="button"
                  onClick={() => setBoxes((prev) => prev.map((b) => ({ ...b, enabled: false })))}
                  className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-violet-500"
                >
                  全部取消
                </button>
              </>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <p className={labelCls}>遮罩方式</p>
              <ChipGroup
                options={[
                  { value: "mosaic" as const, label: "馬賽克" },
                  { value: "blur" as const, label: "模糊" },
                ]}
                value={mode}
                onChange={setMode}
              />
            </div>
            <div className="space-y-2">
              <p className={labelCls}>輸出格式</p>
              <ChipGroup
                options={[
                  { value: "image/jpeg" as const, label: "JPG" },
                  { value: "image/png" as const, label: "PNG" },
                ]}
                value={format}
                onChange={setFormat}
              />
            </div>
          </div>

          <label className="block">
            <span className={labelCls}>遮罩強度：{strength} / 10（越大遮得越徹底）</span>
            <input
              type="range"
              min={1}
              max={10}
              step={1}
              value={strength}
              onChange={(e) => setStrength(Number(e.target.value))}
              className="mt-2 w-full accent-violet-600"
            />
          </label>

          <p className="text-xs font-medium text-[#475569]">
            AI 偵測可能漏掉太小、側臉或被遮住的臉，也可能誤判；分享前請檢查每一張臉，漏掉的用「手動補框」補上。
          </p>

          <PriceLine pricing={pricing} unit="張照片" />
          <RunButton running={running} disabled={detecting || enabledCount === 0} onClick={onRun}>
            {running
              ? "處理中…"
              : detecting
                ? "AI 偵測中…"
                : enabledCount === 0
                  ? "沒有要遮住的臉，無法輸出"
                  : `輸出遮罩照片（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {result && resultUrl && imgUrl ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            完成：已遮住 {enabledCount} 個框
          </div>
          <p className="mt-1 text-xs font-medium text-[#475569]">
            拖曳滑桿比對原圖與處理後；下載前再確認沒有漏掉的臉。
          </p>
          <div data-testid="result-image" className="mt-4">
            {TOOL.compareBeforeAfter === true ? (
              <BeforeAfter beforeUrl={imgUrl} afterUrl={resultUrl} beforeLabel="原圖" afterLabel="遮罩後" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={resultUrl} alt="遮罩後照片" className="block w-full rounded-2xl" />
            )}
          </div>
          <button
            type="button"
            onClick={() => downloadBlob(result.blob, result.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載 {result.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}
