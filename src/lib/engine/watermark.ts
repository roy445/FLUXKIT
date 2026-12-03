// 浮水印工具引擎：圖片去浮水印、影片去浮水印、影片加浮水印。
// 誠實原則：移除是「重建估算」，不是還原被蓋住的原始像素——
// 圖片用鄰近像素擴散填補（與修復工具同一演算法），只對小範圍、
// 背景單純的浮水印效果好；大範圍或複雜紋理一定會留下痕跡，
// 文案必須先講清楚，絕不收了點數卻交出一個沒有處理的結果。
// 影片去浮水印用 FFmpeg delogo（預設）或局部 boxblur；加浮水印用
// Canvas 產 PNG 文字圖再以 overlay 濾鏡燒進影片。
// 本檔前半是純函式（Node 可直接測試），後半是瀏覽器 / FFmpeg.wasm 操作。
import type { OutFile, ProgressFn } from "./image";
import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
import { maskBounds, type ImageRect } from "./region";

export type WatermarkRect = ImageRect;
export type RemoveMethod = "delogo" | "boxblur";

function baseName(name: string) {
  return name.replace(/\.[^.]+$/, "");
}

/** 浮水印矩形夾取到影格內，並取偶數（delogo / yuv420 對奇數座標不友善）。 */
export function clampWatermarkRect(rect: WatermarkRect, frameW: number, frameH: number): WatermarkRect {
  const even = (v: number) => Math.max(0, Math.round(v / 2) * 2);
  const x = Math.min(Math.max(even(rect.x), 0), Math.max(0, frameW - 2));
  const y = Math.min(Math.max(even(rect.y), 0), Math.max(0, frameH - 2));
  const w = Math.min(Math.max(even(rect.w), 2), frameW - x);
  const h = Math.min(Math.max(even(rect.h), 2), frameH - y);
  return { x, y, w, h };
}

/** delogo 濾鏡：把矩形區域以周圍像素插值抹除（影片去浮水印預設方法）。 */
export function buildDelogoFilter(rect: WatermarkRect): string {
  const r = clampWatermarkRect(rect, 100000, 100000);
  return `delogo=x=${r.x}:y=${r.y}:w=${r.w}:h=${r.h}:show=0`;
}

/**
 * 局部 boxblur 濾鏡（filter_complex）：只把矩形區域模糊，區域外完全不動。
 * 適合 delogo 留下邊緣痕跡時改用；代價是該區域會明顯變糊。
 */
export function buildBoxBlurFilter(rect: WatermarkRect, radius = 10): string {
  const r = clampWatermarkRect(rect, 100000, 100000);
  const rad = Math.min(30, Math.max(2, Math.round(radius)));
  // boxblur 的色度半徑在 yuv420p 下必須 < 6（色度平面只有一半解析度），
  // 否則濾鏡會直接報錯拒絕執行；亮度半徑照常，色度半徑取一半、上限 5。
  const chroma = Math.min(5, Math.max(1, Math.round(rad / 2)));
  return `[0:v]split[a][b];[a]crop=${r.w}:${r.h}:${r.x}:${r.y},boxblur=${rad}:2:${chroma}:1[blur];[b][blur]overlay=${r.x}:${r.y}[out]`;
}

/** 依方法回傳去浮水印濾鏡（vf 或 filter_complex，呼叫端據此下參數）。 */
export function buildWatermarkRemoveFilter(
  rect: WatermarkRect,
  method: RemoveMethod = "delogo",
): { filterType: "vf" | "filter_complex"; filter: string } {
  if (method === "boxblur") return { filterType: "filter_complex", filter: buildBoxBlurFilter(rect) };
  return { filterType: "vf", filter: buildDelogoFilter(rect) };
}

/** 加浮水印 overlay 濾鏡：把 PNG 文字圖貼到 (x, y)，其餘畫面不動。 */
export function buildWatermarkOverlayFilter(x: number, y: number): string {
  return `[0:v][1:v]overlay=${Math.max(0, Math.round(x))}:${Math.max(0, Math.round(y))}`;
}

/**
 * 依遮罩佔比給出誠實難度說明。移除永遠是估算：範圍越小、背景越單純
 * 越可能乾淨；範圍越大，越可能留下可見痕跡。
 */
