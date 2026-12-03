// 真實去模糊（deblur）：傳統影像處理，無任何 AI 模型。
// 背景：本地升頻（upscale.ts）只有插值＋輕度反清晰化遮罩，對真正
// 模糊的照片幾乎看不出差別（實測：高斯模糊 r=6 的 800x600 圖，
// Laplacian 變異數 1.80 -> 2.27，平均像素差異 0.92/255——肉眼無感），
// 卻回傳「處理完成」甚至扣點，看起來像收錢沒做事。本模組是修正：
// 在升頻「之前」先對原圖做自適應去模糊，讓模糊輸入真的變銳利，
// 並能量化「到底有沒有變」——沒變就報錯、不扣點。
//
// 演算法（全是像素運算，不上傳、不調模型）：
// 1. 以亮度 Laplacian 變異數量化模糊程度（blurry 判定門檻 50：
//    實測 r=6 模糊圖 2.3、輕微模糊 r=2 圖 29.6、清晰圖 4125、純色圖 0）。
// 2. 多尺度自適應反清晰化：小半徑（r=2）抓細邊緣、大半徑（r=6）
//    抓寬邊緣與局部對比；增益依模糊程度自動加強（越糊越強），
//    並以邊緣遮罩壓住平坦區，避免放大噪點；每像素增量夾在 ±48
//    以內，避免白邊光暈。
// 3. 變更偵測：輸出 vs 輸入的平均絕對差與變化像素比；完全沒變
//    就是 no-op，呼叫端必須報錯而不是假裝成功。
// 本檔不依賴 DOM（只吃 { width, height, data: Uint8ClampedArray }），
// 所以 Node（tsx 測試）與瀏覽器（Canvas ImageData）都能用。

export interface ImagePixels {
  width: number;
  height: number;
  /** RGBA，每像素 4 個位元組（與 Canvas ImageData 相同排列）。ArrayBuffer
   * 泛型是為了讓 new ImageData(data, w, h) 在 TS 下成立。 */
  data: Uint8ClampedArray<ArrayBuffer>;
}

export interface SharpnessStats {
  /** 亮度 Laplacian 變異數：越大越銳利。模糊照片通常 < 50。 */
  laplacianVariance: number;
  /** 亮度 Laplacian 平均絕對值：純色圖為 0，有內容的圖 > 0。 */
  edgeEnergy: number;
}

/** 判定為「模糊」的 Laplacian 變異數門檻（實測校準，見檔頭）。 */
export const BLURRY_LAP_VAR_THRESHOLD = 50;
/** 有內容（非純色）的邊緣能量下限：低於此值不套用 no-op 守門。 */
export const EDGE_ENERGY_FLOOR = 0.25;
/** 去模糊後（輸出縮回原尺寸比較）可接受的最小改善倍率。 */
export const MIN_VISIBLE_IMPROVEMENT_RATIO = 1.25;
/** 去模糊後可接受的最小平均像素差異（0–255）。 */
export const MIN_VISIBLE_MEAN_ABS_DIFF = 1.0;

export function measureSharpness(data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): SharpnessStats {
  const n = width * height;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  let sum = 0;
  let sum2 = 0;
  let absSum = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = -4 * gray[i] + gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width];
      sum += lap;
      sum2 += lap * lap;
      absSum += Math.abs(lap);
      count++;
    }
  }
  if (count === 0) return { laplacianVariance: 0, edgeEnergy: 0 };
  const mean = sum / count;
  return {
    laplacianVariance: Math.max(0, sum2 / count - mean * mean),
    edgeEnergy: absSum / count,
  };
}

// ---- 盒式模糊（3 次滑動視窗 ≈ 高斯模糊），O(n)，邊緣夾取 ----
function boxBlurHorizontal(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const out = new Float32Array(src.length);
  const win = 2 * radius + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[row + Math.min(width - 1, Math.max(0, k))];
    for (let x = 0; x < width; x++) {
      out[row + x] = acc / win;
      const sub = src[row + Math.min(width - 1, Math.max(0, x - radius))];
      const add = src[row + Math.min(width - 1, Math.max(0, x + radius + 1))];
      acc += add - sub;
    }
  }
  return out;
}

