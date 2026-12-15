// 文字 AI 用量計價的伺服器端結算（AI 文案、字幕翻譯、字幕檔翻譯、AI OCR 共用）。
//
// 扣點流程（與固定價工具同一套「先扣、失敗退款」原子模式）：
// 1. 執行前以「單次上限走完折扣鏈」的最高可能結算價預扣（hold），
//    餘額不足就不執行——實際價因此永遠不會超過預扣額，不會扣成負數，
//    也不會出現「做完了才發現點數不夠」的情況。並行請求各自預扣，
//    免費 API 額度不會被平行請求繞過餘額檢查吃掉。
// 2. 成功後以真實用量（或字元估算備援）算實際價，退回預扣差額；
//    差額為 0 時寫一筆 0 點帳本備註，讓帳本看得到實際扣點。
// 3. 失敗全額退回預扣額，生日特惠次數一併歸還（與固定價相同）。
// 生日特惠：預扣時先原子預約一次；結算時若實際價沒有用到生日特惠
// （原價未超過生日上限、或會員日價更低），把次數歸還，不白白消耗。
// 使用者帳本只寫點數；token 數只進 ai_usage（後台查看）。
import { db } from "@/db";
import { aiUsage } from "@/db/schema";
import { ensureWallet, spendCredits, refundCredits, recordCreditNote } from "@/lib/auth";
import { reserveBirthdayDayUse, releaseBirthdayDayUse } from "@/lib/birthday";
import { taipeiDateString } from "@/lib/gift";
import {
  calculateTokenFinalPrice,
  calculateTokenHoldPoints,
  type ActiveCampaignState,
} from "@/lib/pricing";
import { tokenPricePoints, type TokenPricingSettings, type TokenUsage } from "@/lib/token-pricing";

export interface TokenChargeUser {
  id: string;
  planSlug: string;
  isBirthdayToday: boolean;
  birthdayUsesLeft: number;
}

export interface PreparedTokenCharge {
  label: string;
  settings: TokenPricingSettings;
  campaignState: ActiveCampaignState;
  /** 預扣點數（最高可能結算價） */
  holdPoints: number;
  /** 執行前預估點數（折扣後，僅供顯示與帳本說明） */
  estimatedPoints: number;
  birthdayUseReserved: boolean;
  /** 生日預約失敗（並行搶光）：結算時不得再假設生日特惠可用 */
  birthdayUnavailable: boolean;
  todayStr: string;
}

/**
 * 準備用量計價：算預扣額、預約生日次數、檢查餘額。
 * 餘額不足回 ok:false（呼叫端回 402），生日次數已歸還。
 */
export async function prepareTokenCharge(input: {
  user: TokenChargeUser;
  label: string;
  settings: TokenPricingSettings;
  campaignState: ActiveCampaignState;
  estimatedTokens: number;
}): Promise<
  | { ok: true; charge: PreparedTokenCharge }
  | { ok: false; error: string; balance: number }
> {
  const { user, settings, campaignState } = input;
  const todayStr = taipeiDateString();
  let hold = calculateTokenHoldPoints({
    settings,
    campaignState,
    planSlug: user.planSlug,
    birthdayToday: user.isBirthdayToday,
    birthdayUsesLeft: user.birthdayUsesLeft,
  });
  let birthdayUseReserved = false;
  let birthdayUnavailable = false;
  if (hold.member.consumesBirthdayUse) {
    birthdayUseReserved = await reserveBirthdayDayUse(user.id, todayStr);
    if (!birthdayUseReserved) {
      birthdayUnavailable = true;
      hold = calculateTokenHoldPoints({
        settings,
        campaignState,
        planSlug: user.planSlug,
        birthdayToday: false,
        birthdayUsesLeft: 0,
      });
    }
  }
  const estimated = calculateTokenFinalPrice({
    totalTokens: input.estimatedTokens,
    settings,
    campaignState,
    planSlug: user.planSlug,
    birthdayToday: birthdayUseReserved ? true : user.isBirthdayToday,
    birthdayUsesLeft: birthdayUnavailable ? 0 : birthdayUseReserved ? Math.max(1, user.birthdayUsesLeft) : user.birthdayUsesLeft,
  });
  const wallet = await ensureWallet(user.id);
  if (wallet.balance < hold.finalPoints) {
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    return {
      ok: false,
      error: `點數不足：${input.label}依實際用量計算，目前餘額 ${wallet.balance} 點，請先補充點數再試（沒有扣點）`,
      balance: wallet.balance,
    };
  }
  return {
    ok: true,
    charge: {
      label: input.label,
      settings,
      campaignState,
      holdPoints: hold.finalPoints,
      estimatedPoints: estimated.finalPoints,
      birthdayUseReserved,
      birthdayUnavailable,
      todayStr,
    },
  };
}

