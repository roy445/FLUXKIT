// 隱私工具批次 7（2026-12-15）三個工具的純邏輯：
// 人臉自動馬賽克（偵測框幾何、NMS、切塊規劃、馬賽克/模糊像素運算）、
// 相似照片查找（感知雜湊 dHash、漢明距離、相似分群）、
// 照片去 EXIF（中繼資料摘要與「已清乾淨」驗證判斷）。
// 全部瀏覽器端執行，照片不上傳；本檔案不碰 DOM，方便單元測試。

// ================= 人臉框 =================

export interface FaceBox {
  id: string;
  /** 原圖像素座標 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** AI 偵測信心 0–1；手動框為 undefined */
  score?: number;
  source: "ai" | "manual";
  /** 是否套用馬賽克/模糊（點框可開關） */
  enabled: boolean;
}

export function boxIou(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): number {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 <= x || y2 <= y) return 0;
  const inter = (x2 - x) * (y2 - y);
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/**
 * 非極大值抑制：整圖＋切塊偵測會對同一張臉回傳多個重疊框，
 * 依信心由高到低保留、與已保留框 IoU ≥ 門檻的丟棄。
 */
export function nmsBoxes<T extends { x: number; y: number; w: number; h: number; score?: number }>(
  boxes: T[],
  iouThreshold = 0.4,
): T[] {
  const sorted = [...boxes].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const keep: T[] = [];
  for (const b of sorted) {
    if (keep.every((k) => boxIou(k, b) < iouThreshold)) keep.push(b);
  }
  return keep;
}

export interface DetectionTile {
  tx: number;
  ty: number;
  tw: number;
  th: number;
}

/**
 * 偵測切塊規劃：先整圖一遍（大臉），再切成重疊小塊放大偵測（小臉）。
 * 偵測模型輸入解析度有限，整圖縮小後小臉會消失；切塊讓每塊的臉
 * 相對變大。zoom 依長邊決定（目標每塊約 800px 原圖），上限 4 倍；
 * 塊與塊重疊一半，避免臉剛好被切在邊界上漏掉。
 */
export function planDetectionTiles(width: number, height: number): DetectionTile[] {
  const tiles: DetectionTile[] = [{ tx: 0, ty: 0, tw: width, th: height }];
  const zoom = Math.min(4, Math.max(1, Math.round(Math.max(width, height) / 800)));
  if (zoom <= 1) return tiles;
  const tw = width / zoom;
  const th = height / zoom;
  const xs = tileStarts(width, tw);
  const ys = tileStarts(height, th);
  for (const ty of ys) {
    for (const tx of xs) {
      tiles.push({ tx, ty, tw, th });
    }
  }
  return tiles;
}

function tileStarts(total: number, tile: number): number[] {
  const starts: number[] = [];
  const step = tile / 2;
  for (let s = 0; s + tile <= total + 0.5; s += step) starts.push(Math.min(s, total - tile));
  if (starts.length === 0 || starts[starts.length - 1] < total - tile - 0.5) {
    starts.push(total - tile);
  }
  return [...new Set(starts.map((s) => Math.round(s)))];
}

/** 把框往外擴 padRatio（隱私用途：寧可多遮一點），並夾在圖內。 */
export function expandBox<T extends { x: number; y: number; w: number; h: number }>(
  box: T,
  padRatio: number,
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } {
  const padX = box.w * padRatio;
  const padY = box.h * padRatio;
  const x = Math.max(0, Math.floor(box.x - padX));
  const y = Math.max(0, Math.floor(box.y - padY));
  const x2 = Math.min(width, Math.ceil(box.x + box.w + padX));
  const y2 = Math.min(height, Math.ceil(box.y + box.h + padY));
  return { x, y, w: Math.max(1, x2 - x), h: Math.max(1, y2 - y) };
}

export function toggleFaceBox(boxes: FaceBox[], id: string): FaceBox[] {
  return boxes.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b));
}

