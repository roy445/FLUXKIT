// 會員制：會員日（每月 17 號）、生日禮、ULTIMATE 搶先體驗、AI 優先處理。
// 純邏輯（無 DB、無 React），可單元測試；伺服器端扣點以此為準，
// 前端顯示的折扣價與伺服器共用同一份計算，絕不各寫一份。
import { checkinPointsForPlan, taipeiDateString } from "./gift";

/** 會員日：每月 17 號（亞洲／台北日期） */
export const MEMBER_DAY_OF_MONTH = 17;
/** 生日當天：每項功能上限 10 點（是上限不是定價，不到 10 點的照原價） */
export const BIRTHDAY_DAY_CAP = 10;
/** 生日當天：最多 5 次生日特惠 */
export const BIRTHDAY_DAY_MAX_USES = 5;

/** 會員日工具折扣（% off）：免費 10%／PRO 20%／ULTIMATE 30% */
export const MEMBER_DAY_DISCOUNT_PERCENT: Record<string, number> = {
  free: 10,
  professional: 20,
  ultimate: 30,
};

/** 生日當月領一次的點數：免費 50／PRO 100／ULTIMATE 200 */
export const BIRTHDAY_MONTH_POINTS: Record<string, number> = {
  free: 50,
  professional: 100,
  ultimate: 200,
};

/** AI 優先處理（誠實範圍）：伺服器端 NVIDIA 呼叫的重試次數。
 * 瀏覽器端工具沒有排隊，沒得優先——優先只發生在伺服器端 AI 路徑：
 * ULTIMATE 在 AI 服務忙線（429/503）時重試更多次；其餘方案維持原有 3 次。 */
export const AI_MAX_RETRIES: Record<string, number> = {
  free: 3,
  professional: 3,
  ultimate: 5,
};

/** AI 優先處理：全域速率桶（30 RPM）滿了之後，ULTIMATE 專用的溢出額度。 */
export const AI_PRIORITY_SLOT_RESERVE = 10;

export function aiMaxRetriesForPlan(planSlug: string): number {
  return AI_MAX_RETRIES[planSlug] ?? 3;
}

export function memberDayDiscountForPlan(planSlug: string): number {
  return MEMBER_DAY_DISCOUNT_PERCENT[planSlug] ?? 0;
}

export function birthdayMonthPointsForPlan(planSlug: string): number {
  return BIRTHDAY_MONTH_POINTS[planSlug] ?? 50;
}

/** 亞洲／台北時區的年月日（簽到、會員日、生日全部以此為準，不用 UTC 日期） */
export function taipeiParts(date: Date = new Date()): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day") };
}

export function taipeiYear(date: Date = new Date()): number {
  return taipeiParts(date).y;
}

/** 今天（台北）是不是會員日（每月 17 號） */
export function isMemberDay(date: Date = new Date()): boolean {
  return taipeiParts(date).d === MEMBER_DAY_OF_MONTH;
}

/** 這個月（台北）是不是使用者的生日月 */
export function isBirthdayMonth(birthMonth: number | null | undefined, date: Date = new Date()): boolean {
  if (!birthMonth) return false;
  return taipeiParts(date).m === birthMonth;
}

/** 今天（台北）是不是使用者的生日。
 * 2 月 29 日出生的使用者，在非閏年以 2 月 28 日為生日（否則非閏年永遠沒有生日）。 */
export function isBirthdayToday(
  birthMonth: number | null | undefined,
  birthDay: number | null | undefined,
  date: Date = new Date(),
): boolean {
  if (!birthMonth || !birthDay) return false;
  const t = taipeiParts(date);
  if (t.m === birthMonth && t.d === birthDay) return true;
  if (birthMonth === 2 && birthDay === 29 && t.m === 2 && t.d === 28 && !isLeapYear(t.y)) return true;
  return false;
}

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** 每日簽到點數（含會員日雙倍）：平日 10/20/50，17 號會員日 20/40/100 */
export function checkinPointsToday(
  planSlug: string,
  date: Date = new Date(),
): { points: number; isMemberDay: boolean } {
  const memberDay = isMemberDay(date);
  const base = checkinPointsForPlan(planSlug);
  return { points: memberDay ? base * 2 : base, isMemberDay: memberDay };
}

