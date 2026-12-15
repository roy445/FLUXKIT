import { ToolDef } from "./tools";

export interface PricingBreakdown {
  baseCost: number;
  multiplier: number;
  unitCost: number;
  totalCost: number;
  discountPercent: number;
  isFreeTrial: boolean;
  notes: string[];
  /** 會員定價（會員日／生日特惠）套用後：實際結算價可能低於 totalCost。totalCost 仍為活動折扣後的原價，finalCost 才是結算價。 */
  memberApplied?: "none" | "member-day" | "birthday-day";
  memberNote?: string;
  memberOriginalCost?: number;
}

import type { FestivalThemeConfig, FestivalThemeKey } from "./festival";
import { applyMemberPricing, type MemberPricingResult } from "./membership";
import { tokenPricePoints, type TokenPricingSettings } from "./token-pricing";

export interface ActiveCampaignState {
  isFreeTrial: boolean;
  discountPercent: number;
  title?: string;
  bannerMessage?: string;
  festivalTheme?: FestivalThemeKey;
  festivalConfig?: FestivalThemeConfig;
}

/**
 * AI 模式點數：以 ai_model_config 的 creditCost 為基準，沿用本地工具的計價規則——
 * PRO 工具非 PRO 會員 5 倍、全站免費試用 0 點、限時折扣。伺服器端重新計算，
 * 前端顯示的數字僅供參考，實際扣點以此為準。
 */
export function calculateAiToolCost(
  tool: ToolDef,
  aiBaseCost: number,
  isPro: boolean = false,
  campaignState: ActiveCampaignState = { isFreeTrial: false, discountPercent: 0 }
): { totalCost: number; unitCost: number; multiplier: number; notes: string[] } {
  const notes: string[] = [`AI 模式（AI 雲端運算，${aiBaseCost} 點/次）`];
  const multiplier = tool.requiresPro && !isPro ? 5 : 1;
  const unitCost = aiBaseCost * multiplier;
  if (tool.requiresPro && !isPro) notes.push(`PRO 旗艦體驗：${unitCost} 點（升級 PRO 會員僅需 ${aiBaseCost} 點）`);
  const campaign = applyCampaignDiscount(unitCost, campaignState);
  notes.push(...campaign.notes);
  return { totalCost: campaign.totalCost, unitCost, multiplier, notes };
}

/**
 * 全站活動折扣（免費試用 0 點／限時折扣四捨五入、最低 1 點）：
 * 固定價與用量計價共用同一份計算，避免兩邊折扣規則漂移。
 */
export function applyCampaignDiscount(
  baseCost: number,
  campaignState: ActiveCampaignState = { isFreeTrial: false, discountPercent: 0 },
): { totalCost: number; notes: string[] } {
  const notes: string[] = [];
  let totalCost = Math.max(0, Math.floor(baseCost));
  if (campaignState.isFreeTrial) {
    totalCost = 0;
    notes.push("全站功能免費試用活動進行中（0 點優惠）");
  } else if (campaignState.discountPercent > 0 && campaignState.discountPercent < 100) {
    totalCost = Math.max(1, Math.round(totalCost * (1 - campaignState.discountPercent / 100)));
    notes.push(`限時全站 ${100 - campaignState.discountPercent} 折活動`);
  }
  return { totalCost, notes };
}

export interface TokenFinalPrice {
  /** 用量換算的原價（活動/會員折扣前） */
  basePoints: number;
  /** 全站活動折扣後 */
  discountedPoints: number;
  /** 會員日／生日特惠後實際結算點數 */
  finalPoints: number;
  member: MemberPricingResult;
}

/**
 * 文字 AI 用量計價的最終價：用量 → 原價 → 全站活動 → 會員定價
 * （會員日折扣／生日上限取較低、不疊加，與固定價工具完全相同）。
 */