export function removeFaceBox(boxes: FaceBox[], id: string): FaceBox[] {
  return boxes.filter((b) => b.id !== id);
}

let manualSeq = 0;
export function makeManualBox(
  x: number,
  y: number,
  w: number,
  h: number,
  width: number,
  height: number,
): FaceBox {
  const cx = Math.max(0, Math.min(x, width - 1));
  const cy = Math.max(0, Math.min(y, height - 1));
  return {
    id: `manual-${++manualSeq}`,
    x: Math.round(cx),
    y: Math.round(cy),
    w: Math.max(8, Math.round(Math.min(w, width - cx))),
    h: Math.max(8, Math.round(Math.min(h, height - cy))),
    source: "manual",
    enabled: true,
  };
}

// ================= 馬賽克 / 模糊像素運算 =================

export type FaceCoverMode = "mosaic" | "blur";

/** 強度 1–10 → 馬賽克格子邊長（px，相對於臉框大小）。 */
export function mosaicBlockSize(boxW: number, boxH: number, strength: number): number {
  const s = Math.min(10, Math.max(1, strength));
  return Math.min(64, Math.max(4, Math.round(Math.min(boxW, boxH) * (0.05 + s * 0.022))));
}

/** 強度 1–10 → 模糊半徑（px，相對於臉框大小）。 */
export function blurRadius(boxW: number, boxH: number, strength: number): number {
  const s = Math.min(10, Math.max(1, strength));
  return Math.min(48, Math.max(2, Math.round(Math.min(boxW, boxH) * (0.04 + s * 0.018))));
}

function clampBox(
  box: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
) {
  const x = Math.max(0, Math.floor(box.x));
  const y = Math.max(0, Math.floor(box.y));
  const x2 = Math.min(width, Math.ceil(box.x + box.w));
  const y2 = Math.min(height, Math.ceil(box.y + box.h));
  return { x, y, w: Math.max(0, x2 - x), h: Math.max(0, y2 - y) };
}

/**
 * 就地把 data（RGBA，寬 width 高 height）的 box 區域馬賽克化：
 * 每個 block×block 格子填入該格平均色。只改框內像素。
 */
export function mosaicPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  box: { x: number; y: number; w: number; h: number },
  block: number,
): void {
  const b = clampBox(box, width, height);
  const size = Math.max(2, Math.floor(block));
  for (let by = b.y; by < b.y + b.h; by += size) {
    for (let bx = b.x; bx < b.x + b.w; bx += size) {
      const x2 = Math.min(bx + size, b.x + b.w);
      const y2 = Math.min(by + size, b.y + b.h);
      let r = 0, g = 0, bl = 0, n = 0;
      for (let y = by; y < y2; y++) {
        for (let x = bx; x < x2; x++) {
          const i = (y * width + x) * 4;
          r += data[i]; g += data[i + 1]; bl += data[i + 2]; n++;
        }
      }
      if (n === 0) continue;
      r = Math.round(r / n); g = Math.round(g / n); bl = Math.round(bl / n);
      for (let y = by; y < y2; y++) {
        for (let x = bx; x < x2; x++) {
          const i = (y * width + x) * 4;
          data[i] = r; data[i + 1] = g; data[i + 2] = bl;
        }
      }
    }
  }
}

/**
 * 就地把 box 區域做兩趟 box blur（水平＋垂直），只改框內像素；
 * 邊界取樣夾在框內，避免把框外清晰像素混進來洩漏輪廓。
 */
