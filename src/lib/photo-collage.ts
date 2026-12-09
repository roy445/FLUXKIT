// 照片拼貼 — 模板即資料 + 共用 Canvas 2D 渲染器。
// 與照片套版（src/lib/photo-templates.ts）同一套做法：模板是 JSON 層清單
// （相對 0–1 座標），同一份定義在 1080×1920（9:16 限時動態）與
// 1080×1080（1:1 貼文）都能渲染；預覽與匯出共用同一支 drawPhotoCollage，
// 所見即所得。全部瀏覽器端執行，不上傳照片；不使用任何 AI。
// 計價：基礎價 + 每多一張照片加價（見 collagePrice），由另一位工作者
// 在登錄／伺服器端接線；這裡只提供純函式。

import {
  TEMPLATE_SIZES,
  coverPhotoRect,
  wrapTextLines,
  getPhotoFilterCss,
  getGrainTile,
  type PhotoFilter,
  type TemplateSize,
} from "./photo-templates";
import { taipeiParts } from "./taipei";

export type { TemplateSize };

/** 匯出畫質：標準 1080（預設，手機也穩）或高畫質 2K（邊長兩倍）。畫質不加價。 */
export type CollageExportQuality = "standard" | "high";

export const COLLAGE_EXPORT_QUALITY: Record<CollageExportQuality, { label: string; scale: number }> = {
  standard: { label: "標準 1080", scale: 1 },
  high: { label: "高畫質 2K", scale: 2 },
};

/**
 * 匯出尺寸（尺寸 × 畫質）：標準 story 1080×1920、post 1080×1080；
 * 高畫質 2K story 2160×3840、post 2160×2160。渲染器座標皆為相對值，
 * 同一份模板定義在兩種畫質下畫出的版式一致。
 */
export function getCollageExportDims(size: TemplateSize, quality: CollageExportQuality): { width: number; height: number } {
  const base = TEMPLATE_SIZES[size];
  const scale = COLLAGE_EXPORT_QUALITY[quality].scale;
  return { width: base.width * scale, height: base.height * scale };
}

const SANS = `"Helvetica Neue", Arial, "PingFang TC", "Microsoft JhengHei", sans-serif`;
const SERIF = `Georgia, "Times New Roman", "Songti TC", "PMingLiU", serif`;

function fontFamily(font: "sans" | "serif"): string {
  return font === "serif" ? SERIF : SANS;
}

/** 拼貼文字槽：月份／年份／註解（月份如 "11月"，年份如 "2026"）。 */
export type CollageTextSlot = "month" | "year" | "caption";

export interface CollageTexts {
  month: string;
  year: string;
  caption: string;
}

export type CollageLayer =
  | { type: "bg"; color: string }
  | {
      type: "cell";
      index: number;
      x: number;
      y: number;
      w: number;
      h: number;
      radius?: number;
      rotation?: number;
      frame?: "polaroid" | "thin";
    }
  | { type: "shape"; shape: "rect" | "circle" | "line"; x: number; y: number; w: number; h: number; color: string; opacity?: number; radius?: number }
  | { type: "text"; slot: CollageTextSlot; x: number; y: number; w: number; align: CanvasTextAlign; font: "sans" | "serif"; size: number; weight?: number; color: string; lineHeight?: number; maxLines?: number; letterSpacing?: number }
  | { type: "text"; literal: string; x: number; y: number; w: number; align: CanvasTextAlign; font: "sans" | "serif"; size: number; weight?: number; color: string; lineHeight?: number; maxLines?: number; letterSpacing?: number }
  | { type: "grain"; opacity: number }
  | { type: "vignette"; opacity: number };

export interface CollageTemplate {
  id: string;
  name: string;
  /** 風格說明（顯示於拼貼選擇器） */
  style: string;
  description: string;
  /** 此模板支援的照片張數（每張都是一組等數量的 cell 層） */
  photoCounts: number[];
  /** 預設濾鏡（此風格的招牌色調，使用者仍可更換） */
  defaultFilter: PhotoFilter;
  defaults: CollageTexts;
  layers: CollageLayer[];
}

