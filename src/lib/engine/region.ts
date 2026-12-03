// 區域選取（畫筆 / 框選）共用工具。
// 設計：遮罩永遠是「白底透明背景」的一張圖——畫筆塗抹與框選都寫入
// 同一張遮罩畫布；處理時先對整張圖做完整運算，再把處理結果「只在
// 遮罩範圍內」貼回原圖（compositeRegionCanvases）。這樣任何效果都
// 不會被假裝成區域運算：遮罩外一律是原圖像素。
// 本檔前半是純函式（Node 可直接測試，不依賴 DOM），後半是瀏覽器
// canvas 操作。遮罩取色慣例與修復工具一致：看紅色通道（>128 為選取）。

export interface ImageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 夾取到 0–1（非數值回 0，避免指標座標除以零寬度時擴散 NaN）。 */
export function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** 前後比對滑桿位置夾取到 0–100（非數值回中間 50）。 */
export function clampSlider(v: number): number {
  return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 50;
}

/** 把兩點拖曳整理成左上原點、寬高非負的矩形。 */
export function normalizeRect(x0: number, y0: number, x1: number, y1: number): ImageRect {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.abs(x1 - x0),
    h: Math.abs(y1 - y0),
  };
}

/** 把矩形夾取到圖片範圍內；完全在範圍外時回傳 0 寬高。 */
export function clampRect(rect: ImageRect, width: number, height: number): ImageRect {
  const x = Math.min(Math.max(rect.x, 0), width);
  const y = Math.min(Math.max(rect.y, 0), height);
  const w = Math.max(0, Math.min(rect.x + rect.w, width) - x);
  const h = Math.max(0, Math.min(rect.y + rect.h, height) - y);
  return { x, y, w, h };
}

/** 矩形轉遮罩陣列：矩形內為 1，其餘為 0。 */
export function rectToMaskArray(rect: ImageRect, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height);
  const r = clampRect(rect, width, height);
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      mask[y * width + x] = 1;
    }
  }
  return mask;
}

/** 遮罩的外接矩形；遮罩為空時回傳 null。 */
export function maskBounds(mask: Uint8Array, width: number, height: number): ImageRect | null {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** 遮罩羽化：可分離式 box blur（0–255），radius 0 時原樣回傳。 */
export function featherMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const r = Math.max(0, Math.floor(radius));
  if (r === 0) return mask.slice();
  const tmp = new Float32Array(width * height);
  const out = new Uint8Array(width * height);
  const span = 2 * r + 1;
  // 水平
  for (let y = 0; y < height; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += mask[y * width + Math.min(width - 1, Math.max(0, x))] ?? 0;
    for (let x = 0; x < width; x++) {
      tmp[y * width + x] = acc / span;
      const add = mask[y * width + Math.min(width - 1, x + r + 1)] ?? 0;
      const sub = mask[y * width + Math.max(0, x - r)] ?? 0;
      acc += add - sub;
    }
  }
  // 垂直
  for (let x = 0; x < width; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(height - 1, Math.max(0, y)) * width + x] ?? 0;
    for (let y = 0; y < height; y++) {
      out[y * width + x] = Math.round(acc / span);
      const add = tmp[Math.min(height - 1, y + r + 1) * width + x] ?? 0;
      const sub = tmp[Math.max(0, y - r) * width + x] ?? 0;
      acc += add - sub;
    }
  }
  return out;
}

/**
 * 像素級合成：遮罩內取 processed、遮罩外取 base，依遮罩值線性混合。
 * 四個通道（含透明度）都參與混合，所以去背的透明區也能正確貼回。
 */
export function compositePixels(
  base: Uint8ClampedArray,
  processed: Uint8ClampedArray,
  mask: Uint8Array,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(base.length);
  for (let p = 0; p < base.length; p += 4) {
    const a = mask[p / 4] / 255;
    for (let c = 0; c < 4; c++) {
      out[p + c] = Math.round(base[p + c] * (1 - a) + processed[p + c] * a);
    }
  }
  return out;
}

/** 顯示座標（滑鼠/觸控的 client 座標）轉圖片座標，並夾取到圖片內。 */
export function displayToImage(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  imgW: number,
  imgH: number,
): { x: number; y: number } {
  const x = ((clientX - rect.left) / rect.width) * imgW;
  const y = ((clientY - rect.top) / rect.height) * imgH;
  return {
    x: Math.min(Math.max(x, 0), imgW),
    y: Math.min(Math.max(y, 0), imgH),
  };
}

/** 點是否在多邊形內（射線法，even-odd；邊界上的點視為內）。 */
export function pointInPolygon(x: number, y: number, points: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i]!.x, yi = points[i]!.y;
    const xj = points[j]!.x, yj = points[j]!.y;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 套繩多邊形轉遮罩陣列：多邊形內為 1，其餘為 0（少於 3 點回空遮罩）。 */
export function polygonToMaskArray(points: { x: number; y: number }[], width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (points.length < 3) return mask;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (const p of points) {
    minX = Math.min(minX, Math.floor(p.x)); maxX = Math.max(maxX, Math.ceil(p.x));
    minY = Math.min(minY, Math.floor(p.y)); maxY = Math.max(maxY, Math.ceil(p.y));
  }
  minX = Math.max(0, minX); minY = Math.max(0, minY);
  maxX = Math.min(width - 1, maxX); maxY = Math.min(height - 1, maxY);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (pointInPolygon(x + 0.5, y + 0.5, points)) mask[y * width + x] = 1;
    }
  }
  return mask;
}

