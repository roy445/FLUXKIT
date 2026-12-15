// 圖片加字工作區（專用）：上傳圖片 → 多行文字、字體大小、顏色、描邊、
// 陰影、粗體、對齊 → 在預覽上拖曳文字位置 → 匯出原圖解析度 PNG/JPG。
// 預覽與匯出共用同一支 drawTextOnImage（差別只在縮放），所見即所得。
// 全部瀏覽器端繪製，照片不上傳伺服器，不使用 AI。
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Type, RotateCcw } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  useToolPricing,
  useChargedRunner,
  loadImageFile,
  canvasToBlob,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ResultPanel,
  ChipGroup,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-text")!;

interface TextOpts {
  text: string;
  /** 以原圖解析度計算的字體大小 px */
  fontSize: number;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  shadow: boolean;
  bold: boolean;
  align: CanvasTextAlign;
  /** 文字錨點（圖片寬/高的比例） */
  x: number;
  y: number;
}

/** 預覽與匯出共用：scale = 畫布寬 / 原圖寬，其餘參數等比縮放。 */
function drawTextOnImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  opts: TextOpts,
  scale: number,
) {
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, 0, 0, w, h);
  const lines = opts.text.split("\n");
  const fontSize = opts.fontSize * scale;
  ctx.font = `${opts.bold ? "bold " : ""}${fontSize}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = opts.align;
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  if (opts.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = fontSize * 0.12;
    ctx.shadowOffsetY = fontSize * 0.05;
  } else {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }
  const lineHeight = fontSize * 1.3;
  const startY = opts.y * h - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, i) => {
    const ly = startY + i * lineHeight;
    if (opts.strokeWidth > 0) {
      ctx.strokeStyle = opts.strokeColor;
      ctx.lineWidth = opts.strokeWidth * scale;
      ctx.strokeText(line, opts.x * w, ly);
    }
    ctx.fillStyle = opts.color;
    ctx.fillText(line, opts.x * w, ly);
  });
}

export function TextOnImageWorkspace() {
  const pricing = useToolPricing("imageText", 8);
  const { runnerJob, dismissJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "img-text" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [opts, setOpts] = useState<TextOpts>({
    text: "",
    fontSize: 64,
    color: "#FFFFFF",
    strokeColor: "#000000",
    strokeWidth: 6,
    shadow: true,
    bold: true,
    align: "center",
    x: 0.5,
    y: 0.5,
  });
  const [format, setFormat] = useState<"png" | "jpg">("png");
  const [error, setError] = useState("");
  const [result, setResult] = useState<OutFile | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  const patch = useCallback((p: Partial<TextOpts>) => setOpts((o) => ({ ...o, ...p })), []);

  // 即時預覽：同一支 drawTextOnImage，縮到預覽寬度。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    const scale = Math.min(1, 720 / img.naturalWidth);
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawTextOnImage(ctx, img, opts, scale);
  }, [img, opts]);

  async function onFile(f: File) {
    const maxMb = pricing.me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    try {
      const { img: loaded } = await loadImageFile(f);
      setFile(f);
      setImg(loaded);
      // 字體預設大小依圖片寬度（約寬度的 1/12），小圖不會爆框、大圖不會太小。
      patch({ fontSize: Math.max(16, Math.round(loaded.naturalWidth / 12)), x: 0.5, y: 0.5 });
      setResult(null);
      setError("");
      dismissJob();
    } catch (e) {
      setError(e instanceof Error ? e.message : "圖片無法讀取");
    }
  }

  function moveText(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    patch({
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    });
  }

  function exportImage() {
    if (!file || !img) {
      setError("請先上傳圖片");
      return;
    }
    if (!opts.text.trim()) {
      setError("請先輸入要加的文字");
      return;
    }
    setError("");
    const imgSnapshot = img;
    const optsSnapshot = { ...opts };
    const formatSnapshot = format;
    run({
      toolId: "img-text",
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { format: formatSnapshot, fontSize: optsSnapshot.fontSize, align: optsSnapshot.align },
      render: async (report) => {
        report(40, "繪製文字…");
        if (typeof document !== "undefined" && document.fonts) {
          await document.fonts.ready;
        }
        const canvas = document.createElement("canvas");
        canvas.width = imgSnapshot.naturalWidth;
        canvas.height = imgSnapshot.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("無法建立畫布");
        if (formatSnapshot === "jpg") {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        drawTextOnImage(ctx, imgSnapshot, optsSnapshot, 1);
        const blob = await canvasToBlob(
          canvas,
          formatSnapshot === "png" ? "image/png" : "image/jpeg",
          0.92,
        );
        const name = file.name.replace(/\.[^.]+$/, "") + `_text.${formatSnapshot}`;
        return { outs: [{ name, blob }] };
      },
      onDone: (r) => setResult(r.outs[0] ?? null),
      onError: setError,
    });
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="text-base font-black text-[#0F172A]">圖片加字</h3>
          <p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">
            在圖片上加多行文字，拖曳預覽上的文字調整位置；匯出維持原圖解析度，
            預覽與匯出一致。照片只在你的瀏覽器處理，不上傳伺服器。
          </p>
          {pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="圖片加字" />
            </div>
          )}
          <div className="mt-5">
            <ErrorBox message={error} />
          </div>
          {!img ? (
            <div className="mt-5">
              <UploadBox label="上傳要加字的圖片" hint="支援 JPG / PNG / WebP" onFile={onFile} />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <canvas
                ref={canvasRef}
                data-testid="text-preview"
                className="mx-auto block h-auto max-w-full touch-none rounded-2xl border border-[#E2E8F0]"
                onPointerDown={(e) => {
                  (e.target as HTMLElement).setPointerCapture(e.pointerId);
                  draggingRef.current = true;
                  moveText(e);
                }}
                onPointerMove={(e) => {
                  if (draggingRef.current) moveText(e);
                }}
                onPointerUp={() => {
                  draggingRef.current = false;
                }}
              />
              <p className="text-center text-xs font-medium text-[#475569]">
                在預覽圖上按住拖曳（或點一下）移動文字位置。原圖 {img.naturalWidth}×{img.naturalHeight}px，匯出同尺寸。
              </p>
              <div>
                <label className={labelCls} htmlFor="text-content">
                  文字內容（可多行）
                </label>
                <textarea
                  id="text-content"
                  className={`${inputCls} mt-1.5`}
                  rows={3}
                  value={opts.text}
                  onChange={(e) => patch({ text: e.target.value })}
                  placeholder={"例如：\n生日快樂\nHappy Birthday"}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelCls} htmlFor="text-font-size">
                    字體大小（{opts.fontSize}px，以原圖解析度計算）
                  </label>
                  <input
                    id="text-font-size"
                    type="range"
                    min={12}
                    max={Math.max(120, Math.round(img.naturalWidth / 2))}
                    value={opts.fontSize}
                    onChange={(e) => patch({ fontSize: Number(e.target.value) })}
                    className="mt-1 w-full accent-[#0284C7]"
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="text-stroke-width">
                    描邊寬度（{opts.strokeWidth}px，0 = 無描邊）
                  </label>
                  <input
                    id="text-stroke-width"
                    type="range"
                    min={0}
                    max={40}
                    value={opts.strokeWidth}
                    onChange={(e) => patch({ strokeWidth: Number(e.target.value) })}
                    className="mt-1 w-full accent-[#0284C7]"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className={labelCls} htmlFor="text-color">
                    文字顏色
                  </label>
                  <input
                    id="text-color"
                    type="color"
                    value={opts.color}
                    onChange={(e) => patch({ color: e.target.value })}
                    className="h-11 w-16 cursor-pointer rounded-lg border-2 border-[#E2E8F0] bg-white p-1"
                  />
                  <span className="text-sm font-bold text-[#334155]">{opts.color.toUpperCase()}</span>
                </div>
                <div className="flex items-center gap-3">
                  <label className={labelCls} htmlFor="text-stroke-color">
                    描邊顏色
                  </label>
                  <input
                    id="text-stroke-color"
                    type="color"
                    value={opts.strokeColor}
                    onChange={(e) => patch({ strokeColor: e.target.value })}
                    className="h-11 w-16 cursor-pointer rounded-lg border-2 border-[#E2E8F0] bg-white p-1"
                  />
                  <span className="text-sm font-bold text-[#334155]">{opts.strokeColor.toUpperCase()}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div>
                  <span className={labelCls}>對齊</span>
                  <div className="mt-2">
                    <ChipGroup
                      options={[
                        { value: "left" as CanvasTextAlign, label: "靠左" },
                        { value: "center" as CanvasTextAlign, label: "置中" },
                        { value: "right" as CanvasTextAlign, label: "靠右" },
                      ]}
                      value={opts.align}
                      onChange={(v) => patch({ align: v })}
                    />
                  </div>
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={opts.bold}
                    onChange={(e) => patch({ bold: e.target.checked })}
                    className="h-4 w-4 accent-[#0284C7]"
                  />
                  粗體
                </label>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={opts.shadow}
                    onChange={(e) => patch({ shadow: e.target.checked })}
                    className="h-4 w-4 accent-[#0284C7]"
                  />
                  陰影
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setImg(null);
                  setResult(null);
                  dismissJob();
                }}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <RotateCcw className="h-4 w-4" /> 換一張圖片
              </button>
            </div>
          )}
        </div>
        {result && <ResultPanel title="加字完成" out={result} note="匯出維持原圖解析度。" />}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Type className="h-4 w-4 text-[#0284C7]" /> 匯出
          </h4>
          <div className="mt-3">
            <span className={labelCls}>匯出格式</span>
            <div className="mt-2">
              <ChipGroup
                options={[
                  { value: "png" as const, label: "PNG" },
                  { value: "jpg" as const, label: "JPG" },
                ]}
                value={format}
                onChange={setFormat}
              />
            </div>
          </div>
          <div className="mt-3">
            <PriceLine pricing={pricing} unit="匯出" />
          </div>
          <div className="mt-4">
            <RunButton running={running} disabled={!img || pricing.disabled} onClick={exportImage}>
              匯出圖片（消耗 {pricing.cost} 點）
            </RunButton>
          </div>
        </div>
      </div>
    </div>
  );
}