// ---------- 計價（純函式） ----------

/**
 * 拼貼計價：基礎價 + 每多一張照片加價。
 * 預設（12, 2）：1 張 → 12，4 張 → 18，16 張 → 42，20 張 → 50。
 * 0 張以下 → 0（不收費也不負數）。
 */
export function collagePrice(photoCount: number, basePrice = 12, perPhotoPrice = 2): number {
  if (photoCount <= 0) return 0;
  return basePrice + perPhotoPrice * Math.max(0, photoCount - 1);
}

// ---------- 預設文字（台北月份） ----------

/** 月份 = 目前台北月份（如 "12月"），年份 = 目前台北年份（如 "2026"），註解預設為空。 */
export function defaultCollageTexts(date: Date = new Date()): CollageTexts {
  const t = taipeiParts(date);
  return { month: `${t.m}月`, year: `${t.y}`, caption: "" };
}

// ---------- 模板拼裝小工具（定義期專用） ----------

interface GridRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CellOpts {
  radius?: number;
  frame?: "polaroid" | "thin";
  rotations?: number[];
  /** cell index 起始值（主角版式的小格從 1 開始，0 號留給主角大圖）。 */
  startIndex?: number;
}

/** 依欄列數產生一組 cell 層（index 0..cols*rows-1，左上 → 右下）。 */
function gridCells(cols: number, rows: number, rect: GridRect, gapX: number, gapY: number, opts: CellOpts = {}): CollageLayer[] {
  const cw = (rect.w - (cols - 1) * gapX) / cols;
  const ch = (rect.h - (rows - 1) * gapY) / rows;
  const layers: CollageLayer[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const index = (opts.startIndex ?? 0) + r * cols + c;
      layers.push({
        type: "cell",
        index,
        x: rect.x + c * (cw + gapX),
        y: rect.y + r * (ch + gapY),
        w: cw,
        h: ch,
        radius: opts.radius,
        rotation: opts.rotations?.[index],
        frame: opts.frame,
      });
    }
  }
  return layers;
}

/**
 * 月報共用文字層（參考圖風格）：左下大字「N月」、右下「YYYY」、
 * 最下方一行註解（預設為空，不畫）。月份字高約 0.10 畫布寬，
 * 在 9:16 下底緣約 0.83 畫布高，落在 IG 安全區（底部 0.86）內。
 * titleFont 為月份／年份大字的字體風格（無襯線／襯線）。
 */
function recapTextLayers(titleFont: "sans" | "serif" = "sans"): CollageLayer[] {
  return [
    { type: "text", slot: "month", x: 0.05, y: 0.77, w: 0.55, align: "left", font: titleFont, size: 0.1, weight: 800, color: "#1A1A1A" },
    { type: "text", slot: "year", x: 0.66, y: 0.785, w: 0.29, align: "right", font: titleFont, size: 0.032, weight: 700, color: "#1A1A1A", letterSpacing: 0.002 },
    { type: "text", slot: "caption", x: 0.05, y: 0.895, w: 0.9, align: "center", font: "sans", size: 0.026, weight: 400, color: "#6B7280", lineHeight: 1.4, maxLines: 1 },
  ];
}

/** 底片齒孔：上下兩排小圓角孔（film-6 專用）。 */
function sprocketHoles(y: number): CollageLayer[] {
  const holes: CollageLayer[] = [];
  for (let i = 0; i < 8; i++) {
    holes.push({ type: "shape", shape: "rect", x: 0.055 + i * 0.118, y, w: 0.045, h: 0.02, color: "#3A332C", radius: 0.008 });
  }
  return holes;
}