export function blurPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  box: { x: number; y: number; w: number; h: number },
  radius: number,
): void {
  const b = clampBox(box, width, height);
  if (b.w === 0 || b.h === 0) return;
  const r = Math.max(1, Math.floor(radius));
  const src = new Uint8ClampedArray(data);
  const tmp = new Uint8ClampedArray(data);
  // 水平
  for (let y = b.y; y < b.y + b.h; y++) {
    for (let x = b.x; x < b.x + b.w; x++) {
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let dx = -r; dx <= r; dx++) {
        const sx = Math.min(b.x + b.w - 1, Math.max(b.x, x + dx));
        const i = (y * width + sx) * 4;
        sr += src[i]; sg += src[i + 1]; sb += src[i + 2]; n++;
      }
      const o = (y * width + x) * 4;
      tmp[o] = sr / n; tmp[o + 1] = sg / n; tmp[o + 2] = sb / n;
    }
  }
  // 垂直（第二趟，模糊更均勻）
  for (let pass = 0; pass < 2; pass++) {
    const from = pass === 0 ? tmp : new Uint8ClampedArray(data);
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (let dy = -r; dy <= r; dy++) {
          const sy = Math.min(b.y + b.h - 1, Math.max(b.y, y + dy));
          const i = (sy * width + x) * 4;
          sr += from[i]; sg += from[i + 1]; sb += from[i + 2]; n++;
        }
        const o = (y * width + x) * 4;
        data[o] = sr / n; data[o + 1] = sg / n; data[o + 2] = sb / n;
      }
    }
  }
}

// ================= 相似照片：感知雜湊 =================

export const SIMILAR_MAX_PHOTOS = 100;
/** dHash 漢明距離 ≤ 此值視為相似（64 位元中不同 ≤10 位） */
export const SIMILAR_DISTANCE_THRESHOLD = 10;

/**
 * dHash：輸入 9×8 灰階值（72 個，row-major），
 * 每列比較相鄰像素亮暗得到 8 位元，共 64 位元。
 * 回傳 16 字元 hex 字串，方便存取與比對。
 */
export function dHashFromGray(gray: ArrayLike<number>): string {
  if (gray.length < 72) throw new Error("dHash 需要 9×8 灰階資料");
  let hi = 0;
  let lo = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const bit = gray[y * 9 + x] > gray[y * 9 + x + 1] ? 1 : 0;
      const idx = y * 8 + x;
      if (idx < 32) hi = (hi << 1) | bit;
      else lo = (lo << 1) | bit;
    }
  }
  return (hi >>> 0).toString(16).padStart(8, "0") + (lo >>> 0).toString(16).padStart(8, "0");
}

export function hammingDistance(a: string, b: string): number {
  let dist = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/** 相似度百分比（64 位元全同 = 100%）。 */
export function similarityPercent(distance: number): number {
  return Math.round((1 - distance / 64) * 100);
}

export interface SimilarItem {
  id: string;
  hash: string;
}

export interface SimilarGroup<T extends SimilarItem> {
  items: T[];
  /** 組內與第一張的最大距離（最不相似的一對以第一張為基準） */
  maxDistanceFromFirst: number;
  /** 全部與第一張完全相同（距離 0） */
  exactDuplicates: boolean;
}

/**
 * 相似分群：union-find，距離 ≤ 門檻的兩張併入同組（傳遞性併組）。
 * 回傳 ≥2 張的組（依組大小降冪）與未分組的單張。
 */
export function clusterSimilar<T extends SimilarItem>(
  items: T[],
  threshold = SIMILAR_DISTANCE_THRESHOLD,
): { groups: SimilarGroup<T>[]; singles: T[] } {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (hammingDistance(items[i].hash, items[j].hash) <= threshold) {
        parent[find(i)] = find(j);
      }
    }
  }
  const byRoot = new Map<number, T[]>();
  items.forEach((item, i) => {
    const root = find(i);
    const arr = byRoot.get(root) ?? [];
    arr.push(item);
    byRoot.set(root, arr);
  });
  const groups: SimilarGroup<T>[] = [];
  const singles: T[] = [];
  for (const arr of byRoot.values()) {
    if (arr.length === 1) {
      singles.push(arr[0]);
    } else {
      const maxDistanceFromFirst = Math.max(
        ...arr.slice(1).map((it) => hammingDistance(arr[0].hash, it.hash)),
      );
      groups.push({ items: arr, maxDistanceFromFirst, exactDuplicates: maxDistanceFromFirst === 0 });
    }
  }
  groups.sort((a, b) => b.items.length - a.items.length);
  return { groups, singles };
}

