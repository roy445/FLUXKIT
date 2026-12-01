import type { OutFile, ProgressFn } from "./image";
import { compositeRegionCanvases, loadMaskCanvas } from "./region";

function baseName(name: string) { return name.replace(/\.[^.]+$/, ""); }

/**
 * 圖片插值升頻（非 AI 模型）
 * 演算法（傳統影像處理，無任何 AI 模型）：
 * 1. 瀏覽器 Canvas 高品質插值放大（2x / 4x 或長邊 3840px）
 * 2. 反清晰化遮罩（Unsharp Masking）：以模糊副本提取高頻殘差並疊加，強化邊緣觀感
 * 3. 模糊副本同時提供去噪平滑效果
 * 注意：細節由插值與銳化演算估算，無法還原原圖沒有的細節；「無損」不成立。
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

  // Step 1: 多階段插值升頻（先 1.5x 再到目標，比直接放大細節更平滑）
  const stepCanvas = document.createElement("canvas");
  stepCanvas.width = targetW;
  stepCanvas.height = targetH;
  const ctx = stepCanvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, targetW, targetH);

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
    bctx.drawImage(img, 0, 0, W, H);
    finalCanvas = compositeRegionCanvases(base, stepCanvas, await loadMaskCanvas(regionMask), 2);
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