function recapTemplate(
  id: string,
  name: string,
  cols: number,
  rows: number,
  defaultFilter: PhotoFilter,
  titleFont: "sans" | "serif" = "sans",
): CollageTemplate {
  return {
    id,
    name,
    style: titleFont === "serif" ? "月報 × 襯線大字月份 × 底片色" : "月報 × 底片色 × 大字月份",
    description: `${cols}×${rows} 宮格月報：照片牆在上、月份大字左下、年份右下，像翻開一本相簿。`,
    photoCounts: [cols * rows],
    defaultFilter,
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#FBF8F1" },
      ...gridCells(cols, rows, { x: 0.03, y: 0.02, w: 0.94, h: 0.72 }, 0.012, 0.008, { radius: 0.02 }),
      ...recapTextLayers(titleFont),
      { type: "grain", opacity: 0.05 },
      { type: "vignette", opacity: 0.1 },
    ],
  };
}

/**
 * 主角版式：1 張主角大圖在上、其餘小格在下（index 0 是主角大圖，
 * 小格 index 從 1 開始）。heroH 為大圖高度（相對值），小格區從
 * heroH + 0.02 起、到底部 0.94。
 */
function heroTemplate(
  id: string,
  name: string,
  cols: number,
  rows: number,
  heroH: number,
  defaultFilter: PhotoFilter,
): CollageTemplate {
  const count = 1 + cols * rows;
  const smallY = heroH + 0.02;
  return {
    id,
    name,
    style: "主角大圖 × 小格拼貼 × 圓角",
    description: `1 張主角大圖在上、${cols * rows} 張小圖在下，適合先講一張主打照片，再補充其他瞬間。`,
    photoCounts: [count],
    defaultFilter,
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#F5EFE3" },
      { type: "cell", index: 0, x: 0.03, y: 0.02, w: 0.94, h: heroH, radius: 0.02 },
      ...gridCells(cols, rows, { x: 0.03, y: smallY, w: 0.94, h: 0.94 - smallY }, 0.012, 0.01, { radius: 0.015, startIndex: 1 }),
      { type: "grain", opacity: 0.05 },
      { type: "vignette", opacity: 0.1 },
    ],
  };
}

function gridTemplate(id: string, name: string, cols: number, rows: number, defaultFilter: PhotoFilter = "warm"): CollageTemplate {
  return {
    id,
    name,
    style: "滿版宮格 × 暖褪色調 × 圓角",
    description: `${cols}×${rows} 滿版宮格，暖褪色調、圓角、細顆粒，單純展示照片本身。`,
    photoCounts: [cols * rows],
    defaultFilter,
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#F5EFE3" },
      ...gridCells(cols, rows, { x: 0.04, y: 0.03, w: 0.92, h: 0.94 }, 0.014, 0.01, { radius: 0.015 }),
      { type: "grain", opacity: 0.05 },
      { type: "vignette", opacity: 0.12 },
    ],
  };
}

// ---------- 22 個拼貼模板 ----------
// 版式：月報宮格（7）、滿版宮格（7）、雙拼（1）、主角大圖（3）、
// 底片條（2）、拍立得（2）。樣式變化：相框（圓角／方角／拍立得白框／
// 底片齒孔邊）、月份大字字體（無襯線／襯線）、預設色調（暖陽／冷調／
// 淡褪／黑白；使用者仍可用濾鏡更換）。