/** 圓圈/橢圓轉遮罩陣列：橢圓內為 1，其餘為 0。 */
export function ellipseToMaskArray(rect: ImageRect, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height);
  const r = clampRect(rect, width, height);
  if (r.w < 1 || r.h < 1) return mask;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const rx = r.w / 2, ry = r.h / 2;
  for (let y = Math.floor(r.y); y < Math.ceil(r.y + r.h); y++) {
    if (y < 0 || y >= height) continue;
    for (let x = Math.floor(r.x); x < Math.ceil(r.x + r.w); x++) {
      if (x < 0 || x >= width) continue;
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) mask[y * width + x] = 1;
    }
  }
  return mask;
}

/** 遮罩覆蓋比例（0–1）：供誠實文案判斷修復難度。 */
export function maskFraction(mask: Uint8Array): number {
  if (mask.length === 0) return 0;
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]! > 0) n++;
  return n / mask.length;
}

// ---------- 瀏覽器 canvas 操作 ----------

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  return new Promise<HTMLImageElement>((res, rej) => {
    img.onload = () => {
      URL.revokeObjectURL(url);
      res(img);
    };
    img.onerror = () => rej(new Error("圖片讀取失敗"));
    img.src = url;
  });
}

/** 把遮罩 PNG 檔載入為與原圖同尺寸的畫布（紅色通道為選取）。 */
export async function loadMaskCanvas(maskFile: File): Promise<HTMLCanvasElement> {
  const img = await loadImageFromFile(maskFile);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext("2d")!.drawImage(img, 0, 0);
  return c;
}

/** 遮罩畫布是否有任何選取像素（抽樣檢查，避免大圖全掃）。 */
export function maskCanvasHasContent(maskCanvas: HTMLCanvasElement): boolean {
  const ctx = maskCanvas.getContext("2d")!;
  const data = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
  const stride = Math.max(1, Math.floor(Math.sqrt((maskCanvas.width * maskCanvas.height) / 20000))) * 4;
  for (let i = 0; i < data.length; i += stride) {
    if (data[i] > 128) return true;
  }
  return false;
}

function maskCanvasToArray(maskCanvas: HTMLCanvasElement, width: number, height: number): Uint8Array {
  const tmp = document.createElement("canvas");
  tmp.width = width;
  tmp.height = height;
  const tctx = tmp.getContext("2d")!;
  tctx.drawImage(maskCanvas, 0, 0, width, height);
  const data = tctx.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) mask[i] = data[i * 4];
  return mask;
}

/**
 * 區域合成：以原圖為底，只在遮罩範圍內貼上處理結果。
 * base 與 processed 會被縮放到 processed 的尺寸；遮罩亦同。
 * featherPx 為遮罩邊緣羽化（預設 2px，避免生硬邊界）。
 */
export function compositeRegionCanvases(
  base: HTMLCanvasElement,
  processed: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  featherPx = 2,
): HTMLCanvasElement {
  const w = processed.width;
  const h = processed.height;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const octx = out.getContext("2d")!;
  octx.drawImage(base, 0, 0, w, h);
  const baseData = octx.getImageData(0, 0, w, h).data;
  const pctx = document.createElement("canvas");
  pctx.width = w;
  pctx.height = h;
  pctx.getContext("2d")!.drawImage(processed, 0, 0, w, h);
  const procData = pctx.getContext("2d")!.getImageData(0, 0, w, h).data;
  const mask = featherMask(maskCanvasToArray(maskCanvas, w, h), w, h, featherPx);
  const merged = compositePixels(baseData, procData, mask);
  octx.putImageData(new ImageData(merged as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return out;
}

/** 遮罩畫布轉 PNG File（傳給引擎的格式，與修復工具一致）。 */
export async function maskCanvasToFile(
  maskCanvas: HTMLCanvasElement,
  name = "mask.png",
): Promise<File> {
  const blob = await new Promise<Blob>((res, rej) =>
    maskCanvas.toBlob((b) => (b ? res(b) : rej(new Error("遮罩編碼失敗"))), "image/png"),
  );
  return new File([blob], name, { type: "image/png" });
}

/** 依遮罩外接矩形裁出圖片（OCR「只辨識選取區域」用）。遮罩為空時拋錯。 */
export async function cropFileToMask(file: File, maskFile: File): Promise<File> {
  const img = await loadImageFromFile(file);
  const maskCanvas = await loadMaskCanvas(maskFile);
  const mask = maskCanvasToArray(maskCanvas, maskCanvas.width, maskCanvas.height);
  const box = maskBounds(mask, maskCanvas.width, maskCanvas.height);
  if (!box) throw new Error("遮罩為空，請先塗抹或框選要辨識的區域");
  // 遮罩座標以原圖尺寸為準；若遮罩與圖片尺寸不同，等比換算。
  const sx = Math.round((box.x / maskCanvas.width) * img.naturalWidth);
  const sy = Math.round((box.y / maskCanvas.height) * img.naturalHeight);
  const sw = Math.max(1, Math.round((box.w / maskCanvas.width) * img.naturalWidth));
  const sh = Math.max(1, Math.round((box.h / maskCanvas.height) * img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = sw;
  c.height = sh;
  c.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  const blob = await new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error("裁切編碼失敗"))), "image/png"),
  );
  return new File([blob], file.name, { type: "image/png" });
}
