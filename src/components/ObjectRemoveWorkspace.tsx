// AI 物件移除工作區（專用）：上傳 → 圈選不要的物件（畫筆/框框/套繩/圓圈）→
// 確認後把選取區域塗成洋紅標記送 AI 生成填補 → 只取選取區（羽化邊緣）
// 的 AI 像素，未選取區域原圖像素原樣保留 → 前後比對 + 下載。
// AI 端點沒有遮罩通道，標記圖 + 提示詞 + 本機合成讓選取真的決定結果
// （原理見 src/lib/ai-image-tools.ts）。照片會傳送至 AI 服務，介面明講；
// 價格由 /admin/ai-usage 管理，伺服器端強制計價、失敗退款。
"use client";
import { useRef, useState } from "react";
import { Eraser, RotateCcw } from "lucide-react";
import { getTool } from "@/lib/tools";
import { applyMarker, compositeMasked, maskCoverage, normalizeMaskAlpha } from "@/lib/ai-image-tools";
import { runAiTool, fileToBase64 } from "@/lib/ai-client";
import { SelectionStep, StepIndicator } from "./SelectionStep";
import {
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  canvasToBlob,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import {
  useAiImageJob,
  useUploadedPhoto,
  imagePixels,
  fitWithin,
  loadAiImage,
  AiResultPanel,
  AiToolHeader,
} from "./ai-image-shared";

const TOOL = getTool("img-object-remove")!;
const UPLOAD_MAX_EDGE = 1536;
const OUTPUT_MAX_EDGE = 4096;

export function ObjectRemoveWorkspace() {
  const job = useAiImageJob("img-object-remove", "aiObjectRemove");
  const photo = useUploadedPhoto(job.pricing, job.setError);
  const [hint, setHint] = useState("");
  const [step, setStep] = useState<1 | 2 | 4>(1);
  const maskRef = useRef<HTMLCanvasElement | null>(null);

  async function onFile(f: File) {
    job.resetResult();
    if (await photo.onFile(f)) setStep(2);
  }

  function resetAll() {
    photo.clear();
    job.resetResult();
    maskRef.current = null;
    setStep(1);
  }

  function handleConfirm(maskCanvas: HTMLCanvasElement) {
    if (!photo.file || !photo.img) return;
    maskRef.current = maskCanvas;
    const img = photo.img;
    const fileName = photo.file.name;
    const hintSnapshot = hint.trim();
    const outName = fileName.replace(/\.[^.]+$/, "") + "_removed.png";
    const started = job.run(fileName, async (report) => {
      report(10, "標記要移除的區域…");
      // 上傳副本：長邊上限 1536px；選取區塗成實心洋紅標記。
      const up = fitWithin(img.naturalWidth, img.naturalHeight, UPLOAD_MAX_EDGE);
      const origUp = imagePixels(img, up.w, up.h);
      const maskUp = imagePixels(maskCanvas, up.w, up.h);
      const coverage = maskCoverage(maskUp.data.data);
      if (coverage <= 0) throw new Error("還沒有圈選要移除的物件，請先用畫筆或框框圈起來（沒有扣點）");
      if (coverage > 0.85) {
        throw new Error("圈選範圍幾乎整張照片，AI 沒有足夠的周圍畫面可以填補。請縮小圈選範圍再試（沒有扣點）");
      }
      const marked = applyMarker(origUp.data.data, maskUp.data.data);
      origUp.ctx.putImageData(new ImageData(marked, up.w, up.h), 0, 0);
      const markedBlob = await canvasToBlob(origUp.canvas, "image/png");
      const { base64, mime } = await fileToBase64(markedBlob);
      report(30, "AI 移除物件並填補背景中…（可能需要一兩分鐘）");
      const data = await runAiTool({
        toolId: "img-object-remove",
        imageBase64: base64,
        imageMime: mime,
        prompt: hintSnapshot,
      });
      if (!data.base64) throw new Error("AI 未回傳結果，點數已退回");
      report(85, "合成成品（未圈選區域保持原圖）…");
      const aiImg = await loadAiImage(data.base64, data.mime ?? "image/png");
      // 成品尺寸 = 原圖（長邊上限 4096px）；未選取像素原樣、選取區取 AI、
      // 邊緣羽化過渡——AI 改到圈外的地方不會進到成品。
      const out = fitWithin(img.naturalWidth, img.naturalHeight, OUTPUT_MAX_EDGE);
      const origOut = imagePixels(img, out.w, out.h);
      const aiOut = imagePixels(aiImg, out.w, out.h);
      const featherCanvas = document.createElement("canvas");
      featherCanvas.width = out.w;
      featherCanvas.height = out.h;
      const fctx = featherCanvas.getContext("2d", { willReadFrequently: true });
      if (!fctx) throw new Error("無法建立畫布，請換一張較小的照片");
      const featherPx = Math.max(2, Math.round(Math.min(out.w, out.h) * 0.004));
      fctx.filter = `blur(${featherPx}px)`;
      fctx.drawImage(maskCanvas, 0, 0, out.w, out.h);
      const feather = normalizeMaskAlpha(fctx.getImageData(0, 0, out.w, out.h).data);
      const composited = compositeMasked(origOut.data.data, aiOut.data.data, feather);
      origOut.ctx.putImageData(new ImageData(composited, out.w, out.h), 0, 0);
      const blob = await canvasToBlob(origOut.canvas, "image/png");
      return { out: { name: outName, blob }, charged: data.creditsCharged ?? job.pricing.cost };
    });
    if (started) setStep(4);
  }

  const showResult = job.result && step === 4 && !job.running;

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <AiToolHeader title="AI 物件移除">
            圈出不想入鏡的路人或雜物，AI 生成填補背景把它移除；沒圈到的地方保持原圖像素不變。
            填補內容由 AI 生成，可能與周圍不完全銜接，圈選範圍越小效果越自然。
            照片會傳送至 AI 服務處理，僅用於本次生成；失敗自動退回點數。
          </AiToolHeader>
          {job.pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="AI 物件移除" />
            </div>
          )}
          <div className="mt-4">
            <ErrorBox message={job.error} />
          </div>
          {step === 1 || !photo.file ? (
            <div className="mt-5 space-y-4">
              <StepIndicator current={1} steps={["上傳", "圈選物件", "AI 移除", "完成"]} />
              <UploadBox label="上傳要移除物件的照片" hint="支援 JPG / PNG / WebP" onFile={onFile} />
            </div>
          ) : step === 2 ? (
            <div className="mt-5">
              <SelectionStep
                file={photo.file}
                onConfirm={handleConfirm}
                onBack={resetAll}
                confirmLabel={
                  job.running
                    ? "AI 移除中…"
                    : `確認圈選，開始 AI 移除（${job.pricing.cost} 點）`
                }
                disabled={job.running || job.pricing.disabled}
                hint="把要移除的路人或雜物完整圈起來，稍微留一點邊距；沒圈到的地方會保持原圖不變。"
              />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <StepIndicator current={job.running ? 3 : 4} steps={["上傳", "圈選物件", "AI 移除", "完成"]} />
              <p className="text-sm font-medium text-[#475569]">
                {job.running
                  ? job.runningMsg || "AI 移除物件中…"
                  : "移除完成，在下方拖曳滑桿比對原圖與成品。"}
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    job.resetResult();
                    job.setError("");
                    setStep(2);
                  }}
                  disabled={job.running}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40"
                >
                  <Eraser className="h-4 w-4" /> 調整圈選再移除
                </button>
                <button
                  type="button"
                  onClick={resetAll}
                  disabled={job.running}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40"
                >
                  <RotateCcw className="h-4 w-4" /> 換一張照片
                </button>
              </div>
            </div>
          )}
        </div>
        {showResult && (
          <AiResultPanel
            toolId="img-object-remove"
            title="物件移除完成"
            note={`${TOOL.ai?.note ?? ""}成品未圈選區域為原圖像素；圈選區的填補由 AI 生成。`}
            out={job.result!}
            originalUrl={photo.originalUrl}
            afterLabel="移除後"
          />
        )}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Eraser className="h-4 w-4 text-violet-600" /> 移除設定
          </h4>
          <div className="mt-3">
            <PriceLine pricing={job.pricing} unit="移除" />
          </div>
          <div className="mt-4">
            <label className={labelCls} htmlFor="object-remove-hint">
              要移除的是什麼（選填）
            </label>
            <input
              id="object-remove-hint"
              className={`${inputCls} mt-1.5`}
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="例如：右邊的路人、電線桿、垃圾桶"
              maxLength={200}
            />
            <p className="mt-1.5 text-xs font-medium text-[#64748B]">
              在圈選步驟按「確認圈選」就開始移除。描述物件能幫助 AI 判斷填補方式。
            </p>
          </div>
          <p className="mt-3 text-xs font-medium leading-relaxed text-[#64748B]">
            生成可能需要一兩分鐘。物件越大、背景越複雜（例如人群、建築細節），填補越可能不自然；
            不滿意可以調整圈選範圍再移除一次（每次生成都會扣點）。
          </p>
        </div>
      </div>
    </div>
  );
}