export const COLLAGE_TEMPLATES: CollageTemplate[] = [
  recapTemplate("recap-16", "月報 16 宮格", 4, 4, "fade"),
  recapTemplate("recap-12", "月報 12 宮格", 3, 4, "fade"),
  recapTemplate("recap-9", "月報 9 宮格", 3, 3, "warm"),
  recapTemplate("recap-20", "月報 20 宮格", 4, 5, "fade"),
  recapTemplate("recap-6", "月報 6 宮格", 2, 3, "warm"),
  recapTemplate("recap-4", "月報 4 宮格", 2, 2, "fade", "serif"),
  recapTemplate("recap-8", "月報 8 宮格", 2, 4, "warm", "serif"),
  gridTemplate("grid-4", "四格拼貼", 2, 2),
  gridTemplate("grid-6", "六格拼貼", 2, 3),
  gridTemplate("grid-9", "九宮格", 3, 3),
  gridTemplate("grid-12", "十二格拼貼", 3, 4),
  gridTemplate("grid-16", "十六格拼貼", 4, 4),
  gridTemplate("grid-8", "八格拼貼", 2, 4),
  gridTemplate("grid-10", "十格拼貼", 2, 5, "cool"),
  {
    id: "duo-2",
    name: "雙拼",
    style: "左右雙拼 × 方角 × 黑白",
    description: "兩張照片左右並排、方角無圓角，黑白預設色調，適合一組對照或前後對比。",
    photoCounts: [2],
    defaultFilter: "bw",
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#F5EFE3" },
      { type: "cell", index: 0, x: 0.03, y: 0.03, w: 0.455, h: 0.94 },
      { type: "cell", index: 1, x: 0.515, y: 0.03, w: 0.455, h: 0.94 },
      { type: "grain", opacity: 0.05 },
      { type: "vignette", opacity: 0.1 },
    ],
  },
  heroTemplate("hero-3", "主角 3 張", 2, 1, 0.6, "warm"),
  heroTemplate("hero-5", "主角 5 張", 2, 2, 0.55, "cool"),
  heroTemplate("hero-7", "主角 7 張", 3, 2, 0.5, "fade"),
  {
    id: "film-6",
    name: "底片六格",
    style: "底片條 × 深色齒孔邊 × 顆粒 × 暗角",
    description: "2×3 底片條：深色底、上下齒孔、暖褪色調加顆粒與暗角，像剛沖洗出來的底片。",
    photoCounts: [6],
    defaultFilter: "fade",
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#17130F" },
      ...sprocketHoles(0.022),
      ...gridCells(2, 3, { x: 0.045, y: 0.065, w: 0.91, h: 0.82 }, 0.02, 0.014, { radius: 0.006 }),
      ...sprocketHoles(0.905),
      { type: "grain", opacity: 0.12 },
      { type: "vignette", opacity: 0.28 },
    ],
  },
  {
    id: "film-8",
    name: "底片八格",
    style: "底片條 × 深色齒孔邊 × 顆粒 × 暗角",
    description: "4×2 底片條：深色底、上下齒孔、淡褪色調加顆粒與暗角，像剛沖洗出來的底片。",
    photoCounts: [8],
    defaultFilter: "fade",
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#17130F" },
      ...sprocketHoles(0.022),
      ...gridCells(4, 2, { x: 0.045, y: 0.065, w: 0.91, h: 0.82 }, 0.02, 0.014, { radius: 0.006 }),
      ...sprocketHoles(0.905),
      { type: "grain", opacity: 0.12 },
      { type: "vignette", opacity: 0.28 },
    ],
  },
  {
    id: "polaroid-4",
    name: "拍立得四格",
    style: "拍立得白框 × 微傾斜 × 暖紙底",
    description: "2×2 拍立得：白框加厚底邊、四張微微傾斜，像隨手貼在牆上的即影即有。",
    photoCounts: [4],
    defaultFilter: "warm",
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#F2EBDD" },
      ...gridCells(2, 2, { x: 0.06, y: 0.05, w: 0.88, h: 0.82 }, 0.03, 0.03, {
        frame: "polaroid",
        rotations: [-2, 1.5, -1.5, 2],
      }),
      { type: "grain", opacity: 0.06 },
      { type: "vignette", opacity: 0.08 },
    ],
  },
  {
    id: "polaroid-6",
    name: "拍立得六格",
    style: "拍立得白框 × 微傾斜 × 暖紙底",
    description: "3×2 拍立得：白框加厚底邊、六張微微傾斜，像隨手貼在牆上的即影即有。",
    photoCounts: [6],
    defaultFilter: "warm",
    defaults: defaultCollageTexts(),
    layers: [
      { type: "bg", color: "#F2EBDD" },
      ...gridCells(3, 2, { x: 0.06, y: 0.05, w: 0.88, h: 0.82 }, 0.03, 0.03, {
        frame: "polaroid",
        rotations: [-2, 1.5, -1, 2, -1.5, 1],
      }),
      { type: "grain", opacity: 0.06 },
      { type: "vignette", opacity: 0.08 },
    ],
  },
];

