// 個人化功能共用純函式（Worker C）：收藏上限、品牌工具箱驗證、
// 社群尺寸預設對應。刻意不 import db / seed，讓 scripts/test-personalization.mts
// 不需資料庫就能測到 API 實際使用的同一份邏輯。
// 數字一律來自 src/lib/feature-settings.ts 的管理員設定，
// 這裡只放換算與驗證，絕不 hardcode 上限或預設清單。

export type BrandKitPosition =
  | "top-left"
  | "top-right"
  | "center"
  | "bottom-left"
  | "bottom-right";

export const BRAND_KIT_POSITIONS: { value: BrandKitPosition; label: string }[] = [
  { value: "top-left", label: "左上角" },
  { value: "top-right", label: "右上角" },
  { value: "center", label: "中央" },
  { value: "bottom-left", label: "左下角" },
  { value: "bottom-right", label: "右下角" },
];

export function isBrandKitPosition(v: unknown): v is BrandKitPosition {
  return typeof v === "string" && BRAND_KIT_POSITIONS.some((p) => p.value === v);
}

export interface BrandKitInput {
  logoUrl: string | null;
  watermarkText: string | null;
  watermarkPosition: BrandKitPosition;
  watermarkOpacity: number; // 0–100（整數，資料庫欄位單位）
}

export const LOGO_DATA_URL_MAX_BYTES = 200 * 1024;
export const LOGO_URL_MAX_CHARS = 300_000;

/** 品牌工具箱輸入驗證：回傳錯誤訊息（白話），通過回傳 null。 */
export function validateBrandKitInput(input: {
  logoUrl?: unknown;
  watermarkText?: unknown;
  watermarkPosition?: unknown;
  watermarkOpacity?: unknown;
}): string | null {
  const { logoUrl, watermarkText, watermarkPosition, watermarkOpacity } = input;
  if (logoUrl !== undefined && logoUrl !== null && logoUrl !== "") {
    if (typeof logoUrl !== "string") return "Logo 連結格式不正確";
    if (logoUrl.length > LOGO_URL_MAX_CHARS) return "Logo 圖片太大，請換一張 200KB 以下的圖片";
    if (logoUrl.startsWith("data:")) {
      if (!logoUrl.startsWith("data:image/")) return "Logo 只接受圖片檔案";
      // base64 長度約為原始大小的 4/3；200KB 上限約 273KB 字元。
      const b64 = logoUrl.split(",")[1] ?? "";
      if (Math.ceil((b64.length * 3) / 4) > LOGO_DATA_URL_MAX_BYTES) {
        return "Logo 圖片超過 200KB，請換一張較小的圖片或改用圖片連結";
      }
    } else if (!/^https?:\/\//.test(logoUrl)) {
      return "Logo 連結請用 http:// 或 https:// 開頭的網址";
    }
  }
  if (watermarkText !== undefined && watermarkText !== null && typeof watermarkText !== "string") {
    return "浮水印文字格式不正確";
  }
  if (typeof watermarkText === "string" && watermarkText.length > 100) {
    return "浮水印文字請勿超過 100 個字";
  }
  if (watermarkPosition !== undefined && !isBrandKitPosition(watermarkPosition)) {
    return "浮水印位置不正確";
  }
  if (watermarkOpacity !== undefined) {
    const n = Number(watermarkOpacity);
    if (!Number.isInteger(n) || n < 0 || n > 100) return "不透明度請輸入 0–100 的整數";
  }
  return null;
}

/** 驗證通過後正規化（去空白、補預設值）。 */
export function normalizeBrandKitInput(input: {
  logoUrl?: unknown;
  watermarkText?: unknown;
  watermarkPosition?: unknown;
  watermarkOpacity?: unknown;
}): BrandKitInput {
  return {
    logoUrl:
      typeof input.logoUrl === "string" && input.logoUrl.trim() !== ""
        ? input.logoUrl.trim()
        : null,
    watermarkText:
      typeof input.watermarkText === "string" && input.watermarkText.trim() !== ""
        ? input.watermarkText.trim()
        : null,
    watermarkPosition: isBrandKitPosition(input.watermarkPosition)
      ? input.watermarkPosition
      : "bottom-right",
    watermarkOpacity:
      input.watermarkOpacity === undefined || input.watermarkOpacity === null
        ? 50
        : Number(input.watermarkOpacity),
  };
}