function boxBlurVertical(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const out = new Float32Array(src.length);
  const win = 2 * radius + 1;
  for (let x = 0; x < width; x++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[Math.min(height - 1, Math.max(0, k)) * width + x];
    for (let y = 0; y < height; y++) {
      out[y * width + x] = acc / win;
      const sub = src[Math.min(height - 1, Math.max(0, y - radius)) * width + x];
      const add = src[Math.min(height - 1, Math.max(0, y + radius + 1)) * width + x];
      acc += add - sub;
    }
  }
  return out;
}

/** 三次盒式模糊 ≈ 高斯模糊（半徑 radius）。 */
function gaussianApprox(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  let cur = src;
  for (let pass = 0; pass < 3; pass++) {
    cur = boxBlurVertical(boxBlurHorizontal(cur, width, height, radius), width, height, radius);
  }
  return cur;
}

export interface ChangeStats {
  /** 平均每通道絕對差（0–255）。 */
  meanAbsDiff: number;
  /** 任一通道差 > 4 的像素比例（0–1）。 */
  changedPixelRatio: number;
  /** 是否有可見變化（任一指標超過門檻）。 */
  changed: boolean;
}

export function detectChange(
  before: Uint8ClampedArray<ArrayBuffer>,
  after: Uint8ClampedArray<ArrayBuffer>,
  opts?: { meanAbsDiffFloor?: number; changedPixelFloor?: number },
): ChangeStats {
  const meanFloor = opts?.meanAbsDiffFloor ?? 0.5;
  const pixelFloor = opts?.changedPixelFloor ?? 0.02;
  const pixels = before.length / 4;
  let diff = 0;
  let changedPixels = 0;
  for (let i = 0; i < before.length; i += 4) {
    const d0 = Math.abs(before[i] - after[i]);
    const d1 = Math.abs(before[i + 1] - after[i + 1]);
    const d2 = Math.abs(before[i + 2] - after[i + 2]);
    diff += d0 + d1 + d2;
    if (d0 > 4 || d1 > 4 || d2 > 4) changedPixels++;
  }
  const meanAbsDiff = pixels === 0 ? 0 : diff / pixels / 3;
  const changedPixelRatio = pixels === 0 ? 0 : changedPixels / pixels;
  return {
    meanAbsDiff,
    changedPixelRatio,
    changed: meanAbsDiff >= meanFloor || changedPixelRatio >= pixelFloor,
  };
}

export interface DeblurOptions {
  /**
   * 去模糊強度 0–1；不給則依模糊程度自動決定（越糊越強，清晰圖只
   * 做輕度銳化）。呼叫端可用 params.deblurStrength（0–100）覆寫。
   */
  strength?: number;
  onProgress?: (fraction: number) => void;
}

export interface DeblurResult extends ImagePixels {
  sharpnessBefore: SharpnessStats;
  sharpnessAfter: SharpnessStats;
  /** sharpnessAfter.laplacianVariance / sharpnessBefore（before 為 0 時為 1）。 */
  improvementRatio: number;
  meanAbsDiff: number;
  changedPixelRatio: number;
  /** deblur 本身是否造成可見像素變化（純色圖為 false）。 */
  changed: boolean;
  /** 輸入是否判定為模糊（Laplacian 變異數 < 門檻）。 */
  blurry: boolean;
  /** 實際使用的強度 0–1。 */
  strength: number;
}