export function getCollageTemplate(id: string): CollageTemplate | undefined {
  return COLLAGE_TEMPLATES.find((t) => t.id === id);
}

/** 支援 n 張照片的模板（photoCounts 包含 n 者）。 */
export function templatesForCount(n: number): CollageTemplate[] {
  return COLLAGE_TEMPLATES.filter((t) => t.photoCounts.includes(n));
}

// ---------- 渲染器（預覽與匯出共用） ----------

export interface CollageRenderState {
  template: CollageTemplate;
  size: TemplateSize;
  /** 使用者照片，依 cell index 對應；缺照片（undefined）時畫空白插槽，絕不拋錯。 */
  photos: HTMLImageElement[];
  texts: CollageTexts;
  filter: PhotoFilter;
  /** 預先做好的顆粒磚；不傳時由 getGrainTile() 現做（無 document 時跳過）。 */
  grainTile?: HTMLCanvasElement | null;
  /** 預覽專用：安全區虛線（永不進匯出）。 */
  showSafeZone?: boolean;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

function drawCollagePlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  index: number,
) {
  ctx.save();
  if (radius > 0) roundRectPath(ctx, x, y, w, h, radius);
  else { ctx.beginPath(); ctx.rect(x, y, w, h); }
  ctx.fillStyle = "#E9E2D5";
  ctx.fill();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = "#A8A29A";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#78716C";
  ctx.font = `700 ${Math.max(12, Math.round(w * 0.05))}px ${SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`照片 ${index + 1}`, x + w / 2, y + h / 2);
  ctx.restore();
}

/**
 * 把拼貼畫到 ctx 上。呼叫前請先把 canvas 設為目標尺寸
 * （預覽用縮小尺寸、匯出用 1080×1920 或 1080×1080）；所有座標皆為相對值，
 * 所以同一份狀態在兩種尺寸下畫出來的版式一致。
 * 匯出前請先 await document.fonts.ready，確保字體已載入。
 */
export function drawPhotoCollage(ctx: CanvasRenderingContext2D, state: CollageRenderState): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const { template, texts } = state;

  for (const layer of template.layers) {
    if (layer.type === "bg") {
      ctx.save();
      ctx.fillStyle = layer.color;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    } else if (layer.type === "cell") {
      const cx = layer.x * W;
      const cy = layer.y * H;
      const cw = layer.w * W;
      const ch = layer.h * H;
      const radius = (layer.radius ?? 0) * W;
      const photo = state.photos[layer.index];
      ctx.save();
      // 旋轉以 cell 中心為軸（拍立得微傾）；之後用 cell 左上角為原點畫。
      const rot = ((layer.rotation ?? 0) * Math.PI) / 180;
      if (rot !== 0) {
        ctx.translate(cx + cw / 2, cy + ch / 2);
        ctx.rotate(rot);
        ctx.translate(-cw / 2, -ch / 2);
      } else {
        ctx.translate(cx, cy);
      }
      if (layer.frame === "polaroid") {
        const pad = 0.018 * W;
        const bottomPad = 0.075 * W;
        ctx.shadowColor = "rgba(0,0,0,0.16)";
        ctx.shadowBlur = W * 0.015;
        ctx.shadowOffsetY = W * 0.006;
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(-pad, -pad, cw + pad * 2, ch + pad + bottomPad);
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      } else if (layer.frame === "thin") {
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = Math.max(2, 0.006 * W);
        ctx.strokeRect(0, 0, cw, ch);
      }
      if (radius > 0) {
        roundRectPath(ctx, 0, 0, cw, ch, radius);
        ctx.clip();
      } else {
        ctx.beginPath();
        ctx.rect(0, 0, cw, ch);
        ctx.clip();
      }
      if (photo) {
        const rect = coverPhotoRect(photo.naturalWidth, photo.naturalHeight, cw, ch, 1, 0, 0);
        const filter = getPhotoFilterCss(state.filter);
        if (filter !== "none") ctx.filter = filter;
        ctx.drawImage(photo, rect.dx, rect.dy, rect.dw, rect.dh);
        ctx.filter = "none";
      } else {
        drawCollagePlaceholder(ctx, 0, 0, cw, ch, radius, layer.index);
      }
      ctx.restore();
    } else if (layer.type === "shape") {
      ctx.save();
      ctx.globalAlpha = layer.opacity ?? 1;
      ctx.fillStyle = layer.color;
      const sx = layer.x * W;
      const sy = layer.y * H;
      const sw = layer.w * W;
      const sh = layer.h * H;
      if (layer.shape === "rect") {
        if ((layer.radius ?? 0) > 0) { roundRectPath(ctx, sx, sy, sw, sh, (layer.radius ?? 0) * W); ctx.fill(); }
        else ctx.fillRect(sx, sy, sw, sh);
      } else if (layer.shape === "circle") {
        ctx.beginPath();
        ctx.arc(sx + sw / 2, sy + sh / 2, Math.min(sw, sh) / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(sx, sy, sw, Math.max(2, sh));
      }
      ctx.restore();
    } else if (layer.type === "text") {
      const content = "literal" in layer ? layer.literal : texts[layer.slot];
      if (!content) continue;
      const fontPx = Math.round(layer.size * W);
      ctx.save();
      ctx.font = `${layer.weight ?? 400} ${fontPx}px ${fontFamily(layer.font)}`;
      if (layer.letterSpacing) {
        (ctx as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(layer.letterSpacing * W)}px`;
      }
      ctx.fillStyle = layer.color;
      ctx.textAlign = layer.align;
      ctx.textBaseline = "top";
      const tx = layer.align === "center" ? (layer.x + layer.w / 2) * W : layer.align === "right" ? (layer.x + layer.w) * W : layer.x * W;
      const lines = wrapTextLines(ctx, content, layer.w * W, layer.maxLines ?? 3);
      const lh = fontPx * (layer.lineHeight ?? 1.3);
      lines.forEach((line, i) => ctx.fillText(line, tx, layer.y * H + i * lh));
      ctx.restore();
    } else if (layer.type === "grain") {
      const tile = state.grainTile !== undefined ? state.grainTile : getGrainTile();
      if (tile) {
        ctx.save();
        ctx.globalAlpha = layer.opacity;
        const pattern = ctx.createPattern(tile, "repeat");
        if (pattern) {
          ctx.fillStyle = pattern;
          ctx.fillRect(0, 0, W, H);
        }
        ctx.restore();
      }
    } else if (layer.type === "vignette") {
      ctx.save();
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${layer.opacity})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  // 安全區（僅預覽，匯出時不要傳 showSafeZone）。
  if (state.showSafeZone) {
    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = "rgba(220,38,38,0.85)";
    ctx.lineWidth = 2;
    const ix = W * 0.05;
    const top = state.size === "story" ? H * 0.13 : H * 0.05;
    const bottom = state.size === "story" ? H * 0.86 : H * 0.95;
    ctx.strokeRect(ix, top, W - ix * 2, bottom - top);
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(220,38,38,0.9)";
    ctx.font = `700 ${Math.round(W * 0.022)}px ${SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const labelY = top - Math.round(W * 0.022) - 8;
    ctx.fillText("安全區（IG 不會裁掉的範圍）", ix + 6, labelY >= 0 ? labelY : top + 6);
    ctx.restore();
  }
}

export { TEMPLATE_SIZES };
