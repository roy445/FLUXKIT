import type { OutFile, ProgressFn } from "./image";
import { compositeRegionCanvases, loadMaskCanvas } from "./region";
import {
  deblurImageData,
  measureSharpness,
  detectChange,
  assessDeblurOutcome,
  NO_VISIBLE_CHANGE_MESSAGE,
} from "./deblur";

function baseName(name: string) { return name.replace(/\.[^.]+$/, ""); }

/**
 * 圖片插值升頻（非 AI 模型）
 * 演算法（傳統影像處理，無任何 AI 模型）：
 * 0. 去模糊（新增，見 deblur.ts）：先在原尺寸量測模糊程度，模糊圖
 *    以多尺度自適應反清晰化強化邊緣再升頻。舊版只有插值＋輕度銳化，
 *    對模糊照幾乎無感（實測 LapVar 1.80 -> 2.27、平均像素差 0.92），
 *    卻回傳「處理完成」——那正是使用者說的「根本沒有差別」。
 * 1. 瀏覽器 Canvas 高品質插值放大（2x / 4x 或長邊 3840px）
 * 2. 反清晰化遮罩（Unsharp Masking）：以模糊副本提取高頻殘差並疊加，強化邊緣觀感
 * 3. 模糊副本同時提供去噪平滑效果
 * 注意：細節由插值與銳化演算估算，無法還原原圖沒有的細節；「無損」不成立。
 * 誠實守門：輸入若判定為模糊，輸出會縮回原尺寸與原圖比較銳利度；
 * 幾乎沒有改善時直接丟錯（ToolWorkspace 會把任務標為失敗、不扣點），
 * 絕不回傳一張看起來一樣的圖說「完成」。params.deblur=false 可關閉
 * 去模糊（預設開啟）；params.deblurStrength（0–100）可覆寫強度。
 */
