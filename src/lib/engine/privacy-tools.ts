// 隱私工具批次 7（2026-12-15）瀏覽器端引擎：
// 人臉偵測（AI 模型由 CDN 延遲載入、只在這個工具頁載入，照片本身
// 不上傳）、馬賽克/模糊渲染、感知雜湊、EXIF 讀取與去除＋驗證、ZIP 打包。
// 載入方式與 FFmpeg.wasm／Whisper 相同：runtime CDN 動態 import，
// 兩個 CDN 依序嘗試。公開文案不提模型與供應商名稱。
import JSZip from "jszip";
import exifr from "exifr";
import {
  planDetectionTiles,
  nmsBoxes,
  expandBox,
  mosaicPixels,
  blurPixels,
  mosaicBlockSize,
  blurRadius,
  dHashFromGray,
  summarizeExif,
  isExifClean,
  containsMetadataMarker,
  type FaceBox,
  type FaceCoverMode,
  type ExifSummary,
} from "@/lib/privacy-tools";
import type { OutFile } from "./image";

// ---------- 人臉偵測（CDN 延遲載入） ----------

const VISION_BASES = [
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14",
  "https://unpkg.com/@mediapipe/tasks-vision@0.10.14",
];
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

type FaceDetectorLike = {
  detect: (input: HTMLCanvasElement) => {
    detections: {
      categories: { score: number }[];
      boundingBox: { originX: number; originY: number; width: number; height: number };
    }[];
  };
  close?: () => void;
};

let detectorPromise: Promise<FaceDetectorLike> | null = null;

async function loadFaceDetector(): Promise<FaceDetectorLike> {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      let lastError: unknown = null;
      for (const base of VISION_BASES) {
        try {
          const mod = await (new Function("u", "return import(u)") as (u: string) => Promise<any>)(
            `${base}/vision_bundle.mjs`,
          );
          const vision = await mod.FilesetResolver.forVisionTasks(`${base}/wasm`);
          const detector = await mod.FaceDetector.createFromOptions(vision, {
            baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "CPU" },
            runningMode: "IMAGE",
            minDetectionConfidence: 0.5,
          });
          return detector as FaceDetectorLike;
        } catch (e) {
          lastError = e;
        }
      }
      detectorPromise = null;
      throw lastError instanceof Error
        ? new Error("AI 人臉偵測載入失敗，請檢查網路後再試一次（沒有扣點）")
        : new Error("AI 人臉偵測載入失敗，請檢查網路後再試一次（沒有扣點）");
    })();
  }
  return detectorPromise;
}

/**
 * 在瀏覽器內偵測人臉：整圖一遍＋重疊切塊放大各一遍，NMS 去重，
 * 框往外擴 12% 多遮一點。照片不會離開瀏覽器。
 */
export async function detectFaces(
  img: HTMLImageElement,
  onProgress?: (pct: number, msg: string) => void,
): Promise<FaceBox[]> {
  onProgress?.(5, "載入 AI 人臉偵測…");
  const detector = await loadFaceDetector();
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const tiles = planDetectionTiles(W, H);
  const raw: { x: number; y: number; w: number; h: number; score: number }[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const canvas = document.createElement("canvas");
    // 每塊縮放至寬 1024 偵測：小塊等於放大，小臉才看得見
    canvas.width = 1024;
    canvas.height = Math.max(1, Math.round((1024 * t.th) / t.tw));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援 Canvas，無法偵測");
    ctx.drawImage(img, t.tx, t.ty, t.tw, t.th, 0, 0, canvas.width, canvas.height);
    let result;
    try {
      result = detector.detect(canvas);
    } catch {
      throw new Error("AI 人臉偵測執行失敗（此瀏覽器可能不支援所需的圖形功能），沒有扣點");
    }
    const scale = t.tw / canvas.width;
    for (const d of result.detections) {
      const b = d.boundingBox;
      raw.push({
        x: t.tx + b.originX * scale,
        y: t.ty + b.originY * scale,
        w: b.width * scale,
        h: b.height * scale,
        score: d.categories?.[0]?.score ?? 0,
      });
    }
    onProgress?.(5 + Math.round(((i + 1) / tiles.length) * 90), `AI 偵測人臉中…（${i + 1}/${tiles.length}）`);
    // 讓 UI 有機會更新進度
    await new Promise((r) => setTimeout(r, 0));
  }
  const kept = nmsBoxes(raw, 0.4);
  return kept.map((b, i) => {
    const expanded = expandBox(b, 0.12, W, H);
    return {
      id: `ai-${i}`,
      ...expanded,
      score: b.score,
      source: "ai" as const,
      enabled: true,
    };
  });
}

