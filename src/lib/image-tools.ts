// 圖片工具批次 1（2026-12-15）的純邏輯：擴圖幾何、證件照尺寸與排版、
// QR Wi-Fi 字串。全部不碰 DOM，可在 node 直接單元測試
// （scripts/test-image-tools-batch1.mts）。

// ---------- AI 圖片擴圖（img-outpaint） ----------

export interface OutpaintShape {
  id: string;
  label: string;
  ratioW: number;
  ratioH: number;
}

export const OUTPAINT_SHAPES: OutpaintShape[] = [
  { id: "16:9", label: "左右延伸 16:9", ratioW: 16, ratioH: 9 },
  { id: "9:16", label: "上下延伸 9:16", ratioW: 9, ratioH: 16 },
  { id: "1:1", label: "方形 1:1", ratioW: 1, ratioH: 1 },
  { id: "4:3", label: "4:3", ratioW: 4, ratioH: 3 },
  { id: "3:4", label: "3:4", ratioW: 3, ratioH: 4 },
];

export interface OutpaintGeometry {
  canvasW: number;
  canvasH: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  /** 目標比例與原圖幾乎相同時為 false（沒有真的延伸，不該收費生成） */
  extends: boolean;
  /** 原圖被縮小才放得進畫布上限時為 true（介面要誠實告知） */
  scaledDown: boolean;
}

/**
 * 擴圖畫布幾何：原圖置中、只往需要的方向加邊，畫布比例 = 目標比例。
 * 畫布長邊上限 maxLongEdge（預設 4096，避免超大照片把瀏覽器記憶體吃光）；
 * 上傳給 AI 的副本另外再縮到 1536 以內（見工作區），合成時原圖像素
 * 以 origX/origY/origW/origH 原樣貼回，中心不被 AI 改動。
 */
export function outpaintGeometry(
  imgW: number,
  imgH: number,
  shape: OutpaintShape,
  maxLongEdge = 4096,
): OutpaintGeometry {
  const target = shape.ratioW / shape.ratioH;
  const current = imgW / imgH;
  const extendsImage = Math.abs(Math.log(target / current)) > 0.02;
  let canvasW: number;
  let canvasH: number;
  if (target >= current) {
    canvasH = imgH;
    canvasW = imgH * target;
  } else {
    canvasW = imgW;
    canvasH = imgW / target;
  }
  const scale = Math.min(1, maxLongEdge / Math.max(canvasW, canvasH));
  const cw = Math.max(1, Math.round(canvasW * scale));
  const ch = Math.max(1, Math.round(canvasH * scale));
  const ow = Math.max(1, Math.round(imgW * scale));
  const oh = Math.max(1, Math.round(imgH * scale));
  return {
    canvasW: cw,
    canvasH: ch,
    origX: Math.round((cw - ow) / 2),
    origY: Math.round((ch - oh) / 2),
    origW: ow,
    origH: oh,
    extends: extendsImage,
    scaledDown: scale < 1,
  };
}

// ---------- 證件照製作（img-id-photo） ----------

export interface IdPhotoSize {
  id: string;
  label: string;
  /** 公分 */
  cmW: number;
  cmH: number;
  /** 300dpi 像素 */
  pxW: number;
  pxH: number;
}

export const ID_PHOTO_SIZES: IdPhotoSize[] = [
  { id: "1inch", label: "一吋 2.5×3.5cm", cmW: 2.5, cmH: 3.5, pxW: 295, pxH: 413 },
  { id: "2inch", label: "二吋 3.5×4.5cm", cmW: 3.5, cmH: 4.5, pxW: 413, pxH: 531 },
];

/** 4×6 吋相紙 @300dpi */
export const ID_PHOTO_SHEET = { pxW: 1800, pxH: 1200, gap: 24 };

export interface IdPhotoSheetLayout {
  cols: number;
  rows: number;
  count: number;
  positions: { x: number; y: number }[];
}

/** 4×6 排版：格子置中排列、間距 gap，全部必須落在 1800×1200 內。 */
export function idPhotoSheetLayout(size: IdPhotoSize): IdPhotoSheetLayout {
  const { pxW: sheetW, pxH: sheetH, gap } = ID_PHOTO_SHEET;
  const cols = Math.max(1, Math.floor((sheetW + gap) / (size.pxW + gap)));
  const rows = Math.max(1, Math.floor((sheetH + gap) / (size.pxH + gap)));
  const totalW = cols * size.pxW + (cols - 1) * gap;
  const totalH = rows * size.pxH + (rows - 1) * gap;
  const startX = Math.round((sheetW - totalW) / 2);
  const startY = Math.round((sheetH - totalH) / 2);
  const positions: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      positions.push({
        x: startX + c * (size.pxW + gap),
        y: startY + r * (size.pxH + gap),
      });
    }
  }
  return { cols, rows, count: cols * rows, positions };
}

/** 證件照藍底（常見證件藍） */
export const ID_PHOTO_BLUE = "#438EDB";

// ---------- QR Code（img-qr） ----------

/** Wi-Fi QR 字串的欄位跳脫：\ ; , " : 都要加反斜線（ZXing 慣例）。 */
export function escapeWifiField(value: string): string {
  return value.replace(/([\\;,":])/g, "\\$1");
}

export type WifiEncryption = "WPA" | "WEP" | "nopass";

export function buildWifiQrString(args: {
  ssid: string;
  password: string;
  encryption: WifiEncryption;
}): string {
  const ssid = escapeWifiField(args.ssid);
  if (args.encryption === "nopass") {
    return `WIFI:T:nopass;S:${ssid};;`;
  }
  const password = escapeWifiField(args.password);
  return `WIFI:T:${args.encryption};S:${ssid};P:${password};;`;
}