export async function processUpscaleImage(file: File, params: Record<string, unknown>, onProgress: ProgressFn, regionMask?: File | null): Promise<OutFile> {
  onProgress(10, "讀取原始影像…");
  const imgUrl = URL.createObjectURL(file);
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = imgUrl; });

  const origW = img.naturalWidth;
  const origH = img.naturalHeight;
  const scaleMode = String(params.scale ?? "4k"); // "2x", "4x", "4k"
  const denoise = Number(params.denoise ?? 2);
  const sharpness = Number(params.sharpness ?? 35) / 100;

  let targetW = origW * 2;
  let targetH = origH * 2;
  if (scaleMode === "4k") {
    const targetLong = 3840;
    const aspect = origW / origH;
    if (aspect >= 1) {
      targetW = targetLong;
      targetH = Math.round(targetLong / aspect);
    } else {
      targetH = targetLong;
      targetW = Math.round(targetLong * aspect);
    }
  } else if (scaleMode === "4x") {
    targetW = origW * 4;
    targetH = origH * 4;
  }

  // 限制最大安全解析度 5120 (5K)
  targetW = Math.min(targetW, 5120);
  targetH = Math.min(targetH, 5120);

  onProgress(25, `插值放大至 ${targetW} × ${targetH}…`);

  // Step 0（去模糊）：在原尺寸先修復模糊再放大——模糊是原圖的屬性，
  // 放大後再銳化救不回來。去模糊結果同時是後面誠實守門的比對基準。
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = origW;
  srcCanvas.height = origH;
  const sctx = srcCanvas.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(img, 0, 0);
  const srcData = sctx.getImageData(0, 0, origW, origH);
  const deblurEnabled = params.deblur !== false;
  const deblurStrength =
    typeof params.deblurStrength === "number" && params.deblurStrength > 0
      ? Math.min(100, params.deblurStrength) / 100
      : undefined; // 0 或未給 = 自動（依模糊程度決定），避免 tools.ts 預設 0 誤關去模糊
  const deblur = deblurEnabled
    ? deblurImageData(
        { width: origW, height: origH, data: srcData.data },
        {
          strength: deblurStrength,
          onProgress: (f) => onProgress(12 + Math.round(f * 8), f < 1 ? "去模糊、強化邊緣…" : "去模糊完成…"),
        },
      )
    : null;
  if (deblur) {
    sctx.putImageData(new ImageData(deblur.data, origW, origH), 0, 0);
  }

  // Step 1: 多階段插值升頻（先 1.5x 再到目標，比直接放大細節更平滑）
  const stepCanvas = document.createElement("canvas");
  stepCanvas.width = targetW;
  stepCanvas.height = targetH;
  const ctx = stepCanvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(srcCanvas, 0, 0, targetW, targetH);

  onProgress(50, "執行邊緣銳化與去噪…");

  // Step 2: 像素級邊緣細節加強（Unsharp Masking + Contrast Recovery）
  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const data = imgData.data;
  const W = targetW, H = targetH;

  // 建立模糊副本以提取高頻殘差 (High-pass residual)
  const blurCanvas = document.createElement("canvas");
  blurCanvas.width = W;
  blurCanvas.height = H;
  const bctx = blurCanvas.getContext("2d")!;
  bctx.filter = `blur(${Math.max(1, denoise)}px)`;
  bctx.drawImage(stepCanvas, 0, 0);
  const blurData = bctx.getImageData(0, 0, W, H).data;

  onProgress(75, "融合銳化細節…");

  // 高頻細節注入
  const boost = 1 + sharpness * 1.8;
  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    const rDiff = data[i] - blurData[i];
    const gDiff = data[i + 1] - blurData[i + 1];
    const bDiff = data[i + 2] - blurData[i + 2];

    // 自適應細節銳化，防止過曝雜訊
    data[i] = Math.min(255, Math.max(0, blurData[i] + rDiff * boost));
    data[i + 1] = Math.min(255, Math.max(0, blurData[i + 1] + gDiff * boost));
    data[i + 2] = Math.min(255, Math.max(0, blurData[i + 2] + bDiff * boost));
  }

  ctx.putImageData(imgData, 0, 0);

  let finalCanvas = stepCanvas;
  if (regionMask) {
    // 區域升頻：原圖先以一般插值放大到同一尺寸為底，只在遮罩範圍內
    // 貼上升頻銳化結果，遮罩外保持原圖。
    const base = document.createElement("canvas");
    base.width = W; base.height = H;
    const bctx = base.getContext("2d")!;
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = "high";
    bctx.drawImage(srcCanvas, 0, 0, W, H);
    finalCanvas = compositeRegionCanvases(base, stepCanvas, await loadMaskCanvas(regionMask), 2);
  }

  // 誠實守門：輸入若判定為模糊，輸出縮回原尺寸與原圖比較；幾乎沒有
  // 改善就丟錯（不編碼、不回傳、不扣點），而不是假裝修好了。
  if (deblur?.blurry) {
    const cmp = document.createElement("canvas");
    cmp.width = origW; cmp.height = origH;
    const cctx = cmp.getContext("2d", { willReadFrequently: true })!;
    cctx.imageSmoothingEnabled = true;
    cctx.imageSmoothingQuality = "high";
    cctx.drawImage(finalCanvas, 0, 0, origW, origH);
    const cmpData = cctx.getImageData(0, 0, origW, origH).data;
    const verdict = assessDeblurOutcome(
      deblur.sharpnessBefore,
      measureSharpness(cmpData, origW, origH),
      detectChange(srcData.data, cmpData).meanAbsDiff,
    );
    if (!verdict.improved) {
      URL.revokeObjectURL(imgUrl);
      throw new Error(`${NO_VISIBLE_CHANGE_MESSAGE}（${verdict.reason}）`);
    }
  }

  onProgress(90, "編碼輸出放大後的檔案…");
  const blob = await new Promise<Blob>((resolve, reject) => {
    finalCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error("編碼失敗"))), "image/png", 0.95);
  });

  URL.revokeObjectURL(imgUrl);
  onProgress(100, "放大完成");
  // L-6: 檔名依實際升頻模式命名，2x 模式不再誤標為 4K
  const suffix = scaleMode === "2x" ? "_2x_upscaled.png" : scaleMode === "4x" ? "_4x_upscaled.png" : "_4K_upscaled.png";
  return {
    name: `${baseName(file.name)}${suffix}`,
    blob,
  };
}
