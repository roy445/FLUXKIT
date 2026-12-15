// AI 風格轉換工作區（專用）：上傳照片 → 選風格（動畫風/水彩/油畫/素描，
// 每種風格有各自的伺服器端重繪指令）+ 選填氛圍提示 → AI 重繪 →
// 前後比對下載。重繪由 AI 生成、細節可能不同，介面明講；
// 照片會傳送至 AI 服務；價格由 /admin/ai-usage 管理、失敗退款。
"use client";
import { useState } from "react";
import { Brush, RotateCcw } from "lucide-react";
import { STYLE_PRESETS } from "@/lib/ai-image-tools";
import { runAiTool, fileToBase64, base64ToBlob } from "@/lib/ai-client";
import {
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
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

export function StyleWorkspace() {
  const job = useAiImageJob("img-style", "aiStyle");
  const photo = useUploadedPhoto(job.pricing, job.setError);
  const [presetId, setPresetId] = useState(STYLE_PRESETS[0].id);
  const [hint, setHint] = useState("");
  const preset = STYLE_PRESETS.find((p) => p.id === presetId) ?? STYLE_PRESETS[0];

  async function onFile(f: File) {
    job.resetResult();
    await photo.onFile(f);
  }

  function run() {
    if (!photo.file || !photo.img) {
      job.setError("請先上傳照片");
      return;
    }
    const img = photo.img;
    const fileName = photo.file.name;
    const outName = fileName.replace(/\.[^.]+$/, "") + `_${presetId}.png`;
    job.run(fileName, async (report) => {
      report(10, "準備照片…");
      const up = fitWithin(img.naturalWidth, img.naturalHeight, UPLOAD_MAX_EDGE);
      const { canvas } = imagePixels(img, up.w, up.h);
      const uploadBlob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      const { base64, mime } = await fileToBase64(uploadBlob);
      report(30, `AI 以${preset.label}重繪中…（可能需要一兩分鐘）`);
      const data = await runAiTool({
        toolId: "img-style",
        imageBase64: base64,
        imageMime: mime,
        option: presetId,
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
          <AiToolHeader title="AI 風格轉換">
            把照片交給 AI 重繪成所選風格，構圖與姿勢盡量保持；重繪結果由 AI 生成，
            細節與人臉可能與原照不同。照片會傳送至 AI 服務處理，僅用於本次生成；失敗自動退回點數。
          </AiToolHeader>
          {job.pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="AI 風格轉換" />
            </div>
          )}
          <div className="mt-4">
            <ErrorBox message={job.error} />
          </div>
          {!photo.img ? (
            <div className="mt-5">
              <UploadBox label="上傳要轉換風格的照片" hint="支援 JPG / PNG / WebP" onFile={onFile} />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.originalUrl ?? undefined}
                alt="原始照片"
                className="mx-auto block max-h-[420px] w-auto max-w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]"
              />
              <p className="text-center text-xs font-medium text-[#475569]">
                原圖 {photo.img.naturalWidth}×{photo.img.naturalHeight}px
                {Math.max(photo.img.naturalWidth, photo.img.naturalHeight) > UPLOAD_MAX_EDGE &&
                  `，送 AI 的副本長邊上限 ${UPLOAD_MAX_EDGE}px，成品尺寸由 AI 回傳決定。`}
              </p>
              <div>
                <span className={labelCls}>選擇風格</span>
                <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {STYLE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPresetId(p.id)}
                      aria-pressed={p.id === presetId}
                      className={`min-h-11 rounded-2xl px-3 py-3 text-left transition ${
                        p.id === presetId
                          ? "bg-violet-600 text-white shadow-md shadow-violet-600/20"
                          : "border-2 border-[#E2E8F0] bg-white text-[#334155] hover:border-violet-400"
                      }`}
                    >
                      <span className="block text-sm font-black">{p.label}</span>
                      <span
                        className={`mt-0.5 block text-[11px] font-medium leading-snug ${
                          p.id === presetId ? "text-violet-100" : "text-[#64748B]"
                        }`}
                      >
                        {p.blurb}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={labelCls} htmlFor="style-hint">
                  額外提示（選填）
                </label>
                <input
                  id="style-hint"
                  className={`${inputCls} mt-1.5`}
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="例如：夜晚氛圍、色彩更鮮豔、保留紅色外套"
                  maxLength={200}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  photo.clear();
                  job.resetResult();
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
            toolId="img-style"
            title={`${preset.label}轉換完成`}
            note="整張照片由 AI 依所選風格重繪，細節與人臉可能與原照不同。"
            out={job.result}
            originalUrl={photo.originalUrl}
            afterLabel={preset.label}
          />
        )}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Brush className="h-4 w-4 text-violet-600" /> 開始轉換
          </h4>
          <div className="mt-3">
            <PriceLine pricing={job.pricing} unit="轉換" />
          </div>
          <div className="mt-4">
            <RunButton running={job.running} disabled={!photo.img || job.pricing.disabled} onClick={run}>
              {job.running
                ? job.runningMsg || "AI 重繪中…"
                : `開始 AI ${preset.label}轉換（消耗 ${job.pricing.cost} 點）`}
            </RunButton>
          </div>
          <p className="mt-3 text-xs font-medium leading-relaxed text-[#64748B]">
            生成可能需要一兩分鐘。人物越多、細節越密，重繪後差異越大；
            不滿意可以換風格或調整提示再轉換一次（每次生成都會扣點）。
          </p>
        </div>
      </div>
    </div>
  );
}
