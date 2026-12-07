// 照片套版（IG 生活風格）— 模板即資料 + 共用 Canvas 2D 渲染器。
// 參考 Canvix / Levele 的做法：模板是 JSON 層清單（相對 0–1 座標），
// 同一份定義在 1080×1920（9:16 限時動態）與 1080×1080（1:1 貼文）都能渲染；
// 預覽與匯出共用同一支 drawPhotoTemplate，所見即所得。
// 全部瀏覽器端執行，不上傳照片；不使用任何 AI。
// 刻意不用 react-konva：現有工具全部用 Canvas 2D，這支渲染器不需要
// Konva 的互動場景圖（拖曳只改照片位移一個狀態），少一個依賴、少一份 bundle。

export type TemplateSize = "story" | "post";

export const TEMPLATE_SIZES: Record<TemplateSize, { width: number; height: number; label: string }> = {
  story: { width: 1080, height: 1920, label: "限時動態 9:16" },
  post: { width: 1080, height: 1080, label: "貼文 1:1" },
};

export type PhotoFilter = "none" | "warm" | "cool" | "fade" | "bw";

export const PHOTO_FILTERS: { id: PhotoFilter; name: string; css: string }[] = [
  { id: "none", name: "原色", css: "none" },
  { id: "warm", name: "暖陽", css: "sepia(0.25) saturate(1.15) brightness(1.03)" },
  { id: "cool", name: "冷調", css: "saturate(0.9) hue-rotate(10deg) brightness(1.02)" },
  { id: "fade", name: "淡褪", css: "contrast(0.88) brightness(1.08) saturate(0.85)" },
  { id: "bw", name: "黑白", css: "grayscale(1) contrast(1.05)" },
];

export function getPhotoFilterCss(filter: PhotoFilter): string {
  return PHOTO_FILTERS.find((f) => f.id === filter)?.css ?? "none";
}

/** 照片在插槽內的位置狀態：zoom 1–2.5，offset 為插槽寬/高的比例（±0.5）。 */
export interface PhotoSlotState {
  zoom: number;
  offsetX: number;
  offsetY: number;
  filter: PhotoFilter;
}

export const DEFAULT_PHOTO_SLOT: PhotoSlotState = { zoom: 1, offsetX: 0, offsetY: 0, filter: "none" };

export type TextSlot = "eyebrow" | "headline" | "caption" | "datestamp";

export interface TemplateTexts {
  eyebrow: string;
  headline: string;
  caption: string;
  datestamp: string;
}

export type TemplateLayer =
  | { type: "bg"; color: string }
  | { type: "photo"; x: number; y: number; w: number; h: number; radius?: number; rotation?: number }
  | { type: "frame"; x: number; y: number; w: number; h: number; style: "polaroid" | "thin" | "mat"; color?: string; pad?: number; bottomPad?: number; borderWidth?: number }
  | { type: "shape"; shape: "rect" | "circle" | "line"; x: number; y: number; w: number; h: number; color: string; opacity?: number; radius?: number }
  | { type: "text"; slot: TextSlot; x: number; y: number; w: number; align: CanvasTextAlign; font: "sans" | "serif" | "hand"; size: number; weight?: number; color: string; lineHeight?: number; maxLines?: number; letterSpacing?: number; storyMinY?: number }
  | { type: "text"; literal: string; x: number; y: number; w: number; align: CanvasTextAlign; font: "sans" | "serif" | "hand"; size: number; weight?: number; color: string; lineHeight?: number; maxLines?: number; letterSpacing?: number; storyMinY?: number }
  | { type: "sticker"; sticker: StickerId; spot: number; color: string; rotation?: number }
  | { type: "grain"; opacity: number }
  | { type: "vignette"; opacity: number };

export type StickerId = "heart" | "star" | "sun" | "sparkle";

export const STICKERS: { id: StickerId; name: string }[] = [
  { id: "heart", name: "愛心" },
  { id: "star", name: "星星" },
  { id: "sun", name: "太陽" },
  { id: "sparkle", name: "閃亮" },
];