/** 生日是否還能改：設好之後鎖一年（防每月改生日洗點數）。 */
export function isBirthdayEditable(birthdaySetAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!birthdaySetAt) return true;
  const setAt = birthdaySetAt instanceof Date ? birthdaySetAt : new Date(birthdaySetAt);
  if (Number.isNaN(setAt.getTime())) return true;
  return now.getTime() - setAt.getTime() >= 365 * 24 * 60 * 60 * 1000;
}

export type MemberPricingApplied = "none" | "member-day" | "birthday-day";

export interface MemberPricingInput {
  planSlug: string;
  /** 活動折扣後的原價（calculateDynamicToolCost / calculateAiToolCost 算出的 totalCost） */
  baseCost: number;
  date?: Date;
  /** 今天是不是使用者生日（台北） */
  birthdayToday: boolean;
  /** 生日當天剩餘特惠次數 */
  birthdayUsesLeft: number;
}

export interface MemberPricingResult {
  finalCost: number;
  originalCost: number;
  applied: MemberPricingApplied;
  /** 顯示用說明（繁中），沒有優惠時為空字串 */
  note: string;
  /** 這次結算是否消耗一次生日特惠次數 */
  consumesBirthdayUse: boolean;
}

/**
 * 會員定價（伺服器端與前端顯示共用）：
 * - 生日特惠：生日當天、還有次數、且原價 > 10 點時，整筆工作上限 10 點。
 *   原價 ≤ 10 點的工具不計次（不會為了省 0 點浪費一次生日優惠）。
 * - 會員日折扣：17 號依方案 9/8/7 折，小數無條件捨去（永遠對使用者有利），
 *   原價 ≥ 1 點時最低 1 點；原價 0 點的工具維持 0 點。
 * - 兩者取較低價，絕不疊加。營運活動（全站免費試用）已在 baseCost 為 0 時體現，
 *   此處不再重複處理。
 */
export function applyMemberPricing(input: MemberPricingInput): MemberPricingResult {
  const { planSlug, baseCost } = input;
  const date = input.date ?? new Date();
  const originalCost = Math.max(0, Math.floor(baseCost));

  let birthdayCost = Number.POSITIVE_INFINITY;
  if (input.birthdayToday && input.birthdayUsesLeft > 0 && originalCost > BIRTHDAY_DAY_CAP) {
    birthdayCost = BIRTHDAY_DAY_CAP;
  }

  let memberDayCost = Number.POSITIVE_INFINITY;
  let memberDayOff = 0;
  if (isMemberDay(date) && originalCost > 0) {
    memberDayOff = memberDayDiscountForPlan(planSlug);
    memberDayCost = Math.max(1, Math.floor((originalCost * (100 - memberDayOff)) / 100));
  }

  const finalCost = Math.min(originalCost, birthdayCost, memberDayCost);
  if (finalCost === birthdayCost) {
    return {
      finalCost,
      originalCost,
      applied: "birthday-day",
      note: `🎂 生日特惠：本工作只要 ${finalCost} 點（原價 ${originalCost} 點）`,
      consumesBirthdayUse: true,
    };
  }
  if (finalCost === memberDayCost) {
    return {
      finalCost,
      originalCost,
      applied: "member-day",
      note: `🎉 會員日 ${100 - memberDayOff} 折：本工作只要 ${finalCost} 點（原價 ${originalCost} 點）`,
      consumesBirthdayUse: false,
    };
  }
  return { finalCost: originalCost, originalCost, applied: "none", note: "", consumesBirthdayUse: false };
}

/** 搶先體驗：工具在 earlyAccessUntil 之前只開放 ULTIMATE，到期後對所有人開放。 */
export function isEarlyAccessActive(earlyAccessUntil: string | null | undefined, now: Date = new Date()): boolean {
  if (!earlyAccessUntil) return false;
  const until = new Date(earlyAccessUntil);
  if (Number.isNaN(until.getTime())) return false;
  return now.getTime() < until.getTime();
}

/** 該方案能不能用搶先體驗中的工具（只有 ULTIMATE 可以）。 */
export function canUseEarlyAccessTool(planSlug: string): boolean {
  return planSlug === "ultimate";
}

/** 依台北日期字串（YYYY-MM-DD）判斷是不是會員日：給 banner / 客戶端輕量使用。 */
export function isMemberDayString(taipeiDate: string): boolean {
  return taipeiDate.slice(8, 10) === String(MEMBER_DAY_OF_MONTH).padStart(2, "0");
}

export { taipeiDateString };