export function watermarkRemovalAdvice(maskFraction: number): { level: "good" | "fair" | "poor"; text: string } {
  if (!Number.isFinite(maskFraction) || maskFraction <= 0) {
    return { level: "poor", text: "尚未選取範圍，請先圈出浮水印所在的位置。" };
  }
  if (maskFraction <= 0.02) {
    return { level: "good", text: "選取範圍很小，背景單純的話通常能乾淨移除；結果是周圍像素的估算重建，不是還原被蓋住的原始像素。" };
  }
  if (maskFraction <= 0.1) {
    return { level: "fair", text: "選取範圍中等：背景單純時效果不錯；複雜紋理或跨過重要邊緣時，可能留下輕微痕跡。" };
  }
  return { level: "poor", text: "選取範圍偏大：擴散填補只能以周圍顏色估算，複雜區域很可能留下可見痕跡，建議縮小選取範圍再試一次。" };
}

/**
 * 純函式擴散填補（BFS）：從遮罩邊界向內逐層以鄰近已填像素的平均值填補，
 * 再做 smoothPasses 次平滑。與修復工具同一演算法，但操作原始像素陣列，
 * 因此 Node 測試能用真實檔案端到端驗證，瀏覽器端也是同一份程式碼。
 * data 為 RGBA（長度 w*h*4），mask 為 1=需填補；只改動遮罩內的像素。
 */
export function diffusionInpaintPixels(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  smoothPasses = 3,
): void {
  const N = width * height;
  const filled = new Uint8Array(N);
  for (let i = 0; i < N; i++) filled[i] = mask[i] ? 0 : 1;
  const queue: number[] = [];
  const inQueue = new Uint8Array(N);
  const neighbors = (idx: number) => {
    const x = idx % width, y = Math.floor(idx / width);
    const out: number[] = [];
    if (x > 0) out.push(idx - 1);
    if (x < width - 1) out.push(idx + 1);
    if (y > 0) out.push(idx - width);
    if (y < height - 1) out.push(idx + width);
    return out;
  };
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    for (const nb of neighbors(i)) {
      if (!mask[nb]) { queue.push(i); inQueue[i] = 1; break; }
    }
  }
  let qhead = 0;
  while (qhead < queue.length) {
    const idx = queue[qhead++]!;
    let r = 0, g = 0, b = 0, a = 0, cnt = 0;
    for (const nb of neighbors(idx)) {
      if (filled[nb]) { r += data[nb * 4]!; g += data[nb * 4 + 1]!; b += data[nb * 4 + 2]!; a += data[nb * 4 + 3]!; cnt++; }
    }
    if (cnt > 0) {
      data[idx * 4] = r / cnt; data[idx * 4 + 1] = g / cnt; data[idx * 4 + 2] = b / cnt; data[idx * 4 + 3] = a / cnt;
      filled[idx] = 1;
    }
    for (const nb of neighbors(idx)) {
      if (mask[nb] && !filled[nb] && !inQueue[nb]) { queue.push(nb); inQueue[nb] = 1; }
    }
  }
  for (let pass = 0; pass < smoothPasses; pass++) {
    const copy = new Uint8ClampedArray(data);
    for (let i = 0; i < N; i++) {
      if (!mask[i]) continue;
      let r = 0, g = 0, b = 0, cnt = 0;
      for (const nb of neighbors(i)) { r += copy[nb * 4]!; g += copy[nb * 4 + 1]!; b += copy[nb * 4 + 2]!; cnt++; }
      if (cnt > 0) { data[i * 4] = r / cnt; data[i * 4 + 1] = g / cnt; data[i * 4 + 2] = b / cnt; }
    }
  }
}

/** 遮罩畫布的外接矩形（紅色通道 >128 為選取）；空遮罩回 null。 */
export function maskCanvasBounds(maskCanvas: HTMLCanvasElement): ImageRect | null {
  const ctx = maskCanvas.getContext("2d")!;
  const d = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
  const mask = new Uint8Array(maskCanvas.width * maskCanvas.height);
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4]! > 128 ? 1 : 0;
  return maskBounds(mask, maskCanvas.width, maskCanvas.height);
}