export function deblurImageData(input: ImagePixels, options?: DeblurOptions): DeblurResult {
  const { width, height, data } = input;
  const onProgress = options?.onProgress;
  onProgress?.(0.05);

  const before = measureSharpness(data, width, height);
  const blurry = before.laplacianVariance < BLURRY_LAP_VAR_THRESHOLD;
  // 自動強度：log 尺度在 LapVar 5（很糊）-> 1.0 與 500（已銳利）-> 0 之間內插。
  let strength = options?.strength;
  if (strength === undefined || Number.isNaN(strength)) {
    const lo = Math.log10(5);
    const hi = Math.log10(500);
    const v = Math.log10(Math.max(1, before.laplacianVariance));
    strength = Math.min(1, Math.max(0, (hi - v) / (hi - lo)));
  }
  strength = Math.min(1, Math.max(0, strength));

  const n = width * height;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  onProgress?.(0.2);

  // 兩尺度模糊底：細邊緣（r=2）與寬邊緣＋局部對比（r=6）。
  const blurSmall = gaussianApprox(gray, width, height, 2);
  onProgress?.(0.5);
  const blurLarge = gaussianApprox(gray, width, height, 6);
  onProgress?.(0.7);

  // 增益：越糊越強；清晰圖只做輕度銳化，避免把雜訊放大。
  const gainFine = 0.6 + 2.2 * strength;
  const gainBroad = 0.25 + 0.75 * strength;

  // 邊緣遮罩：只在真的有邊緣的地方加強，平坦區幾乎不動。
  // 以 |細節| 經小模糊平滑，避免單點噪聲造成斑點。
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = Math.min(1, Math.abs(gray[i] - blurSmall[i]) / 12);
  const maskSmooth = gaussianApprox(mask, width, height, 1);
  onProgress?.(0.8);

  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < n; i++) {
    const detailFine = gray[i] - blurSmall[i];
    const detailBroad = gray[i] - blurLarge[i];
    let delta = (detailFine * gainFine + detailBroad * gainBroad) * maskSmooth[i];
    // 夾住每像素增量，避免白邊光暈（halo）。
    if (delta > 48) delta = 48;
    else if (delta < -48) delta = -48;
    const o = i * 4;
    out[o] = data[o] + delta;
    out[o + 1] = data[o + 1] + delta;
    out[o + 2] = data[o + 2] + delta;
    out[o + 3] = data[o + 3];
  }
  onProgress?.(0.95);

  const after = measureSharpness(out, width, height);
  const change = detectChange(data, out);
  const improvementRatio =
    before.laplacianVariance <= 0 ? (after.laplacianVariance > 0 ? Infinity : 1) : after.laplacianVariance / before.laplacianVariance;
  onProgress?.(1);
  return {
    width,
    height,
    data: out,
    sharpnessBefore: before,
    sharpnessAfter: after,
    improvementRatio,
    meanAbsDiff: change.meanAbsDiff,
    changedPixelRatio: change.changedPixelRatio,
    changed: change.changed,
    blurry,
    strength,
  };
}

/**
 * 升頻後的誠實守門：把輸出縮回原尺寸，與原圖比較銳利度與像素差。
 * 只有「輸入本來就模糊、有內容可修、卻幾乎沒改善」時才回傳 improved=false；
 * 清晰圖（升頻本來就只是放大）與純色圖（無邊可修）不擋。
 * 呼叫端在 improved=false 時必須丟錯（ToolWorkspace 會把任務標為失敗、
 * 不扣點），絕對不能回傳一張看起來一樣的圖說「完成」。
 */
export function assessDeblurOutcome(
  sharpnessBefore: SharpnessStats,
  sharpnessAfterDownscaled: SharpnessStats,
  meanAbsDiffDownscaled: number,
): { improved: boolean; reason: string } {
  const blurry = sharpnessBefore.laplacianVariance < BLURRY_LAP_VAR_THRESHOLD;
  if (!blurry) return { improved: true, reason: "輸入本來就清晰，升頻只是放大，不需去模糊改善" };
  if (sharpnessBefore.edgeEnergy < EDGE_ENERGY_FLOOR) {
    return { improved: true, reason: "圖片幾乎沒有邊緣內容（例如純色圖），無可修復的細節" };
  }
  const ratio =
    sharpnessBefore.laplacianVariance <= 0
      ? sharpnessAfterDownscaled.laplacianVariance > 0
        ? Infinity
        : 1
      : sharpnessAfterDownscaled.laplacianVariance / sharpnessBefore.laplacianVariance;
  if (ratio >= MIN_VISIBLE_IMPROVEMENT_RATIO || meanAbsDiffDownscaled >= MIN_VISIBLE_MEAN_ABS_DIFF) {
    return { improved: true, reason: `銳利度提升 ${ratio.toFixed(2)}x，平均像素差異 ${meanAbsDiffDownscaled.toFixed(2)}` };
  }
  return {
    improved: false,
    reason: `處理後與原圖幾乎沒有差異（銳利度僅 ${ratio.toFixed(2)}x，平均像素差異 ${meanAbsDiffDownscaled.toFixed(2)}）`,
  };
}

/** 顯示給使用者的 no-op 錯誤訊息（誠實說明、未扣點、給出路徑）。 */
export const NO_VISIBLE_CHANGE_MESSAGE =
  "處理後與原圖幾乎沒有差異：這張圖片過於模糊，插值放大無法還原原圖沒有的細節，本次未扣點。建議使用較清晰的原圖，或登入後改用 AI 模式重繪細節。";
