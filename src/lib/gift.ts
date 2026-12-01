// 聖誕禮物活動 + 每日簽到：純邏輯（無 DB、無 React），可單元測試。
// 機率一律用「萬分比」整數（basis points）表示，避免浮點誤差：
// 顯示的 % 與實際抽獎權重共用同一份數字，絕不分開寫兩份。

export const GIFT_EVENT_KEY = "christmas-2026";
export const GIFT_SETTING_KEY = "christmas_gift_event";

export type GiftChoice = "fixed" | "chance";

export interface GiftTier {
  id: string;
  /** 顯示給使用者的獎勵名稱（繁中） */
  label: string;
  /** 贈送點數（0 表示不送點數） */
  points: number;
  /** 贈送會員方案 slug（null 表示不送會員）：professional = PRO，ultimate = ULTIMATE */
  planSlug: "professional" | "ultimate" | null;
  /** 會員天數（null = 永久） */
  planDays: number | null;
  /** 權重（萬分比，全部加總必須 = 10000） */
  weightBp: number;
}

export const TOTAL_WEIGHT_BP = 10000;

/** 固定禮物：人人有獎 */
export const FIXED_GIFT: Omit<GiftTier, "weightBp"> = {
  id: "fixed",
  label: "100 點＋PRO 會員 3 天",
  points: 100,
  planSlug: "professional",
  planDays: 3,
};

/** 拚機率獎池（V4，Wei 2026-12-01 核准）：權重加總 = 10000 */
export const GIFT_CHANCE_TIERS: GiftTier[] = [
  { id: "points-50", label: "50 點", points: 50, planSlug: null, planDays: null, weightBp: 4500 },
  { id: "points-100", label: "100 點", points: 100, planSlug: null, planDays: null, weightBp: 2500 },
  { id: "points-200", label: "200 點", points: 200, planSlug: null, planDays: null, weightBp: 1200 },
  { id: "points-300-pro-7", label: "300 點＋PRO 會員 7 天", points: 300, planSlug: "professional", planDays: 7, weightBp: 800 },
  { id: "pro-30", label: "PRO 會員 30 天", points: 0, planSlug: "professional", planDays: 30, weightBp: 500 },
  { id: "ultimate-7", label: "ULTIMATE 會員 7 天", points: 0, planSlug: "ultimate", planDays: 7, weightBp: 300 },
  { id: "ultimate-30", label: "ULTIMATE 會員 30 天", points: 0, planSlug: "ultimate", planDays: 30, weightBp: 150 },
  { id: "ultimate-90", label: "ULTIMATE 會員 90 天", points: 0, planSlug: "ultimate", planDays: 90, weightBp: 49 },
  { id: "ultimate-permanent", label: "永久 ULTIMATE 會員", points: 0, planSlug: "ultimate", planDays: null, weightBp: 1 },
];

/** 萬分比 → 顯示用百分比（45% / 1.5% / 0.49% / 0.01%），與抽獎權重同一來源 */
export function formatOdds(weightBp: number): string {
  const pct = weightBp / 100;
  const s = pct.toFixed(2).replace(/\.?0+$/, "");
  return `${s}%`;
}

/**
 * 伺服器端抽獎：roll 為 [0, 10000) 的整數（伺服器用 crypto.randomInt 產生）。
 * 邊界：累積權重區間 [start, start + weight) 屬於該獎項。
 */
export function drawChanceTier(roll: number): GiftTier {
  if (!Number.isInteger(roll) || roll < 0 || roll >= TOTAL_WEIGHT_BP) {
    throw new Error("抽獎 roll 必須是 0–9999 的整數");
  }
  let acc = 0;
  for (const tier of GIFT_CHANCE_TIERS) {
    acc += tier.weightBp;
    if (roll < acc) return tier;
  }
  // 權重加總 = 10000 時不會走到這裡；防呆
  throw new Error("獎池權重設定錯誤");
}

/** 會員天數 → 到期日（null = 永久，不設到期日） */
export function grantExpiry(planDays: number | null, now: Date = new Date()): Date | null {
  if (planDays === null) return null;
  return new Date(now.getTime() + planDays * 24 * 60 * 60 * 1000);
}

/** 每日簽到點數（依方案）：免費 10／PRO 20／ULTIMATE 50 */
export const CHECKIN_POINTS: Record<string, number> = {
  free: 10,
  professional: 20,
  ultimate: 50,
};

export function checkinPointsForPlan(planSlug: string): number {
  return CHECKIN_POINTS[planSlug] ?? 10;
}

/** 亞洲／台北時區的今天（YYYY-MM-DD），簽到以此為準，不用 UTC 日期 */
export function taipeiDateString(date: Date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
}

export interface GiftConfig {
  message1: string;
  message2: string;
  /** 後台「發送」開關：true 才對使用者顯示領取入口 */
  isActive: boolean;
}

export const DEFAULT_GIFT_CONFIG: GiftConfig = {
  message1: "聖誕快樂！謝謝你一直陪著 FLUXKIT 走到今天 🎄",
  message2: "今年的聖誕禮物，已經為你準備好了——選一個，把它帶回家吧！",
  isActive: false,
};
