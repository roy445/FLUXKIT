// 影片工具批次 2（2026-12-15）共用純函式：畫面裁切幾何、倒放分段計畫、
// 封面 cover 裁切。DOM-free，可在 Node 下單元測試；工作區與引擎共用同一套
// 計算，避免介面預覽與實際輸出不一致。

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AspectPreset {
  id: string;
  label: string;
  /** 寬 / 高；null = 自由裁切（不鎖比例） */
  ratio: number | null;
}

export const CROP_ASPECT_PRESETS: AspectPreset[] = [
  { id: "9:16", label: "9:16 直式", ratio: 9 / 16 },
  { id: "1:1", label: "1:1 方形", ratio: 1 },
  { id: "4:5", label: "4:5 直式貼文", ratio: 4 / 5 },
  { id: "16:9", label: "16:9 橫式", ratio: 16 / 9 },
  { id: "free", label: "自由裁切", ratio: null },
];

/** H.264 要求寬高為偶數；往下取偶數（不放大超出原圖）。 */
export function evenDown(n: number): number {
  const v = Math.floor(n);
  return v % 2 === 0 ? v : v - 1;
}

/**
 * 在來源畫面內放一個符合目標比例的最大裁切框（置中）。
 * 回傳的寬高已取偶數、位置已夾在畫面內。
 */
export function rectForAspect(srcW: number, srcH: number, ratio: number): CropRect {
  if (!(srcW > 0) || !(srcH > 0) || !(ratio > 0)) throw new Error("畫面尺寸無效");
  let w = srcW;
  let h = Math.round(srcW / ratio);
  if (h > srcH) {
    h = srcH;
    w = Math.round(srcH * ratio);
  }
  w = Math.max(2, evenDown(w));
  h = Math.max(2, evenDown(h));
  const x = Math.max(0, Math.min(srcW - w, Math.round((srcW - w) / 2)));
  const y = Math.max(0, Math.min(srcH - h, Math.round((srcH - h) / 2)));
  return { x, y, w, h };
}

/**
 * 把任意裁切框夾回來源畫面內並取偶數寬高（引擎輸出前的最後防線：
 * 工作區傳來的座標可能因預覽縮放有 1px 誤差，不能讓 FFmpeg 直接報錯）。
 * 框太小（< 16px）視為無效，丟白話錯誤、不扣點。
 */
export function clampCropRect(rect: CropRect, srcW: number, srcH: number): CropRect {
  if (!(srcW > 0) || !(srcH > 0)) throw new Error("影片尺寸無效，無法裁切");
  const w = evenDown(Math.min(rect.w, srcW));
  const h = evenDown(Math.min(rect.h, srcH));
  if (w < 16 || h < 16) throw new Error("裁切範圍太小，請把裁切框拉大一點再試");
  const x = Math.max(0, Math.min(srcW - w, Math.round(rect.x)));
  const y = Math.max(0, Math.min(srcH - h, Math.round(rect.y)));
  return { x, y, w, h };
}

/**
 * 影片倒放的誠實上限（秒）。倒放採分段倒放再接回（見 engine/video-tools），
 * 記憶體只跟單段長度有關；上限主要是瀏覽器處理時間——超過就先擋下、
 * 明講上限、不扣點，而不是跑到一半當掉。
 */
export const REVERSE_MAX_SECONDS = 180;

/** 單段秒數：畫面越大段越短，把每段要緩衝的影格量壓在安全範圍。 */
export function reverseChunkSeconds(width: number, height: number): number {
  const px = width * height;
  if (px > 1920 * 1080) return 2;
  if (px > 1280 * 720) return 3;
  return 4;
}

export interface ReverseChunk {
  start: number;
  end: number;
}

/**
 * 分段計畫：把 [0, duration) 切成連續不重疊的段（最後一段可能較短）。
 * 引擎逐段倒放後依「段序反轉」接回，整體等於全片倒放。
 */
export function planReverseChunks(duration: number, chunkSeconds: number): ReverseChunk[] {
  if (!(duration > 0) || !(chunkSeconds > 0)) throw new Error("影片長度無效");
  const chunks: ReverseChunk[] = [];
  for (let start = 0; start < duration; start += chunkSeconds) {
    chunks.push({ start, end: Math.min(duration, start + chunkSeconds) });
  }
  return chunks;
}

/** 倒放前的檢查：長度讀不到或超過上限就丟白話錯誤（不扣點）。 */
export function assertReverseAllowed(duration: number): void {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("讀不到這支影片的長度，請換一支 MP4、MOV 或 WebM 影片再試");
  }
  if (duration > REVERSE_MAX_SECONDS) {
    throw new Error(
      `影片太長了：倒放目前支援 ${REVERSE_MAX_SECONDS} 秒（3 分鐘）以內的影片，這支約 ${Math.round(duration)} 秒。請先用「影片剪輯 / 分割」剪短再倒放，沒有扣點。`,
    );
  }
}

/**
 * 封面圖 cover 裁切：把來源影格填滿目標畫布（1280×720）所需的
 * 來源取樣矩形（置中裁掉多出來的邊，不拉伸變形）。
 */
export function coverSourceRect(srcW: number, srcH: number, dstW: number, dstH: number): CropRect {
  if (!(srcW > 0) || !(srcH > 0) || !(dstW > 0) || !(dstH > 0)) throw new Error("畫面尺寸無效");
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;
  if (srcRatio > dstRatio) {
    const w = Math.round(srcH * dstRatio);
    return { x: Math.round((srcW - w) / 2), y: 0, w, h: srcH };
  }
  const h = Math.round(srcW / dstRatio);
  return { x: 0, y: Math.round((srcH - h) / 2), w: srcW, h };
}

export const THUMBNAIL_WIDTH = 1280;
export const THUMBNAIL_HEIGHT = 720;
