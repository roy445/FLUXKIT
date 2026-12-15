// 證件照製作工作區（專用）：上傳照片 → 選一吋/二吋 → 選背景（原圖/白底/藍底）
// → 拖曳+縮放把臉放進框（頭部參考線只是輔助，位置由你手動調整，沒有臉部偵測）
// → 匯出單張 JPG 或 4×6 排版。換底用色度鍵去背（取四角背景色），
// 適合單色背景照片；全部瀏覽器端處理，照片不上傳，不使用 AI。
"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, IdCard } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  ID_PHOTO_SIZES,
  ID_PHOTO_SHEET,
  ID_PHOTO_BLUE,
  idPhotoSheetLayout,
  type IdPhotoSize,
} from "@/lib/image-tools";
import { removeBackground } from "@/lib/engine/repair";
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
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-id-photo")!;
type BgMode = "original" | "white" | "blue";

interface Framing {
  zoom: number;
  /** 圖片中心相對框中心的偏移（框寬/高的比例，-0.5..0.5） */
  offsetX: number;
  offsetY: number;
}

/** 把照片以 cover 方式畫進證件照框（預覽與匯出共用，差別只在畫布尺寸）。 */
function drawFramed(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement,
  size: IdPhotoSize,
  framing: Framing,
  bg: BgMode,
) {
  const { pxW: tw, pxH: th } = size;
  if (bg === "white") {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, tw, th);
  } else if (bg === "blue") {
    ctx.fillStyle = ID_PHOTO_BLUE;
    ctx.fillRect(0, 0, tw, th);
  }
  const scale = Math.max(tw / source.naturalWidth, th / source.naturalHeight) * framing.zoom;
  const dw = source.naturalWidth * scale;
  const dh = source.naturalHeight * scale;
  // 夾住偏移，確保照片永遠蓋滿整個框（不會露出空白邊）。
  const maxOffX = Math.max(0, (dw - tw) / 2);
  const maxOffY = Math.max(0, (dh - th) / 2);
  const dx = (tw - dw) / 2 + Math.max(-maxOffX, Math.min(maxOffX, framing.offsetX * tw));
  const dy = (th - dh) / 2 + Math.max(-maxOffY, Math.min(maxOffY, framing.offsetY * th));
  ctx.drawImage(source, dx, dy, dw, dh);
}

