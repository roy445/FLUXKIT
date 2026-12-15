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

// ================= 影片工具批次 6（2026-12-15） =================
// 綠幕去背（chromakey）、畫面穩定（deshake）、抽幀打包（select + ZIP）。
// 全部傳統演算法、瀏覽器端處理，不使用 AI。參數組裝放純函式，
// 工作區預覽、引擎與單元測試共用同一套，避免介面與實際輸出不一致。

/** 把 #RRGGBB 正規化；格式不對回傳 null（呼叫端丟白話錯誤、不扣點）。 */
export function normalizeHexColour(hex: string): string | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

export interface ChromakeyPreset {
  id: string;
  label: string;
  colour: string;
}

export const CHROMAKEY_PRESETS: ChromakeyPreset[] = [
  { id: "green", label: "綠幕", colour: "#00B140" },
  { id: "blue", label: "藍幕", colour: "#0047BB" },
];

export const CHROMAKEY_DEFAULTS = { similarity: 0.15, blend: 0.1 } as const;

export interface ChromakeyOptions {
  /** 要去掉的背景色 #RRGGBB */
  keyColour: string;
  /** 相似度 0.01–0.60：越大去掉越多接近的顏色 */
  similarity: number;
  /** 邊緣柔和 0–0.50：越大邊緣過渡越柔 */
  blend: number;
  /** 輸出寬高（偶數；引擎傳入 evenDown 後的尺寸） */
  width: number;
  height: number;
  /** 背景來源：純色（第 2 路 lavfi color）或上傳圖片（第 2 路 loop 圖片） */
  background: { type: "colour"; colour: string } | { type: "image" };
}

function clampChromakeyParams(opts: ChromakeyOptions) {
  const key = normalizeHexColour(opts.keyColour);
  if (!key) throw new Error("去背顏色格式不對，請用顏色選擇器重新選一個顏色，沒有扣點。");
  if (!(opts.width >= 16) || !(opts.height >= 16)) throw new Error("影片尺寸無效，無法去背，沒有扣點。");
  const similarity = Math.min(0.6, Math.max(0.01, opts.similarity));
  const blend = Math.min(0.5, Math.max(0, opts.blend));
  return { key, similarity, blend };
}

/**
 * 組 chromakey 的 filter_complex。輸入 0 = 影片，輸入 1 = 背景
 * （純色 lavfi 或 loop 的圖片，由引擎決定 -i 怎麼下）。
 * 前景先縮到偶數輸出尺寸再去背，背景 cover 裁滿同尺寸後 overlay；
 * shortest=1 讓輸出跟著影片長度走。音訊由引擎以 0:a? 保留。
 */
export function buildChromakeyFilter(opts: ChromakeyOptions): string {
  const { key, similarity, blend } = clampChromakeyParams(opts);
  const w = evenDown(opts.width);
  const h = evenDown(opts.height);
  const fg = `[0:v]scale=${w}:${h},chromakey=color=0x${key.slice(1)}:similarity=${similarity.toFixed(3)}:blend=${blend.toFixed(3)},format=yuva420p[fg]`;
  const bg =
    opts.background.type === "image"
      ? `[1:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1[bg]`
      : `[1:v]scale=${w}:${h},setsar=1[bg]`;
  return `${fg};${bg};[bg][fg]overlay=shortest=1,format=yuv420p[vout]`;
}

/** 純色背景的 lavfi 來源字串（引擎當第 2 路輸入）。 */
export function chromakeyColourSource(colour: string, width: number, height: number): string {
  const c = normalizeHexColour(colour);
  if (!c) throw new Error("背景顏色格式不對，請用顏色選擇器重新選一個顏色，沒有扣點。");
  return `color=c=0x${c.slice(1)}:s=${evenDown(width)}x${evenDown(height)}`;
}

/**
 * 預覽用近似去背（Canvas 逐像素）：回傳該像素保留的不透明度 0–1。
 * 與實際輸出用的 chromakey 濾鏡是不同演算法，工作區必須標示
 * 「預覽僅供參考」；距離以 RGB 歐氏距離正規化到 0–1。
 */
export function chromakeyPreviewAlpha(
  r: number, g: number, b: number,
  key: { r: number; g: number; b: number },
  similarity: number,
  blend: number,
): number {
  const dist = Math.sqrt((r - key.r) ** 2 + (g - key.g) ** 2 + (b - key.b) ** 2) / 441.67;
  const inner = similarity * 0.55;
  const outer = inner + Math.max(0.02, blend * 0.6);
  if (dist <= inner) return 0;
  if (dist >= outer) return 1;
  return (dist - inner) / (outer - inner);
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const c = normalizeHexColour(hex);
  if (!c) return null;
  return {
    r: parseInt(c.slice(1, 3), 16),
    g: parseInt(c.slice(3, 5), 16),
    b: parseInt(c.slice(5, 7), 16),
  };
}