/** 預扣最高可能結算價；失敗（並行搶點數）時歸還生日次數。 */
export async function spendTokenHold(
  charge: PreparedTokenCharge,
  userId: string,
  jobId: string,
): Promise<{ ok: boolean; balance: number }> {
  const spent = await spendCredits(
    userId,
    charge.holdPoints,
    jobId,
    `使用${charge.label}（預估約 ${charge.estimatedPoints} 點，依實際用量計算）`,
  );
  if (!spent.ok && charge.birthdayUseReserved) {
    await releaseBirthdayDayUse(userId, charge.todayStr).catch(() => {});
    charge.birthdayUseReserved = false;
  }
  return spent;
}

export interface SettledTokenCharge {
  finalPoints: number;
  balance: number;
  memberNote: string;
}

/**
 * 成功結算：實際價 = 用量原價 → 活動 → 會員定價，退回預扣差額。
 * 實際價以預扣額為天花板夾限（折扣鏈單調，理論上不會觸發；
 * 純粹防設定在執行途中被改動時超扣）。
 */
export async function settleTokenCharge(input: {
  charge: PreparedTokenCharge;
  user: TokenChargeUser;
  jobId: string;
  usage: TokenUsage;
}): Promise<SettledTokenCharge> {
  const { charge, user } = input;
  const priced = calculateTokenFinalPrice({
    totalTokens: input.usage.totalTokens,
    settings: charge.settings,
    campaignState: charge.campaignState,
    planSlug: user.planSlug,
    birthdayToday: charge.birthdayUseReserved ? true : user.isBirthdayToday,
    birthdayUsesLeft: charge.birthdayUnavailable
      ? 0
      : charge.birthdayUseReserved
        ? Math.max(1, user.birthdayUsesLeft)
        : user.birthdayUsesLeft,
  });
  const finalPoints = Math.min(priced.finalPoints, charge.holdPoints);
  const diff = charge.holdPoints - finalPoints;
  let balance: number;
  if (diff > 0) {
    balance =
      (await refundCredits(
        user.id,
        diff,
        input.jobId,
        `${charge.label}結算：實際 ${finalPoints} 點，退回差額 ${diff} 點`,
      )) ?? (await ensureWallet(user.id)).balance;
  } else {
    balance = await recordCreditNote(
      user.id,
      input.jobId,
      `${charge.label}結算：實際 ${finalPoints} 點`,
    );
  }
  if (charge.birthdayUseReserved && !priced.member.consumesBirthdayUse) {
    await releaseBirthdayDayUse(user.id, charge.todayStr).catch(() => {});
    charge.birthdayUseReserved = false;
  }
  return { finalPoints, balance, memberNote: priced.member.note };
}

/** 失敗全額退款並歸還生日次數（呼叫端負責任務狀態原子轉移，確保只退一次）。 */
export async function failTokenCharge(input: {
  charge: PreparedTokenCharge;
  userId: string;
  jobId: string;
}): Promise<void> {
  await refundCredits(input.userId, input.charge.holdPoints, input.jobId, `${input.charge.label}失敗退款`);
  if (input.charge.birthdayUseReserved) {
    await releaseBirthdayDayUse(input.userId, input.charge.todayStr).catch(() => {});
    input.charge.birthdayUseReserved = false;
  }
}

/** 歸還尚未扣點就中止的生日預約（例如金鑰未設定時在扣點前返回）。 */
export async function releaseTokenChargeReservation(
  charge: PreparedTokenCharge,
  userId: string,
): Promise<void> {
  if (charge.birthdayUseReserved) {
    await releaseBirthdayDayUse(userId, charge.todayStr).catch(() => {});
    charge.birthdayUseReserved = false;
  }
}

export interface AiUsageRow {
  userId: string | null;
  toolId: string;
  model: string;
  status: string;
  latencyMs: number;
  inputBytes: number;
  outputBytes: number;
  creditsCharged: number;
  error?: string | null;
  usage?: TokenUsage | null;
}

/**
 * 寫入 ai_usage（含 token 數，後台查看）。舊資料庫尚未補 token 欄位時
 * 第一次 insert 會失敗，自動退回不寫 token 欄位再試一次，
 * 讓部署順序不影響主流程；用量紀錄失敗永遠不拖垮主流程。
 */
export async function logAiUsage(row: AiUsageRow): Promise<void> {
  const base = {
    userId: row.userId,
    toolId: row.toolId,
    model: row.model,
    status: row.status,
    latencyMs: row.latencyMs,
    inputBytes: row.inputBytes,
    outputBytes: row.outputBytes,
    creditsCharged: row.creditsCharged,
    error: row.error ?? null,
  };
  try {
    await db.insert(aiUsage).values({
      ...base,
      promptTokens: row.usage?.promptTokens ?? 0,
      completionTokens: row.usage?.completionTokens ?? 0,
      totalTokens: row.usage?.totalTokens ?? 0,
      usageEstimated: row.usage?.estimated ?? false,
    });
  } catch {
    try {
      await db.insert(aiUsage).values(base);
    } catch {
      // 用量紀錄失敗不應拖垮主流程
    }
  }
}

/** 預估點數（未折扣）：給路由組裝回應或測試用。 */
export function estimatedTokenPoints(estimatedTokens: number, settings: TokenPricingSettings): number {
  return tokenPricePoints(estimatedTokens, settings);
}
