// 圖片取色工作區（專用）：上傳圖片 → 選主色數量 → 取色（median-cut 量化）
// → 色票卡（色塊、HEX、覆蓋率，點一下複製）+ 下載色票圖（已付費結果，
// 下載不另外收費）。主色是區域平均色，介面上明講。全部瀏覽器端處理，不使用 AI。
"use client";
import { useState } from "react";
import { Palette, Copy, Check, Download, RotateCcw } from "lucide-react";
import { getTool } from "@/lib/tools";
import { extractPalette, type PaletteColor } from "@/lib/palette";
import { downloadBlob } from "@/lib/download";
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
  ChipGroup,
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-palette")!;

/** 色票圖：橫排色塊 + 下方 HEX 標籤（取色當下就畫好，隨結果一起交付）。 */
async function renderPaletteStrip(colors: PaletteColor[]): Promise<Blob> {
  const swatchW = 200;
  const swatchH = 200;
  const labelH = 56;
  const canvas = document.createElement("canvas");
  canvas.width = swatchW * colors.length;
  canvas.height = swatchH + labelH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("無法建立畫布");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  colors.forEach((c, i) => {
    ctx.fillStyle = c.hex;
    ctx.fillRect(i * swatchW, 0, swatchW, swatchH);
    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 30px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(c.hex, i * swatchW + swatchW / 2, swatchH + 38);
  });
  return canvasToBlob(canvas, "image/png");
}

export function PaletteWorkspace() {
  const pricing = useToolPricing("palette", 5);
  const { runnerJob, dismissJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "img-palette" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [count, setCount] = useState("6");
  const [error, setError] = useState("");
  const [colors, setColors] = useState<PaletteColor[] | null>(null);
  const [strip, setStrip] = useState<OutFile | null>(null);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  async function onFile(f: File) {
    const maxMb = pricing.me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    try {
      const { img: loaded, url } = await loadImageFile(f);
      setFile(f);
      setImg(loaded);
      setPreviewUrl(url);
      setColors(null);
      setStrip(null);
      setError("");
      dismissJob();
    } catch (e) {
      setError(e instanceof Error ? e.message : "圖片無法讀取");
    }
  }

  function extract() {
    if (!file || !img) {
      setError("請先上傳圖片");
      return;
    }
    setError("");
    const imgSnapshot = img;
    const wanted = Number(count);
    run({
      toolId: "img-palette",
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { count: wanted },
      render: async (report) => {
        report(40, "分析圖片顏色…");
        // 縮到長邊 200px 再取樣：主色結果幾乎不變，速度快很多。
        const scale = Math.min(1, 200 / Math.max(imgSnapshot.naturalWidth, imgSnapshot.naturalHeight));
        const w = Math.max(1, Math.round(imgSnapshot.naturalWidth * scale));
        const h = Math.max(1, Math.round(imgSnapshot.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("無法建立畫布");
        ctx.drawImage(imgSnapshot, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h);
        const found = extractPalette(data.data, wanted);
        if (found.length === 0) {
          throw new Error("這張圖片幾乎全是透明像素，取不到顏色（沒有扣點）");
        }
        const stripBlob = await renderPaletteStrip(found);
        return { outs: [{ name: "palette.png", blob: stripBlob }], data: found };
      },
      onDone: (r) => {
        setColors((r.data as PaletteColor[]) ?? null);
        setStrip(r.outs[0] ?? null);
      },
      onError: setError,
    });
  }

  async function copyHex(hex: string) {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      setTimeout(() => setCopiedHex(null), 2000);
    } catch {
      setError("複製失敗，請手動抄下色碼");
    }
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h3 className="text-base font-black text-[#0F172A]">圖片取色</h3>
          <p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">
            從圖片取出主色與覆蓋率，點色票複製 HEX 色碼。主色是畫面區域的平均色，
            漸層或細節多的照片取出的會是混合後的色調。照片只在你的瀏覽器處理，不上傳伺服器。
          </p>
          {pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="圖片取色" />
            </div>
          )}
          <div className="mt-5">
            <ErrorBox message={error} />
          </div>
          {!img ? (
            <div className="mt-5">
              <UploadBox label="上傳要取色的圖片" hint="支援 JPG / PNG / WebP" onFile={onFile} />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {previewUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewUrl}
                  alt="取色來源圖片"
                  className="mx-auto max-h-72 w-auto max-w-full rounded-2xl border border-[#E2E8F0]"
                />
              )}
              <div>
                <span className={labelCls}>主色數量</span>
                <div className="mt-2">
                  <ChipGroup
                    options={[
                      { value: "4", label: "4 色" },
                      { value: "6", label: "6 色" },
                      { value: "8", label: "8 色" },
                      { value: "10", label: "10 色" },
                    ]}
                    value={count}
                    onChange={setCount}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setImg(null);
                  setPreviewUrl(null);
                  setColors(null);
                  setStrip(null);
                  dismissJob();
                }}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <RotateCcw className="h-4 w-4" /> 換一張圖片
              </button>
            </div>
          )}
        </div>

        {colors && (
          <div className="rounded-3xl border-2 border-emerald-200 bg-white p-6 shadow-sm">
            <h4 className="text-sm font-black text-[#0F172A]">主色（點色票複製 HEX）</h4>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="palette-colors">
              {colors.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => copyHex(c.hex)}
                  className="overflow-hidden rounded-2xl border-2 border-[#E2E8F0] text-left transition hover:border-[#0284C7]"
                >
                  <span className="block h-20 w-full" style={{ backgroundColor: c.hex }} />
                  <span className="flex items-center justify-between gap-1 bg-white px-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-black text-[#0F172A]">{c.hex}</span>
                      <span className="block text-xs font-medium text-[#64748B]">覆蓋率 {c.percent}%</span>
                    </span>
                    {copiedHex === c.hex ? (
                      <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                    )}
                  </span>
                </button>
              ))}
            </div>
            {copiedHex && (
              <p className="mt-3 text-sm font-bold text-emerald-700">已複製 {copiedHex}</p>
            )}
            {strip && (
              <button
                type="button"
                onClick={() => downloadBlob(strip.blob, strip.name)}
                className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
              >
                <Download className="h-4 w-4" /> 下載色票圖 palette.png（不另外扣點）
              </button>
            )}
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Palette className="h-4 w-4 text-[#0284C7]" /> 取色
          </h4>
          <div className="mt-3">
            <PriceLine pricing={pricing} unit="取色" />
          </div>
          <div className="mt-4">
            <RunButton running={running} disabled={!img || pricing.disabled} onClick={extract}>
              開始取色（消耗 {pricing.cost} 點）
            </RunButton>
          </div>
        </div>
      </div>
    </div>
  );
}