export interface PhotoTemplate {
  id: string;
  name: string;
  /** 風格說明（顯示於套版選擇器） */
  style: string;
  description: string;
  /** 預設濾鏡（此風格的招牌色調，使用者仍可更換） */
  defaultFilter: PhotoFilter;
  /** 貼紙放置點（相對座標 + 大小，相對畫布寬）；使用者每點可選一種貼紙或不放 */
  stickerSpots: { x: number; y: number; size: number }[];
  defaults: TemplateTexts;
  layers: TemplateLayer[];
}

const SANS = `"Helvetica Neue", Arial, "PingFang TC", "Microsoft JhengHei", sans-serif`;
const SERIF = `Georgia, "Times New Roman", "Songti TC", "PMingLiU", serif`;
const HAND = `"Segoe Script", "Bradley Hand", "Comic Sans MS", "Yuanti TC", cursive`;

function fontFamily(font: "sans" | "serif" | "hand"): string {
  return font === "serif" ? SERIF : font === "hand" ? HAND : SANS;
}

export const PHOTO_TEMPLATES: PhotoTemplate[] = [
  {
    id: "minimal",
    name: "極簡留白",
    style: "留白 × 單一無襯線字體 × 米白／炭灰",
    description: "大量留白、照片上方、標題下方，一眼乾淨的日記感。",
    defaultFilter: "none",
    stickerSpots: [],
    defaults: {
      eyebrow: "TODAY · 生活記錄",
      headline: "今天也要好好生活",
      caption: "把平凡的一天，過成喜歡的樣子。",
      datestamp: "",
    },
    layers: [
      { type: "bg", color: "#F7F4EF" },
      { type: "photo", x: 0.08, y: 0.07, w: 0.84, h: 0.56 },
      { type: "text", slot: "eyebrow", x: 0.08, y: 0.045, w: 0.84, align: "left", font: "sans", size: 0.026, weight: 700, color: "#8A8378", letterSpacing: 0.004, storyMinY: 0.14 },
      { type: "shape", shape: "line", x: 0.08, y: 0.675, w: 0.84, h: 0.002, color: "#1F2937", opacity: 0.85 },
      { type: "text", slot: "headline", x: 0.08, y: 0.7, w: 0.84, align: "left", font: "sans", size: 0.058, weight: 800, color: "#1F2937", lineHeight: 1.25, maxLines: 2 },
      { type: "text", slot: "caption", x: 0.08, y: 0.85, w: 0.84, align: "left", font: "sans", size: 0.03, weight: 400, color: "#6B7280", lineHeight: 1.5, maxLines: 2 },
    ],
  },
  {
    id: "travel",
    name: "旅途記事",
    style: "暖沙 × 陶土紅 × 地點／日期眉標",
    description: "旅行手帳感：暖沙底色、陶土色標題帶，照片像夾在筆記本裡。",
    defaultFilter: "warm",
    stickerSpots: [{ x: 0.86, y: 0.1, size: 0.07 }],
    defaults: {
      eyebrow: "TAIPEI · 台北",
      headline: "走走停停的午後",
      caption: "巷子裡的陽光，比地圖上的景點更值得停留。",
      datestamp: "2026.12.07",
    },
    layers: [
      { type: "bg", color: "#E8DCC8" },
      { type: "text", slot: "eyebrow", x: 0.06, y: 0.045, w: 0.88, align: "left", font: "sans", size: 0.028, weight: 700, color: "#8C5A2B", letterSpacing: 0.004, storyMinY: 0.14 },
      { type: "frame", x: 0.05, y: 0.1, w: 0.9, h: 0.58, style: "thin", color: "#C05621", borderWidth: 0.008 },
      { type: "photo", x: 0.06, y: 0.11, w: 0.88, h: 0.56 },
      { type: "shape", shape: "rect", x: 0.05, y: 0.72, w: 0.9, h: 0.13, color: "#C05621" },
      { type: "text", slot: "headline", x: 0.09, y: 0.735, w: 0.82, align: "left", font: "sans", size: 0.052, weight: 800, color: "#FFF7ED", lineHeight: 1.2, maxLines: 1 },
      { type: "text", slot: "datestamp", x: 0.09, y: 0.805, w: 0.82, align: "left", font: "sans", size: 0.026, weight: 600, color: "#FED7AA", letterSpacing: 0.003 },
      { type: "text", slot: "caption", x: 0.06, y: 0.885, w: 0.88, align: "left", font: "sans", size: 0.03, weight: 400, color: "#57534E", lineHeight: 1.5, maxLines: 2 },
      { type: "sticker", sticker: "sun", spot: 0, color: "#D97706", rotation: 0 },
    ],
  },
  {
    id: "food",
    name: "美食食記",
    style: "奶油底 × 襯線標題 × 圓形徽章",
    description: "食記專用：圓角大圖、襯線大標題，右上角一枚「今日食記」徽章。",
    defaultFilter: "warm",
    stickerSpots: [],
    defaults: {
      eyebrow: "FOOD LOG · 今日食記",
      headline: "一碗熱湯的幸福",
      caption: "湯頭濃郁、麵條 Q 彈，吃完連湯都捨不得剩。",
      datestamp: "",
    },
    layers: [
      { type: "bg", color: "#FBF3E4" },
      { type: "text", slot: "eyebrow", x: 0.07, y: 0.045, w: 0.86, align: "center", font: "serif", size: 0.026, weight: 600, color: "#92400E", letterSpacing: 0.004, storyMinY: 0.14 },
      { type: "photo", x: 0.07, y: 0.09, w: 0.86, h: 0.54, radius: 0.04 },
      { type: "shape", shape: "circle", x: 0.78, y: 0.075, w: 0.15, h: 0.15, color: "#B45309" },
      { type: "text", literal: "今日\n食記", x: 0.78, y: 0.095, w: 0.15, align: "center", font: "serif", size: 0.026, weight: 700, color: "#FFFBEB", lineHeight: 1.25, maxLines: 2 },
      { type: "text", slot: "headline", x: 0.07, y: 0.67, w: 0.86, align: "center", font: "serif", size: 0.06, weight: 700, color: "#451A03", lineHeight: 1.25, maxLines: 2 },
      { type: "shape", shape: "line", x: 0.42, y: 0.815, w: 0.16, h: 0.002, color: "#B45309" },
      { type: "text", slot: "caption", x: 0.12, y: 0.84, w: 0.76, align: "center", font: "sans", size: 0.03, weight: 400, color: "#78716C", lineHeight: 1.5, maxLines: 2 },
    ],
  },
  {
    id: "daily",
    name: "日常手寫",
    style: "柔粉 × 手寫字 × 拍立得相框",
    description: "柔和粉彩底、照片微微傾斜的拍立得，手寫感標題像隨手寫下的心情。",
    defaultFilter: "fade",
    stickerSpots: [
      { x: 0.14, y: 0.09, size: 0.06 },
      { x: 0.84, y: 0.62, size: 0.06 },
    ],
    defaults: {
      eyebrow: "my daily · 小日子",
      headline: "今天也值得紀念",
      caption: "沒什麼大事發生，但陽光剛好、心情剛好。",
      datestamp: "",
    },
    layers: [
      { type: "bg", color: "#FDEEF3" },
      { type: "text", slot: "eyebrow", x: 0.1, y: 0.04, w: 0.8, align: "center", font: "sans", size: 0.026, weight: 600, color: "#BE185D", letterSpacing: 0.004, storyMinY: 0.14 },
      { type: "frame", x: 0.13, y: 0.09, w: 0.74, h: 0.56, style: "polaroid", color: "#FFFFFF", pad: 0.025, bottomPad: 0.11 },
      { type: "photo", x: 0.155, y: 0.115, w: 0.69, h: 0.46, rotation: -2 },
      { type: "text", slot: "headline", x: 0.08, y: 0.72, w: 0.84, align: "center", font: "hand", size: 0.062, weight: 700, color: "#9D174D", lineHeight: 1.2, maxLines: 2 },
      { type: "text", slot: "caption", x: 0.14, y: 0.85, w: 0.72, align: "center", font: "sans", size: 0.03, weight: 400, color: "#831843", lineHeight: 1.5, maxLines: 2 },
      { type: "sticker", sticker: "heart", spot: 0, color: "#EC4899", rotation: -12 },
      { type: "sticker", sticker: "sparkle", spot: 1, color: "#F59E0B", rotation: 15 },
    ],
  },
  {
    id: "film",
    name: "底片時光",
    style: "暖褪色調 × 顆粒 × 日期戳 × 粗白邊",
    description: "底片相機感：暖褪色調、細顆粒、暗角，右下角壓上日期戳。",
    defaultFilter: "warm",
    stickerSpots: [],
    defaults: {
      eyebrow: "",
      headline: "那個夏天的光",
      caption: "底片留不住時間，但留得住當時的光。",
      datestamp: "2026.12.07",
    },
    layers: [
      { type: "bg", color: "#FFFFFF" },
      { type: "frame", x: 0.045, y: 0.035, w: 0.91, h: 0.8, style: "mat", color: "#FFFFFF", borderWidth: 0.012 },
      { type: "photo", x: 0.06, y: 0.05, w: 0.88, h: 0.74 },
      { type: "text", slot: "headline", x: 0.06, y: 0.865, w: 0.88, align: "left", font: "serif", size: 0.05, weight: 700, color: "#292524", lineHeight: 1.2, maxLines: 1 },
      { type: "text", slot: "caption", x: 0.06, y: 0.925, w: 0.62, align: "left", font: "sans", size: 0.028, weight: 400, color: "#78716C", lineHeight: 1.4, maxLines: 1 },
      { type: "text", slot: "datestamp", x: 0.68, y: 0.925, w: 0.26, align: "right", font: "sans", size: 0.028, weight: 700, color: "#B45309", letterSpacing: 0.002 },
      { type: "vignette", opacity: 0.22 },
      { type: "grain", opacity: 0.1 },
    ],
  },
];