// ================= 照片去 EXIF =================

export const EXIF_STRIP_MAX_PHOTOS = 50;

export interface ExifSummaryField {
  label: string;
  value: string;
}

export interface ExifSummary {
  /** 解析到的中繼資料欄位總數（0 = 沒有可辨識的中繼資料） */
  totalFields: number;
  hasGps: boolean;
  gpsText: string | null;
  camera: string | null;
  takenAt: string | null;
  /** 重要欄位的人話摘要（GPS／相機／時間／軟體等） */
  highlights: ExifSummaryField[];
}

const HIGHLIGHT_LABELS: Record<string, string> = {
  Make: "相機品牌",
  Model: "相機型號",
  LensModel: "鏡頭",
  DateTimeOriginal: "拍攝時間",
  CreateDate: "建立時間",
  ModifyDate: "修改時間",
  Software: "處理軟體",
  Artist: "作者",
  Copyright: "版權",
  ImageDescription: "圖片說明",
  XPComment: "備註",
  FNumber: "光圈",
  ExposureTime: "快門",
  ISO: "ISO",
  FocalLength: "焦距",
  Flash: "閃光燈",
  Orientation: "方向",
};

function formatExifValue(v: unknown): string {
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  }
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  return String(v);
}

/** 把 exifr 解析結果整理成人話摘要（與 img-info 同一套解析選項）。 */
export function summarizeExif(parsed: Record<string, unknown> | null | undefined): ExifSummary {
  const obj = parsed ?? {};
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined && obj[k] !== null);
  const lat = typeof obj.latitude === "number" ? obj.latitude : null;
  const lng = typeof obj.longitude === "number" ? obj.longitude : null;
  const hasGps = lat !== null && lng !== null;
  const gpsText = hasGps ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : null;
  const camera =
    [obj.Make, obj.Model].filter((v) => typeof v === "string" && v.trim()).join(" ") || null;
  const takenRaw = obj.DateTimeOriginal ?? obj.CreateDate ?? null;
  const takenAt = takenRaw ? formatExifValue(takenRaw) : null;

  const highlights: ExifSummaryField[] = [];
  if (gpsText) highlights.push({ label: "GPS 拍攝位置", value: gpsText });
  for (const [key, label] of Object.entries(HIGHLIGHT_LABELS)) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== "") {
      highlights.push({ label, value: formatExifValue(obj[key]) });
    }
  }
  return { totalFields: keys.length, hasGps, gpsText, camera, takenAt, highlights };
}

/**
 * 驗證輸出是否已清乾淨：解析結果沒有任何欄位（或解析不到東西）。
 * 呼叫端還會再掃位元組層的 EXIF 標記，雙重確認才提供下載。
 */
export function isExifClean(parsed: Record<string, unknown> | null | undefined): boolean {
  if (!parsed) return true;
  return Object.keys(parsed).every((k) => parsed[k] === undefined || parsed[k] === null);
}

/**
 * 位元組層掃描：JPEG 的 APP1 "Exif\0\0" 標頭、PNG 的 eXIf chunk、
 * XMP 標記。重新編碼的輸出不應含有任何一個。
 */
export function containsMetadataMarker(bytes: Uint8Array): boolean {
  const markers = ["Exif\0\0", "eXIf", "http://ns.adobe.com/xap/1.0/"];
  const head = bytes.subarray(0, Math.min(bytes.length, 256 * 1024));
  let text = "";
  for (let i = 0; i < head.length; i++) text += String.fromCharCode(head[i]);
  return markers.some((m) => text.includes(m));
}