export function calculateTokenFinalPrice(input: {
  totalTokens: number;
  settings: TokenPricingSettings;
  campaignState?: ActiveCampaignState;
  planSlug: string;
  birthdayToday: boolean;
  birthdayUsesLeft: number;
  date?: Date;
}): TokenFinalPrice {
  const basePoints = tokenPricePoints(input.totalTokens, input.settings);
  const discountedPoints = applyCampaignDiscount(basePoints, input.campaignState).totalCost;
  const member = applyMemberPricing({
    planSlug: input.planSlug,
    baseCost: discountedPoints,
    birthdayToday: input.birthdayToday,
    birthdayUsesLeft: input.birthdayUsesLeft,
    date: input.date,
  });
  return { basePoints, discountedPoints, finalPoints: member.finalCost, member };
}

/**
 * 用量計價的最高可能結算價：以單次上限點數走同一條折扣鏈。
 * 執行前預扣的是預估點數（不是這個上限價，低餘額使用者也能用）；
 * 此值只用來判斷生日特惠次數是否可能在結算時被消耗（實際價高於
 * 預估時才用到生日上限，必須先預約次數）。折扣鏈單調遞增，
 * 實際結算價永遠不會超過此值。
 */
export function calculateTokenHoldPoints(input: {
  settings: TokenPricingSettings;
  campaignState?: ActiveCampaignState;
  planSlug: string;
  birthdayToday: boolean;
  birthdayUsesLeft: number;
  date?: Date;
}): TokenFinalPrice {
  const discountedPoints = applyCampaignDiscount(input.settings.capPoints, input.campaignState).totalCost;
  const member = applyMemberPricing({
    planSlug: input.planSlug,
    baseCost: discountedPoints,
    birthdayToday: input.birthdayToday,
    birthdayUsesLeft: input.birthdayUsesLeft,
    date: input.date,
  });
  return {
    basePoints: input.settings.capPoints,
    discountedPoints,
    finalPoints: member.finalCost,
    member,
  };
}