/** 把啟用的框套上馬賽克或模糊，輸出新圖（原圖像素其餘不變）。 */
export async function renderFaceCover(
  img: HTMLImageElement,
  boxes: FaceBox[],
  mode: FaceCoverMode,
  strength: number,
  format: "image/jpeg" | "image/png",
): Promise<Blob> {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("瀏覽器不支援 Canvas，無法處理");
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, W, H);
  for (const box of boxes) {
    if (!box.enabled) continue;
    if (mode === "mosaic") {
      mosaicPixels(imageData.data, W, H, box, mosaicBlockSize(box.w, box.h, strength));
    } else {
      blurPixels(imageData.data, W, H, box, blurRadius(box.w, box.h, strength));
    }
  }
  ctx.putImageData(imageData, 0, 0);
  return canvasToBlob(canvas, format, format === "image/jpeg" ? 0.92 : undefined);
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("圖片編碼失敗，請換一張較小的照片再試"))),
      mime,
      quality,
    ),
  );
}

// ---------- 相似照片：感知雜湊 ----------

export async function hashPhoto(img: HTMLImageElement): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = 9;
  canvas.height = 8;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("瀏覽器不支援 Canvas，無法比對");
  ctx.drawImage(img, 0, 0, 9, 8);
  const data = ctx.getImageData(0, 0, 9, 8).data;
  const gray = new Float64Array(72);
  for (let i = 0; i < 72; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  return dHashFromGray(gray);
}

// ---------- 照片去 EXIF ----------

/** 與 img-info 相同的解析選項（另關閉 PNG IHDR 結構欄位，那不是中繼資料），讀出摘要。 */
export async function readExifSummary(file: File): Promise<ExifSummary> {
  let parsed: Record<string, unknown> = {};
  try {
    parsed =
      (await exifr.parse(file, { tiff: true, exif: true, gps: true, icc: false, jfif: false, ihdr: false })) ??
      {};
  } catch {
    parsed = {};
  }
  return summarizeExif(parsed);
}

export interface StrippedPhoto {
  out: OutFile;
  /** 輸出重新解析後的中繼資料欄位數（應為 0） */
  remainingFields: number;
  verifiedClean: boolean;
}

/**
 * 去除全部中繼資料：把照片畫到 Canvas 再重新編碼（EXIF/GPS/XMP
 * 都不會被帶過去），然後重新解析輸出驗證零中繼資料；
 * 驗證不過就丟錯、不提供下載（呼叫端因此不會扣點）。
 * 方向會依拍攝方向轉正，避免去除後照片躺倒。
 */
export async function stripExif(
  file: File,
  format: "image/png" | "image/jpeg",
  quality: number,
): Promise<StrippedPhoto> {
  const img = await loadOrientedImage(file);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("瀏覽器不支援 Canvas，無法處理");
  if (format === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0);
  const blob = await canvasToBlob(canvas, format, format === "image/jpeg" ? quality : undefined);

  // 驗證：重新解析輸出＋位元組層標記掃描，雙重確認
  let reparsed: Record<string, unknown> = {};
  try {
    reparsed =
      (await exifr.parse(blob, { tiff: true, exif: true, gps: true, icc: false, jfif: false, ihdr: false })) ??
      {};
  } catch {
    reparsed = {};
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const verifiedClean = isExifClean(reparsed) && !containsMetadataMarker(bytes);
  if (!verifiedClean) {
    throw new Error(`「${file.name}」去除後驗證仍有中繼資料，已取消輸出、沒有扣點`);
  }
  const ext = format === "image/png" ? "png" : "jpg";
  const base = file.name.replace(/\.[^.]+$/, "");
  return {
    out: { name: `${base}_clean.${ext}`, blob },
    remainingFields: 0,
    verifiedClean,
  };
}

/**
 * 用 <img> 載入照片：現代瀏覽器會依 EXIF 方向轉正顯示，
 * naturalWidth/Height 與 drawImage 都是轉正後的尺寸，
 * 去除中繼資料後照片不會躺倒。
 */
async function loadOrientedImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () =>
        reject(new Error(`「${file.name}」無法讀取，請換一張 JPG、PNG 或 WebP 照片`));
      img.src = url;
    });
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

// ---------- ZIP ----------

export async function zipOutFiles(files: { name: string; blob: Blob }[], zipName: string): Promise<OutFile> {
  const zip = new JSZip();
  const used = new Map<string, number>();
  for (const f of files) {
    let name = f.name;
    const count = used.get(name) ?? 0;
    if (count > 0) {
      const dot = name.lastIndexOf(".");
      name = dot > 0 ? `${name.slice(0, dot)}_${count + 1}${name.slice(dot)}` : `${name}_${count + 1}`;
    }
    used.set(f.name, count + 1);
    zip.file(name, f.blob);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  return { name: zipName, blob };
}