export function IdPhotoWorkspace() {
  const pricing = useToolPricing("idPhoto", 15);
  const { runnerJob, dismissJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "img-id-photo" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [cutout, setCutout] = useState<{ file: File; img: HTMLImageElement } | null>(null);
  const [sizeId, setSizeId] = useState("1inch");
  const [bg, setBg] = useState<BgMode>("original");
  const [tolerance, setTolerance] = useState(40);
  const [framing, setFraming] = useState<Framing>({ zoom: 1, offsetX: 0, offsetY: 0 });
  const [error, setError] = useState("");
  const [result, setResult] = useState<OutFile | null>(null);
  const [cutting, setCutting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);

  const size = ID_PHOTO_SIZES.find((s) => s.id === sizeId) ?? ID_PHOTO_SIZES[0];
  const sheet = useMemo(() => idPhotoSheetLayout(size), [size]);
  const source = bg === "original" ? img : cutout && cutout.file === file ? cutout.img : img;

  // 換底：色度鍵去背（容忍度改變時 300ms 後重算，避免拖滑桿時狂算）。
  useEffect(() => {
    if (!file || bg === "original") return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setCutting(true);
      removeBackground(file, { tolerance }, () => {})
        .then(async (out) => {
          const url = URL.createObjectURL(out.blob);
          const el = new Image();
          await new Promise<void>((res, rej) => {
            el.onload = () => res();
            el.onerror = rej;
            el.src = url;
          });
          if (!cancelled) setCutout({ file, img: el });
        })
        .catch(() => {
          if (!cancelled) setError("換底處理失敗，請換一張單色背景的照片再試");
        })
        .finally(() => {
          if (!cancelled) setCutting(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [file, bg, tolerance]);

  // 預覽：與匯出同一支 drawFramed，畫布就是證件照實際像素。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    canvas.width = size.pxW;
    canvas.height = size.pxH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size.pxW, size.pxH);
    drawFramed(ctx, source, size, framing, bg);
  }, [source, size, framing, bg]);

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
      setFraming({ zoom: 1, offsetX: 0, offsetY: 0 });
      setResult(null);
      setError("");
      dismissJob();
    } catch (e) {
      setError(e instanceof Error ? e.message : "圖片無法讀取");
    }
  }

  const renderSingle = useCallback(async (): Promise<HTMLCanvasElement> => {
    if (!source) throw new Error("請先上傳照片");
    const canvas = document.createElement("canvas");
    canvas.width = size.pxW;
    canvas.height = size.pxH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("無法建立畫布");
    if (bg === "original") {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, size.pxW, size.pxH);
    }
    drawFramed(ctx, source, size, framing, bg);
    return canvas;
  }, [source, size, framing, bg]);

  function exportSingle() {
    if (!file) return;
    setError("");
    run({
      toolId: "img-id-photo",
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { size: size.id, background: bg, kind: "single" },
      render: async (report) => {
        report(40, "製作證件照…");
        const canvas = await renderSingle();
        const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
        return { outs: [{ name: `id-photo-${size.id}-${size.pxW}x${size.pxH}.jpg`, blob }] };
      },
      onDone: (r) => setResult(r.outs[0] ?? null),
      onError: setError,
    });
  }

  function exportSheet() {
    if (!file) return;
    setError("");
    run({
      toolId: "img-id-photo",
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { size: size.id, background: bg, kind: "sheet" },
      render: async (report) => {
        report(40, "排版 4×6…");
        const single = await renderSingle();
        const canvas = document.createElement("canvas");
        canvas.width = ID_PHOTO_SHEET.pxW;
        canvas.height = ID_PHOTO_SHEET.pxH;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("無法建立畫布");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        for (const pos of sheet.positions) {
          ctx.drawImage(single, pos.x, pos.y);
          // 淺色裁切參考線（沖印後沿線剪）。
          ctx.strokeStyle = "#CBD5E1";
          ctx.lineWidth = 1;
          ctx.strokeRect(pos.x + 0.5, pos.y + 0.5, size.pxW - 1, size.pxH - 1);
        }
        const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
        return { outs: [{ name: `id-photo-${size.id}-4x6-sheet.jpg`, blob }] };
      },
      onDone: (r) => setResult(r.outs[0] ?? null),
      onError: setError,
    });
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="text-base font-black text-[#0F172A]">證件照製作</h3>
          <p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">
            一吋 2.5×3.5cm（295×413px）、二吋 3.5×4.5cm（413×531px），皆為 300dpi。
            換白底／藍底適合單色背景照片，複雜背景或頭髮邊緣可能不完美。
            位置由你拖曳調整（沒有臉部自動偵測）。照片只在你的瀏覽器處理，不上傳伺服器。
          </p>
          {pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="證件照製作" />
            </div>
          )}
          <div className="mt-5">
            <ErrorBox message={error} />
          </div>
          {!img ? (
            <div className="mt-5">
              <UploadBox label="上傳你的照片" hint="支援 JPG / PNG / WebP，正面、光線均勻效果最好" onFile={onFile} />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="relative mx-auto w-fit max-w-full">
                <canvas
                  ref={canvasRef}
                  data-testid="idphoto-preview"
                  className="block h-auto max-w-full touch-none rounded-lg border-2 border-[#E2E8F0] bg-white"
                  style={{ width: Math.min(size.pxW, 320) }}
                  onPointerDown={(e) => {
                    (e.target as HTMLElement).setPointerCapture(e.pointerId);
                    dragRef.current = { x: e.clientX, y: e.clientY, offsetX: framing.offsetX, offsetY: framing.offsetY };
                  }}
                  onPointerMove={(e) => {
                    const drag = dragRef.current;
                    const canvas = canvasRef.current;
                    if (!drag || !canvas) return;
                    const rect = canvas.getBoundingClientRect();
                    setFraming((fr) => ({
                      ...fr,
                      offsetX: drag.offsetX + (e.clientX - drag.x) / rect.width,
                      offsetY: drag.offsetY + (e.clientY - drag.y) / rect.height,
                    }));
                  }}
                  onPointerUp={() => {
                    dragRef.current = null;
                  }}
                />
                {/* 頭部參考線：只是輔助對位，匯出時不會出現 */}
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  viewBox="0 0 100 140"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <ellipse cx="50" cy="52" rx="26" ry="36" fill="none" stroke="rgba(2,132,199,0.65)" strokeWidth="1" strokeDasharray="3 2" />
                  <line x1="8" y1="46" x2="92" y2="46" stroke="rgba(2,132,199,0.45)" strokeWidth="0.7" strokeDasharray="3 2" />
                </svg>
              </div>
              <p className="text-center text-xs font-medium text-[#475569]">
                拖曳照片調整位置，讓頭部大致落在虛線橢圓內、眼睛接近水平參考線。
                目前尺寸 {size.label}（{size.pxW}×{size.pxH}px）。
                {cutting && " 換底處理中…"}
              </p>
              <div>
                <span className={labelCls}>尺寸</span>
                <div className="mt-2">
                  <ChipGroup
                    options={ID_PHOTO_SIZES.map((s) => ({ value: s.id, label: `${s.label}（${s.pxW}×${s.pxH}px）` }))}
                    value={sizeId}
                    onChange={setSizeId}
                  />
                </div>
              </div>
              <div>
                <span className={labelCls}>背景</span>
                <div className="mt-2">
                  <ChipGroup
                    options={[
                      { value: "original" as BgMode, label: "原圖背景" },
                      { value: "white" as BgMode, label: "換白底" },
                      { value: "blue" as BgMode, label: "換藍底" },
                    ]}
                    value={bg}
                    onChange={setBg}
                  />
                </div>
                {bg !== "original" && (
                  <div className="mt-3">
                    <label className={labelCls} htmlFor="idphoto-tolerance">
                      換底容忍度（{tolerance}）：越大去掉越多與背景相近的顏色，太大會吃掉衣服或頭髮邊緣
                    </label>
                    <input
                      id="idphoto-tolerance"
                      type="range"
                      min={10}
                      max={150}
                      value={tolerance}
                      onChange={(e) => setTolerance(Number(e.target.value))}
                      className="mt-1 w-full accent-[#0284C7]"
                    />
                  </div>
                )}
              </div>
              <div>
                <label className={labelCls} htmlFor="idphoto-zoom">
                  縮放（{framing.zoom.toFixed(2)}×）
                </label>
                <input
                  id="idphoto-zoom"
                  type="range"
                  min={1}
                  max={3}
                  step={0.01}
                  value={framing.zoom}
                  onChange={(e) => setFraming((fr) => ({ ...fr, zoom: Number(e.target.value) }))}
                  className="mt-1 w-full accent-[#0284C7]"
                />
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
                <RotateCcw className="h-4 w-4" /> 換一張照片
              </button>
            </div>
          )}
        </div>
        {result && <ResultPanel title="證件照完成" out={result} note="下載後即可上傳證件系統或拿去沖印。" />}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <IdCard className="h-4 w-4 text-[#0284C7]" /> 匯出
          </h4>
          <div className="mt-3">
            <PriceLine pricing={pricing} unit="匯出" />
          </div>
          <div className="mt-4 space-y-3">
            <RunButton running={running} disabled={!img || pricing.disabled || cutting} onClick={exportSingle}>
              匯出單張 JPG（{size.pxW}×{size.pxH}px，{pricing.cost} 點）
            </RunButton>
            <RunButton running={running} disabled={!img || pricing.disabled || cutting} onClick={exportSheet}>
              匯出 4×6 排版（{ID_PHOTO_SHEET.pxW}×{ID_PHOTO_SHEET.pxH}px，{sheet.count} 張，{pricing.cost} 點）
            </RunButton>
          </div>
          <p className="mt-3 text-xs font-medium leading-relaxed text-[#64748B]">
            4×6 排版是 {sheet.cols}×{sheet.rows} 共 {sheet.count} 張，附淺色裁切線，沖印後沿線剪下。
            單張與排版各算一次匯出、各自扣點。
          </p>
        </div>
      </div>
    </div>
  );
}
