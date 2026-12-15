// 老照片上色工作區（專用）：上傳黑白照片 → 本機先檢查是不是已經彩色 →
// 選上色風格（自然/懷舊暖色）+ 選填年代提示 → AI 上色 → 前後比對下載。
// 色彩是 AI 估算、不是原色，介面明講；照片會傳送至 AI 服務；
// 價格由 /admin/ai-usage 管理，伺服器端強制計價、失敗退款。
"use client";
import { useState } from "react";
import { Palette, RotateCcw } from "lucide-react";
import { COLORIZE_MODES, averageSaturation } from "@/lib/ai-image-tools";
import { runAiTool, fileToBase64, base64ToBlob } from "@/lib/ai-client";
import {
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  canvasToBlob,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import {
  useAiImageJob,
  useUploadedPhoto,
  imagePixels,
  fitWithin,
  AiResultPanel,
  AiToolHeader,
} from "./ai-image-shared";

const UPLOAD_MAX_EDGE = 1536;

export function ColorizeWorkspace() {
  const job = useAiImageJob("img-colorize", "aiColorize");
  const [alreadyColor, setAlreadyColor] = useState(false);
  const photo = useUploadedPhoto(job.pricing, job.setError, (img) => {
    // 本機檢查彩度：已經是彩色照片時提醒（仍可上色，但效果是重新估算色彩）。
    try {
      const probe = fitWithin(img.naturalWidth, img.naturalHeight, 256);
      const { data } = imagePixels(img, probe.w, probe.h);
      setAlreadyColor(averageSaturation(data.data) > 0.08);
    } catch {
      setAlreadyColor(false);
    }
  });
  const [modeId, setModeId] = useState(COLORIZE_MODES[0].id);
  const [hint, setHint] = useState("");
  const mode = COLORIZE_MODES.find((m) => m.id === modeId) ?? COLORIZE_MODES[0];

  async function onFile(f: File) {
    job.resetResult();
    await photo.onFile(f);
  }

  function run() {
    if (!photo.file || !photo.img) {
      job.setError("請先上傳黑白照片");
      return;
    }
    const img = photo.img;
    const fileName = photo.file.name;
    const outName = fileName.replace(/\.[^.]+$/, "") + "_colorized.png";
    job.run(fileName, async (report) => {
      report(10, "準備照片…");
      const up = fitWithin(img.naturalWidth, img.naturalHeight, UPLOAD_MAX_EDGE);
      const { canvas } = imagePixels(img, up.w, up.h);
      const uploadBlob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      const { base64, mime } = await fileToBase64(uploadBlob);
      report(30, "AI 上色中…（可能需要一兩分鐘）");
      const data = await runAiTool({
        toolId: "img-colorize",
        imageBase64: base64,
        imageMime: mime,
        option: modeId,
        prompt: hint.trim(),
      });
      if (!data.base64) throw new Error("AI 未回傳結果，點數已退回");
      const blob = base64ToBlob(data.base64, data.mime ?? "image/png");
      return { out: { name: outName, blob }, charged: data.creditsCharged ?? job.pricing.cost };
    });
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <AiToolHeader title="老照片上色">
            把黑白老照片交給 AI 上色：色彩是 AI 依場景估算的，不是照片原本的顏色，
            人物與場景構圖盡量保持。照片會傳送至 AI 服務處理，僅用於本次生成；失敗自動退回點數。
          </AiToolHeader>
          {job.pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="老照片上色" />
            </div>
          )}
          <div className="mt-4">
            <ErrorBox message={job.error} />
          </div>
          {!photo.img ? (
            <div className="mt-5">
              <UploadBox label="上傳黑白老照片" hint="支援 JPG / PNG / WebP，掃描或翻拍皆可" onFile={onFile} />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.originalUrl ?? undefined}
                alt="原始黑白照片"
                className="mx-auto block max-h-[420px] w-auto max-w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]"
              />
              <p className="text-center text-xs font-medium text-[#475569]">
                原圖 {photo.img.naturalWidth}×{photo.img.naturalHeight}px
                {Math.max(photo.img.naturalWidth, photo.img.naturalHeight) > UPLOAD_MAX_EDGE &&
                  `，送 AI 的副本長邊上限 ${UPLOAD_MAX_EDGE}px，成品尺寸由 AI 回傳決定。`}
              </p>
              {alreadyColor && (
                <p className="rounded-xl border-2 border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-800">
                  這張照片看起來已經是彩色的。AI 上色會重新估算整張色彩，可能和原色不同；確定要繼續再按開始上色。
                </p>
              )}
              <div>
                <span className={labelCls}>上色風格</span>
                <div className="mt-2">
                  <ChipGroup
                    options={COLORIZE_MODES.map((m) => ({ value: m.id, label: m.label }))}
                    value={modeId}
                    onChange={setModeId}
                  />
                </div>
                <p className="mt-2 text-xs font-medium text-[#64748B]">{mode.blurb}</p>
              </div>
              <div>
                <label className={labelCls} htmlFor="colorize-hint">
                  照片背景提示（選填）
                </label>
                <input
                  id="colorize-hint"
                  className={`${inputCls} mt-1.5`}
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="例如：1960 年代的街道、軍服、婚紗照"
                  maxLength={200}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  photo.clear();
                  job.resetResult();
                  setAlreadyColor(false);
                }}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <RotateCcw className="h-4 w-4" /> 換一張照片
              </button>
            </div>
          )}
        </div>
        {job.result && (
          <AiResultPanel
            toolId="img-colorize"
            title="上色完成"
            note="色彩由 AI 估算，不是照片原本的顏色；細節可能與原照略有差異。"
            out={job.result}
            originalUrl={photo.originalUrl}
            afterLabel="上色後"
          />
        )}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Palette className="h-4 w-4 text-violet-600" /> 開始上色
          </h4>
          <div className="mt-3">
            <PriceLine pricing={job.pricing} unit="上色" />
          </div>
          <div className="mt-4">
            <RunButton running={job.running} disabled={!photo.img || job.pricing.disabled} onClick={run}>
              {job.running ? job.runningMsg || "AI 上色中…" : `開始 AI 上色（消耗 ${job.pricing.cost} 點）`}
            </RunButton>
          </div>
          <p className="mt-3 text-xs font-medium leading-relaxed text-[#64748B]">
            生成可能需要一兩分鐘。原照越清晰、場景越明確，色彩估算越合理；
            不滿意可以換風格或補充年代提示再上色一次（每次生成都會扣點）。
          </p>
        </div>
      </div>
    </div>
  );
}