export type StabilizeStrength = "light" | "standard" | "strong";

export interface StabilizePreset {
  id: StabilizeStrength;
  label: string;
  /** deshake 水平/垂直搜尋範圍（像素） */
  rx: number;
  ry: number;
  /** 穩定後裁掉邊緣再放大回原尺寸的比例（藏住移動露出的邊） */
  cropRatio: number;
  hint: string;
}

export const STABILIZE_PRESETS: StabilizePreset[] = [
  { id: "light", label: "輕微", rx: 8, ry: 8, cropRatio: 0.98, hint: "小幅手震，畫面幾乎不裁切" },
  { id: "standard", label: "標準", rx: 16, ry: 16, cropRatio: 0.96, hint: "一般手持晃動，裁掉約 4% 邊緣" },
  { id: "strong", label: "強力", rx: 32, ry: 32, cropRatio: 0.94, hint: "晃動較明顯，裁掉約 6% 邊緣" },
];

export function stabilizePreset(id: string): StabilizePreset {
  return STABILIZE_PRESETS.find((p) => p.id === id) ?? STABILIZE_PRESETS[1];
}

/**
 * 組 deshake 濾鏡鏈：deshake（edge=mirror 補邊）→ 裁掉一圈邊緣 →
 * 放大回原尺寸（偶數）。大幅移動 deshake 修不回來，文案要明講。
 */
export function buildDeshakeFilter(strength: string, width: number, height: number): string {
  if (!(width >= 16) || !(height >= 16)) throw new Error("影片尺寸無效，無法穩定畫面，沒有扣點。");
  const p = stabilizePreset(strength);
  const w = evenDown(width);
  const h = evenDown(height);
  // setsar=1 不可省：deshake 會改 SAR，不重置的話播放器顯示寬度會偏掉（實測 640 變 643）。
  return `deshake=rx=${p.rx}:ry=${p.ry}:edge=mirror,crop=w='trunc(iw*${p.cropRatio}/2)*2':h='trunc(ih*${p.cropRatio}/2)*2',scale=${w}:${h},setsar=1,format=yuv420p`;
}

/** 抽幀硬上限：超過直接擋下（不建立任務、不扣點），UI 要先明講。 */
export const FRAMES_MAX_COUNT = 300;

export const FRAME_INTERVALS = [0.5, 1, 2, 5] as const;

export type FrameMode = "interval" | "count";

export interface FramePlan {
  /** 預估張數（來源影格率足夠時等於實際張數） */
  count: number;
  /** select 濾鏡的間隔秒數 */
  intervalSeconds: number;
}

/**
 * 抽幀計畫：t=0 起每 interval 秒取一張、只取 t < duration 的影格，
 * 張數 = floor((duration-ε)/interval)+1，與 select 濾鏡實際行為一致
 * （已用本機 ffmpeg 驗證：3 秒片每 1 秒 = 3 張、每 0.5 秒 = 6 張）。
 * 總數模式把 duration 均分成 N 份、取每份開頭，共 N 張。
 */
export function planFrames(duration: number, mode: FrameMode, value: number): FramePlan {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("讀不到這支影片的長度，請換一支 MP4、MOV 或 WebM 影片再試，沒有扣點。");
  }
  if (mode === "count") {
    const n = Math.floor(value);
    if (!(n >= 1)) throw new Error("抽幀張數至少要 1 張，沒有扣點。");
    return { count: n, intervalSeconds: duration / n };
  }
  if (!(value > 0)) throw new Error("抽幀間隔無效，請重新選擇，沒有扣點。");
  const count = Math.floor((duration - 1e-6) / value) + 1;
  return { count, intervalSeconds: value };
}

/** 超過 300 張上限就丟白話錯誤（工作區在執行前擋下，引擎再擋一次）。 */
export function assertFramesAllowed(plan: FramePlan): void {
  if (plan.count > FRAMES_MAX_COUNT) {
    throw new Error(
      `這樣會抽出約 ${plan.count} 張，超過一次最多 ${FRAMES_MAX_COUNT} 張的上限。請把間隔拉大或張數改小再試，沒有扣點。`,
    );
  }
}

/** select 濾鏡字串：第一張 + 之後每 interval 秒一張（配 -vsync vfr）。 */
export function buildFrameSelectFilter(intervalSeconds: number): string {
  if (!(intervalSeconds > 0)) throw new Error("抽幀間隔無效，請重新選擇，沒有扣點。");
  return `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${intervalSeconds.toFixed(6)})'`;
}