export function calculateDynamicToolCost(
  tool: ToolDef,
  params: Record<string, unknown> = {},
  fileCount: number = 1,
  isPro: boolean = false,
  campaignState: ActiveCampaignState = { isFreeTrial: false, discountPercent: 0 },
  /** 管理員在 /admin/features 覆寫的單價（照片套版、照片拼貼與壓縮工具用；未傳 = 用登錄價）。 */
  baseCostOverride?: number,
): PricingBreakdown {
  let base = baseCostOverride ?? tool.creditCost;
  const notes: string[] = [];
  const safeCount = Math.max(1, fileCount);

  // 1. AI 畫質修復 / 超清 4K (img-upscale)
  if (tool.id === "img-upscale") {
    const scale = String(params.scale ?? "4k");
    if (scale === "2x") {
      base = 20;
      notes.push("2x 雙倍放大 (20 點/檔)");
    } else if (scale === "4x") {
      base = 35;
      notes.push("4x 四倍放大 (35 點/檔)");
    } else {
      base = 50;
      notes.push("4K 尺寸插值放大 (50 點/檔)");
    }
  }

  // 2. 影片 4K 超高清處理 (vid-4k)
  else if (tool.id === "vid-4k") {
    const res = String(params.resolution ?? "4k");
    if (res === "2k") {
      base = 45;
      notes.push("2K QHD 超高清處理 (45 點/檔)");
    } else {
      base = 75;
      notes.push("4K UHD 極限超高清轉碼 (75 點/檔)");
    }
  }

  // 2b. 影片自動字幕 (vid-subtitles)：固定費率，辨識免費、只收匯出
  else if (tool.id === "vid-subtitles") {
    base = 30;
    notes.push("自動字幕匯出 (30 點/檔，辨識免費)");
  }

  // 2c. 影片畫質提升 (vid-enhance)：插值升頻 + 去噪 + 銳化（非 AI 重建）
  else if (tool.id === "vid-enhance") {
    const res = String(params.resolution ?? "1080p");
    if (res === "4k") {
      base = 90;
      notes.push("4K UHD 插值升頻 (90 點/檔)");
    } else if (res === "2k") {
      base = 60;
      notes.push("2K QHD 插值升頻 (60 點/檔)");
    } else if (res === "original") {
      base = 40;
      notes.push("維持原片尺寸去噪銳化 (40 點/檔)");
    } else {
      base = 40;
      notes.push("1080p Full HD 插值升頻 (40 點/檔)");
    }
  }

  // 3. 影片轉碼 / 壓縮 (vid-convert / vid-compress)
  else if (tool.id === "vid-convert" || tool.id === "vid-compress") {
    const width = Number(params.width ?? 0);
    if (width >= 3840) {
      base = 65;
      notes.push("4K 規格視訊輸出 (65 點/檔)");
    } else if (width >= 1920) {
      base = 40;
      notes.push("1080P Full HD 輸出 (40 點/檔)");
    } else if (width >= 1280) {
      base = 30;
      notes.push("720P HD 輸出 (30 點/檔)");
    } else {
      base = 25;
      notes.push("標準流媒體編碼 (25 點/檔)");
    }
  }

  // 4. PDF 轉圖片 (pdf-to-image)
  else if (tool.id === "pdf-to-image") {
    const scale = Number(params.scale ?? 2);
    if (scale >= 3) {
      base = 25;
      notes.push("3x~4x 印刷級超高清彩繪 (25 點/檔)");
    } else if (scale >= 2) {
      base = 15;
      notes.push("2x 高清逐頁渲染 (15 點/檔)");
    } else {
      base = 10;
      notes.push("標準 1x 預覽 (10 點/檔)");
    }
  }

  // 5. 圖片壓縮與尺寸調整 (img-compress / img-resize / img-convert)
  else if (tool.id === "img-compress" || tool.id === "img-resize" || tool.id === "img-convert") {
    const maxW = Number(params.maxWidth ?? 0);
    const maxH = Number(params.maxHeight ?? 0);
    const dimension = Math.max(maxW, maxH);
    if (dimension >= 3840) {
      base = 16;
      notes.push("4K 超巨幅尺寸導出 (16 點/檔)");
    } else if (dimension >= 1920) {
      base = 12;
      notes.push("2K/1080P 高畫質導出 (12 點/檔)");
    } else {
      base = tool.creditCost;
    }
  }

  // 6. 影片轉 GIF (vid-gif)
  else if (tool.id === "vid-gif") {
    const fps = Number(params.fps ?? 15);
    const dur = Number(params.duration ?? 5);
    if (fps >= 24 || dur >= 15) {
      base = 55;
      notes.push("高影格率/長時長動態 GIF (55 點/檔)");
    } else {
      base = 35;
    }
  }

  // 會員權限倍率計算：PRO 享受原價；一般會員體驗 PRO 工具扣除 5 倍點數 (非 PRO = 5x)
  const isProTool = tool.requiresPro;
  const multiplier = isProTool && !isPro ? 5 : 1;
  const unitCost = base * multiplier;

  if (isProTool && !isPro) {
    notes.push(`PRO 旗艦體驗：${unitCost} 點（升級 PRO 會員僅需 ${base} 點）`);
  }
  let totalCost = unitCost * safeCount;

  // 全站營運活動：全站免費試用 或 限時折扣
  if (campaignState.isFreeTrial) {
    totalCost = 0;
    notes.push("全站功能免費試用活動進行中（0 點優惠）");
  } else if (campaignState.discountPercent > 0 && campaignState.discountPercent < 100) {
    const orig = totalCost;
    totalCost = Math.max(1, Math.round(totalCost * (1 - campaignState.discountPercent / 100)));
    notes.push(`限時全站 ${100 - campaignState.discountPercent} 折活動（原 ${orig} 點 ➔ 現 ${totalCost} 點）`);
  }

  return {
    baseCost: base,
    multiplier,
    unitCost,
    totalCost,
    discountPercent: campaignState.discountPercent,
    isFreeTrial: Boolean(campaignState.isFreeTrial),
    notes,
  };
}