export function getPhotoTemplate(id: string): PhotoTemplate | undefined {
  return PHOTO_TEMPLATES.find((t) => t.id === id);
}

/** 依模板與尺寸回傳照片插槽（相對座標 → 絕對像素）。 */
export function getPhotoSlotRect(template: PhotoTemplate, width: number, height: number) {
  const layer = template.layers.find((l): l is Extract<TemplateLayer, { type: "photo" }> => l.type === "photo");
  if (!layer) throw new Error(`模板 ${template.id} 沒有照片插槽`);
  return { x: layer.x * width, y: layer.y * height, w: layer.w * width, h: layer.h * height, rotation: layer.rotation ?? 0, radius: (layer.radius ?? 0) * width };
}

// ---------- 純函式（可單元測試，不依賴 DOM） ----------

/** cover-fit：照片填滿插槽（等比裁切），再依 zoom/offset 調整；回傳 drawImage 的來源與目標矩形。 */
export function coverPhotoRect(
  imgW: number,
  imgH: number,
  slotW: number,
  slotH: number,
  zoom: number,
  offsetX: number,
  offsetY: number,
): { dx: number; dy: number; dw: number; dh: number } {
  const base = Math.max(slotW / imgW, slotH / imgH);
  const scale = base * Math.max(1, zoom);
  const dw = imgW * scale;
  const dh = imgH * scale;
  // 位移以插槽尺寸為比例；夾住，確保照片永遠蓋滿插槽（不露底色）。
  const maxDx = (dw - slotW) / 2;
  const maxDy = (dh - slotH) / 2;
  const dx = Math.min(Math.max(-offsetX * slotW, -maxDx), maxDx);
  const dy = Math.min(Math.max(-offsetY * slotH, -maxDy), maxDy);
  return { dx: (slotW - dw) / 2 + dx, dy: (slotH - dh) / 2 + dy, dw, dh };
}