// ---------- 瀏覽器 canvas 操作 ----------

export interface TextWatermarkOptions {
  fontSizePx: number;
  color?: string;
  opacity?: number;
  angleDeg?: number;
  fontFamily?: string;
}

/** 在 canvas 2d context 上以 (x, y) 為中心畫文字浮水印（預覽與最終版共用）。 */
export function drawTextWatermark(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: TextWatermarkOptions,
): void {
  const size = Math.max(8, Math.round(opts.fontSizePx));
  const family = opts.fontFamily ?? "sans-serif";
  ctx.save();
  ctx.globalAlpha = opts.opacity ?? 0.5;
  ctx.fillStyle = opts.color ?? "#ffffff";
  ctx.font = `bold ${size}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.translate(x, y);
  ctx.rotate(((opts.angleDeg ?? 0) * Math.PI) / 180);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** 把文字浮水印畫成透明底 PNG Blob（供影片 overlay 用；瀏覽器端）。 */
export async function renderTextWatermarkPNG(text: string, opts: TextWatermarkOptions): Promise<Blob> {
  const size = Math.max(8, Math.round(opts.fontSizePx));
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `bold ${size}px ${opts.fontFamily ?? "sans-serif"}`;
  const textW = Math.ceil(measure.measureText(text).width);
  const pad = Math.ceil(size * 0.4);
  const c = document.createElement("canvas");
  c.width = textW + pad * 2;
  c.height = size + pad * 2;
  const ctx = c.getContext("2d")!;
  drawTextWatermark(ctx, text, c.width / 2, c.height / 2, opts);
  const blob = await new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error("浮水印 PNG 編碼失敗"))), "image/png"),
  );
  return blob;
}

/** 從影片檔擷取一幀（預設第 1 秒）做為預覽底圖；回傳 data URL 與影格尺寸。 */
export async function captureVideoFrame(
  file: File,
  timeSec = 1,
): Promise<{ frameUrl: string; width: number; height: number; duration: number }> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.src = url;
    await new Promise<void>((res, rej) => {
      video.onloadedmetadata = () => res();
      video.onerror = () => rej(new Error("影片讀取失敗"));
    });
    const t = Math.min(Math.max(0, timeSec), Math.max(0, (video.duration || 1) - 0.1));
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      video.currentTime = t;
    });
    const c = document.createElement("canvas");
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext("2d")!.drawImage(video, 0, 0);
    return { frameUrl: c.toDataURL("image/png"), width: video.videoWidth, height: video.videoHeight, duration: video.duration };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadImageElement(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("圖片讀取失敗"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 圖片去浮水印（瀏覽器端）：以 SelectionStep 遮罩 + 擴散填補重建。
 * 遮罩為空或超過 50% 時直接拋錯，絕不輸出「看起來沒處理」的假結果。
 */
export async function removeImageWatermark(
  imageFile: File,
  maskFile: File,
  params: Record<string, unknown>,
  onProgress: ProgressFn,
): Promise<OutFile> {
  const img = await loadImageElement(imageFile);
  const maskImg = await loadImageElement(maskFile);
  const W = img.naturalWidth, H = img.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = W; maskCanvas.height = H;
  const mctx = maskCanvas.getContext("2d")!;
  const feather = Number(params.feather ?? 2);
  if (feather > 0) {
    mctx.filter = `blur(${feather}px)`;
    mctx.drawImage(maskImg, 0, 0, W, H);
    mctx.filter = "none";
  } else {
    mctx.drawImage(maskImg, 0, 0, W, H);
  }
  const imgData = ctx.getImageData(0, 0, W, H);
  const maskData = mctx.getImageData(0, 0, W, H);
  const N = W * H;
  const mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) mask[i] = maskData.data[i * 4]! > 128 ? 1 : 0;
  const maskedCount = mask.reduce((a, b) => a + b, 0);
  if (maskedCount === 0) throw new Error("遮罩為空，請先選取浮水印所在的範圍");
  if (maskedCount > N * 0.5) throw new Error("選取範圍超過 50%，擴散填補品質會明顯下降，請縮小選取範圍");
  onProgress(20, `浮水印範圍 ${maskedCount} 像素，開始擴散填補…`);
  diffusionInpaintPixels(imgData.data, mask, W, H, Number(params.smooth ?? 3));
  ctx.putImageData(imgData, 0, 0);
  onProgress(95, "去浮水印完成");
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), "image/png"),
  );
  return { name: baseName(imageFile.name) + "_nowm.png", blob };
}

/**
 * 影片去浮水印（FFmpeg.wasm）：rect 為影片像素座標的浮水印矩形。
 * 預設 delogo（以周圍像素插值抹除）；method=boxblur 時改為局部模糊。
 * 音訊原樣複製（-c:a copy），不重新編碼聲音。
 */
export async function removeVideoWatermark(
  videoFile: File,
  rect: WatermarkRect,
  params: Record<string, unknown>,
  onProgress: ProgressFn,
): Promise<OutFile> {
  if (![rect.x, rect.y, rect.w, rect.h].every((v) => Number.isFinite(v))) {
    throw new Error("浮水印位置無效，請先在影格上框出浮水印範圍");
  }
  const ff = await getFFmpeg(onProgress);
  const inputName = "input" + (videoFile.name.includes(".") ? videoFile.name.slice(videoFile.name.lastIndexOf(".")) : ".mp4");
  await ff.writeFile(inputName, await fetchFile(videoFile));
  const method = (String(params.method ?? "delogo") === "boxblur" ? "boxblur" : "delogo") as RemoveMethod;
  const { filterType, filter } = buildWatermarkRemoveFilter(rect, method);
  const crf = String(params.crf ?? 23);
  const preset = String(params.preset ?? "fast");
  const outName = baseName(videoFile.name) + "_nowm.mp4";
  let exit: number;
  if (filterType === "vf") {
    exit = await ff.exec(["-i", inputName, "-vf", filter, "-c:v", "libx264", "-preset", preset, "-crf", crf, "-c:a", "copy", outName]);
  } else {
    exit = await ff.exec(["-i", inputName, "-filter_complex", filter, "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-preset", preset, "-crf", crf, "-c:a", "copy", outName]);
  }
  if (exit !== 0) throw new Error("FFmpeg 去浮水印失敗（exit code " + exit + "），請確認影片格式與選取範圍");
  const data = await ff.readFile(outName);
  const blob = new Blob([data as BlobPart], { type: "video/mp4" });
  await ff.deleteFile(inputName).catch(() => {});
  await ff.deleteFile(outName).catch(() => {});
  return { name: outName, blob };
}

/**
 * 影片加浮水印（FFmpeg.wasm）：overlayPng 為 renderTextWatermarkPNG 產生的
 * 透明底 PNG，貼在影片像素座標 (x, y)。音訊原樣複製。
 */
export async function addVideoWatermark(
  videoFile: File,
  overlayPng: Blob,
  x: number,
  y: number,
  params: Record<string, unknown>,
  onProgress: ProgressFn,
): Promise<OutFile> {
  const ff = await getFFmpeg(onProgress);
  const inputName = "input" + (videoFile.name.includes(".") ? videoFile.name.slice(videoFile.name.lastIndexOf(".")) : ".mp4");
  await ff.writeFile(inputName, await fetchFile(videoFile));
  await ff.writeFile("wm.png", new Uint8Array(await overlayPng.arrayBuffer()));
  const filter = buildWatermarkOverlayFilter(x, y);
  const crf = String(params.crf ?? 23);
  const preset = String(params.preset ?? "fast");
  const outName = baseName(videoFile.name) + "_wm.mp4";
  const exit = await ff.exec(["-i", inputName, "-i", "wm.png", "-filter_complex", filter, "-c:v", "libx264", "-preset", preset, "-crf", crf, "-c:a", "copy", outName]);
  if (exit !== 0) throw new Error("FFmpeg 加浮水印失敗（exit code " + exit + "），請確認影片格式");
  const data = await ff.readFile(outName);
  const blob = new Blob([data as BlobPart], { type: "video/mp4" });
  await ff.deleteFile(inputName).catch(() => {});
  await ff.deleteFile("wm.png").catch(() => {});
  await ff.deleteFile(outName).catch(() => {});
  return { name: outName, blob };
}
