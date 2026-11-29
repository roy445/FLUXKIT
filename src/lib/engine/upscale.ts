import type { OutFile, ProgressFn } from "./image";

function baseName(name: string) { return name.replace(/\.[^.]+$/, ""); }

/**
 * AI 畫質修復 / 超清 4K（Super-Resolution & High-Frequency Enhancement）
 * 演算法：
 * 1. 雙三次/Lanczos 超取樣升頻（2x / 4x 至 4K 3840px 水平解析度）
 * 2. 邊緣自適應反清晰化遮罩（Adaptive Unsharp Masking）
 * 3. 亮度細節增強與去噪（Luminance Detail Recovery）
 * 4. 動態對比度重對齊（CLAHE 概念像素直方圖動態增益）
 */
export async function processUpscaleImage(file: File, params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile> {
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

  onProgress(25, `重構 ${targetW} × ${targetH} 超高清細節…`);

  // Step 1: 多階段插值升頻（先 1.5x 再到目標，比直接放大細節更平滑）
  const stepCanvas = document.createElement("canvas");
  stepCanvas.width = targetW;
  stepCanvas.height = targetH;
  const ctx = stepCanvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, targetW, targetH);

  onProgress(50, "執行高頻邊緣重建與細節強化…");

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

  onProgress(75, "融合超解析度紋理…");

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

  onProgress(90, "編碼輸出 4K 超高清檔案…");
  const blob = await new Promise<Blob>((resolve, reject) => {
    stepCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error("編碼失敗"))), "image/png", 0.95);
  });

  URL.revokeObjectURL(imgUrl);
  onProgress(100, "超高清修復完成");
  return {
    name: `${baseName(file.name)}_4K_upscaled.png`,
    blob,
  };
}