/** 依 maxWidth 斷行；超過 maxLines 時最後一行加省略號。 */
export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph) { out.push(""); continue; }
    let line = "";
    for (const ch of paragraph) {
      const next = line + ch;
      if (ctx.measureText(next).width <= maxWidth || !line) line = next;
      else { out.push(line); line = ch; }
    }
    if (line) out.push(line);
  }
  if (out.length <= maxLines) return out;
  const kept = out.slice(0, maxLines);
  let last = kept[maxLines - 1] ?? "";
  while (last && ctx.measureText(last + "…").width > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = last + "…";
  return kept;
}

// ---------- 渲染器（預覽與匯出共用） ----------

export interface TemplateRenderState {
  template: PhotoTemplate;
  size: TemplateSize;
  /** 使用者照片；null 時畫出空白插槽（提示上傳）。 */
  photo: HTMLImageElement | null;
  texts: TemplateTexts;
  photoSlot: PhotoSlotState;
  /** 每個 stickerSpots 位置選的貼紙；undefined = 用模板預設，null = 不放。 */
  stickers: (StickerId | null | undefined)[];
  /** 預覽專用：安全區虛線（永不進匯出）。 */
  showSafeZone?: boolean;
  /** 預先做好的顆粒磚；不傳時由 getGrainTile() 現做（無 document 時跳過）。 */
  grainTile?: HTMLCanvasElement | null;
}