/** 品牌工具箱 → 浮水印工作區預設值（文字、0–1 透明度、位置）。 */
export function brandKitToWatermark(kit: {
  watermarkText?: string | null;
  watermarkPosition?: string | null;
  watermarkOpacity?: number | null;
}): { text: string | null; opacity: number | null; position: BrandKitPosition | null } {
  return {
    text: kit.watermarkText ?? null,
    opacity:
      typeof kit.watermarkOpacity === "number" ? kit.watermarkOpacity / 100 : null,
    position: isBrandKitPosition(kit.watermarkPosition) ? kit.watermarkPosition : null,
  };
}

/** 浮水印位置 → 影片浮水印中心點（0–1 比例座標）。 */
export function brandKitPositionToVideoFraction(
  position: BrandKitPosition,
): { x: number; y: number } {
  switch (position) {
    case "top-left":
      return { x: 0.15, y: 0.15 };
    case "top-right":
      return { x: 0.85, y: 0.15 };
    case "center":
      return { x: 0.5, y: 0.5 };
    case "bottom-left":
      return { x: 0.15, y: 0.85 };
    case "bottom-right":
      return { x: 0.85, y: 0.85 };
  }
}

/** 浮水印位置 → 圖片浮水印中心點（像素座標；m 為邊距，與工作區快速定位一致）。 */
export function brandKitPositionToImagePoint(
  position: BrandKitPosition,
  imgW: number,
  imgH: number,
  fontSize: number,
): { x: number; y: number } {
  const m = 20;
  switch (position) {
    case "top-left":
      return { x: m + 60, y: m + fontSize / 2 };
    case "top-right":
      return { x: imgW - m - 60, y: m + fontSize / 2 };
    case "center":
      return { x: imgW / 2, y: imgH / 2 };
    case "bottom-left":
      return { x: m + 60, y: imgH - m - fontSize / 2 };
    case "bottom-right":
      return { x: imgW - m - 60, y: imgH - m - fontSize / 2 };
  }
}

// ---------- 收藏 ----------

/** 還能不能再收藏：count 為目前收藏數，maxPins 來自管理員設定。 */
export function canPin(pinnedCount: number, maxPins: number): boolean {
  return pinnedCount < maxPins;
}

export function pinLimitMessage(maxPins: number): string {
  return `最多只能收藏 ${maxPins} 個工具，請先取消收藏一個再加入。`;
}

// ---------- 社群尺寸預設 ----------

export interface SocialPresetLike {
  id: string;
  name: string;
  width: number;
  height: number;
  active: boolean;
}

/** 只留管理員開啟的預設；關閉或缺欄位的預設不上架。 */
export function filterActivePresets<T extends SocialPresetLike>(presets: T[]): T[] {
  return (presets ?? []).filter(
    (p) =>
      p &&
      p.active === true &&
      Number.isFinite(p.width) &&
      Number.isFinite(p.height) &&
      p.width > 0 &&
      p.height > 0,
  );
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** 預設尺寸 → 約分後的長寬比字串（供 img-crop 的 ratio 參數使用）。 */
export function socialPresetRatio(preset: SocialPresetLike): string {
  const d = gcd(preset.width, preset.height);
  return `${preset.width / d}:${preset.height / d}`;
}

/**
 * 預設尺寸 → img-resize 參數。必須同時設 maxWidth / maxHeight 並把
 * lockRatio 關掉：引擎在 lockRatio 開啟時只會等比縮進框內，
 * 不會輸出預設的精確尺寸。
 */
export function socialPresetResizeParams(preset: SocialPresetLike): {
  maxWidth: number;
  maxHeight: number;
  lockRatio: boolean;
} {
  return { maxWidth: preset.width, maxHeight: preset.height, lockRatio: false };
}