let cachedGrainTile: HTMLCanvasElement | null = null;

export function getGrainTile(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (cachedGrainTile) return cachedGrainTile;
  const tile = document.createElement("canvas");
  tile.width = 128;
  tile.height = 128;
  const tctx = tile.getContext("2d");
  if (!tctx) return null;
  for (let i = 0; i < 2200; i++) {
    const v = Math.floor(Math.random() * 255);
    tctx.fillStyle = `rgba(${v},${v},${v},${0.25 + Math.random() * 0.45})`;
    tctx.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
  }
  cachedGrainTile = tile;
  return tile;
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

function drawSticker(ctx: CanvasRenderingContext2D, id: StickerId, cx: number, cy: number, size: number, color: string, rotationDeg = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rotationDeg * Math.PI) / 180);
  ctx.fillStyle = color;
  const s = size / 2;
  ctx.beginPath();
  if (id === "heart") {
    ctx.moveTo(0, s * 0.9);
    ctx.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.35);
    ctx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.3, -s * 0.1, 0, s * 0.9);
  } else if (id === "star") {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? s : s * 0.45;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  } else if (id === "sun") {
    ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i;
      ctx.moveTo(Math.cos(a) * s * 0.7, Math.sin(a) * s * 0.7);
      ctx.lineTo(Math.cos(a) * s, Math.sin(a) * s);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, s * 0.12);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
    return;
  } else {
    // sparkle：四角星
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(s * 0.18, -s * 0.18, s, 0);
    ctx.quadraticCurveTo(s * 0.18, s * 0.18, 0, s);
    ctx.quadraticCurveTo(-s * 0.18, s * 0.18, -s, 0);
    ctx.quadraticCurveTo(-s * 0.18, -s * 0.18, 0, -s);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPhotoPlaceholder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  ctx.save();
  if (radius > 0) roundRectPath(ctx, x, y, w, h, radius);
  else { ctx.beginPath(); ctx.rect(x, y, w, h); }
  ctx.fillStyle = "#E2E8F0";
  ctx.fill();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = "#94A3B8";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#64748B";
  ctx.font = `700 ${Math.round(w * 0.045)}px ${SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("上傳照片開始套版", x + w / 2, y + h / 2);
  ctx.restore();
}

/**
 * 把模板畫到 ctx 上。呼叫前請先把 canvas 設為目標尺寸
 * （預覽用縮小尺寸、匯出用 1080×1920 或 1080×1080）；所有座標皆為相對值，
 * 所以同一份狀態在兩種尺寸下畫出來的版式一致。
 * 匯出前請先 await document.fonts.ready，確保字體已載入。
 */
export function drawPhotoTemplate(ctx: CanvasRenderingContext2D, state: TemplateRenderState): void {
  // 座標空間 = 這塊 canvas 的實際尺寸：預覽用縮小尺寸、匯出用 1080×1920 或
  // 1080×1080；所有圖層座標皆為相對值，所以同一份狀態在兩種尺寸下版式一致。
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const { template, texts, photoSlot } = state;
  const photoLayer = template.layers.find((l): l is Extract<TemplateLayer, { type: "photo" }> => l.type === "photo");
  if (!photoLayer) throw new Error(`模板 ${template.id} 沒有照片插槽`);
  const slot = { x: photoLayer.x * W, y: photoLayer.y * H, w: photoLayer.w * W, h: photoLayer.h * H };

  for (const layer of template.layers) {
    if (layer.type === "bg") {
      ctx.save();
      ctx.fillStyle = layer.color;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    } else if (layer.type === "frame") {
      const fx = layer.x * W;
      const fy = layer.y * H;
      const fw = layer.w * W;
      const fh = layer.h * H;
      const pad = (layer.pad ?? 0) * W;
      const bottomPad = (layer.bottomPad ?? layer.pad ?? 0) * W;
      ctx.save();
      if (layer.style === "polaroid") {
        ctx.shadowColor = "rgba(0,0,0,0.18)";
        ctx.shadowBlur = W * 0.02;
        ctx.shadowOffsetY = W * 0.008;
        ctx.fillStyle = layer.color ?? "#FFFFFF";
        ctx.fillRect(fx - pad, fy - pad, fw + pad * 2, fh + pad + bottomPad);
        ctx.restore();
      } else if (layer.style === "mat") {
        ctx.fillStyle = layer.color ?? "#FFFFFF";
        ctx.fillRect(fx, fy, fw, fh);
        ctx.restore();
      } else {
        ctx.strokeStyle = layer.color ?? "#000000";
        ctx.lineWidth = (layer.borderWidth ?? 0.004) * W;
        ctx.strokeRect(fx, fy, fw, fh);
        ctx.restore();
      }
    } else if (layer.type === "photo") {
      ctx.save();
      // 旋轉以插槽中心為軸（拍立得微傾）。
      ctx.translate(slot.x + slot.w / 2, slot.y + slot.h / 2);
      ctx.rotate(((layer.rotation ?? 0) * Math.PI) / 180);
      ctx.translate(-slot.w / 2, -slot.h / 2);
      if ((layer.radius ?? 0) > 0) {
        roundRectPath(ctx, 0, 0, slot.w, slot.h, (layer.radius ?? 0) * W);
        ctx.clip();
      } else {
        ctx.beginPath();
        ctx.rect(0, 0, slot.w, slot.h);
        ctx.clip();
      }
      if (state.photo) {
        const img = state.photo;
        const rect = coverPhotoRect(img.naturalWidth, img.naturalHeight, slot.w, slot.h, photoSlot.zoom, photoSlot.offsetX, photoSlot.offsetY);
        const filter = getPhotoFilterCss(photoSlot.filter);
        if (filter !== "none") ctx.filter = filter;
        ctx.drawImage(img, rect.dx, rect.dy, rect.dw, rect.dh);
        ctx.filter = "none";
      } else {
        drawPhotoPlaceholder(ctx, 0, 0, slot.w, slot.h, (layer.radius ?? 0) * W);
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
        // CanvasRenderingContext2D.letterSpacing（Chrome 99+、Safari 17+）；不支援的瀏覽器忽略此屬性。
        (ctx as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(layer.letterSpacing * W)}px`;
      }
      ctx.fillStyle = layer.color;
      ctx.textAlign = layer.align;
      ctx.textBaseline = "top";
      const tx = layer.align === "center" ? (layer.x + layer.w / 2) * W : layer.align === "right" ? (layer.x + layer.w) * W : layer.x * W;
      const lines = wrapTextLines(ctx, content, layer.w * W, layer.maxLines ?? 3);
      const lh = fontPx * (layer.lineHeight ?? 1.3);
      // 限時動態：有 storyMinY 的文字（眉標）下移到安全區內（頂部 13% 會被 IG 介面遮住）。
      const ly = state.size === "story" && layer.storyMinY !== undefined ? Math.max(layer.y, layer.storyMinY) : layer.y;
      lines.forEach((line, i) => ctx.fillText(line, tx, ly * H + i * lh));
      ctx.restore();
    } else if (layer.type === "sticker") {
      const spot = template.stickerSpots[layer.spot];
      if (!spot) continue;
      const chosen = state.stickers[layer.spot];
      // 模板預設貼紙：使用者沒動過該點（undefined）時畫模板預設；
      // 明確設 null = 拿掉。
      const id = chosen === undefined ? layer.sticker : chosen;
      if (!id) continue;
      // 限時動態：貼紙不放到安全區頂部之外（會被 IG 介面遮住）。
      const spotY = state.size === "story" ? Math.max(spot.y, 0.135) : spot.y;
      drawSticker(ctx, id, spot.x * W, spotY * H, spot.size * W, layer.color, layer.rotation ?? 0);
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
    // 標籤放在安全區上方（不遮住內容）；頂部空間不夠時才放進框內。
    const labelY = top - Math.round(W * 0.022) - 8;
    ctx.fillText("安全區（IG 不會裁掉的範圍）", ix + 6, labelY >= 0 ? labelY : top + 6);
    ctx.restore();
  }
}
