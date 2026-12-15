// 文字 AI 用量計價的伺服器端結算（AI 文案、字幕翻譯、字幕檔翻譯、AI OCR 共用）。
//
// 扣點流程（2026-12-15 修正：不再預扣上限價，低餘額使用者也能用）：
// 1. 執行前預扣「預估點數」E——與 /api/ai/estimate 顯示給使用者的預估
//    同一份估算、同一條折扣鏈（全站活動／會員日／生日特惠），
//    餘額 ≥ E 即可執行（餘額剛好等於預估也能跑），不足回 402 不扣點。
// 2. 成功後以真實用量（或字元估算備援）算實際價 A 結算：
//    A ≤ E 退回差額 E−A；A > E 補扣 min(A−E, 剩餘餘額)，
//    補不滿的差額免除、餘額永不扣成負數，免除金額只記錄在
//    ai_usage（後台查看），使用者帳本只寫實際扣點、不寫免除。
// 3. 失敗全額退回預扣額 E，生日特惠次數一併歸還（與固定價相同）。
// 生日特惠：預約判斷仍看「最高可能結算價」是否會消耗次數
// （實際價可能高於預估、結算時才用到生日上限，必須先預約到次數）；
// 結算時若實際價沒有用到生日特惠，把次數歸還，不白白消耗。
// 使用者帳本只寫點數；token 數與免除差額只進 ai_usage（後台查看）。
import { db } from "@/db";
import { aiUsage } from "@/db/schema";
import { ensureWallet, spendCredits, spendCreditsUpTo, refundCredits, recordCreditNote } from "@/lib/auth";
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
  /** 預扣點數 = 預估點數 E（與使用者看到的預估相同） */
  holdPoints: number;
  /** 執行前預估點數（折扣後）＝預扣額 */
  estimatedPoints: number;
  birthdayUseReserved: boolean;
  /** 生日預約失敗（並行搶光）：結算時不得再假設生日特惠可用 */
  birthdayUnavailable: boolean;
  todayStr: string;
}

/**
 * 準備用量計價：算預估點數 E、視需要預約生日次數、檢查餘額 ≥ E。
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
  const priceEstimate = (birthdayToday: boolean, birthdayUsesLeft: number) =>
    calculateTokenFinalPrice({
      totalTokens: input.estimatedTokens,
      settings,
      campaignState,
      planSlug: user.planSlug,
      birthdayToday,
      birthdayUsesLeft,
    });
  let estimated = priceEstimate(user.isBirthdayToday, user.birthdayUsesLeft);
  // 生日次數預約看最高可能結算價：實際價高於預估時結算可能才用到
  // 生日上限，先預約到次數才不會結算時無次數可用（或白白消耗）。
  const capChain = calculateTokenHoldPoints({
    settings,
    campaignState,
    planSlug: user.planSlug,
    birthdayToday: user.isBirthdayToday,
    birthdayUsesLeft: user.birthdayUsesLeft,
  });
  let birthdayUseReserved = false;
  let birthdayUnavailable = false;
  if (capChain.member.consumesBirthdayUse || estimated.member.consumesBirthdayUse) {
    birthdayUseReserved = await reserveBirthdayDayUse(user.id, todayStr);
    if (!birthdayUseReserved) {
      birthdayUnavailable = true;
      estimated = priceEstimate(false, 0);
    }
  }
  const estimatedPoints = estimated.finalPoints;
  const wallet = await ensureWallet(user.id);
  if (wallet.balance < estimatedPoints) {
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    return {
      ok: false,
      error: `點數不足：${input.label}預估約 ${estimatedPoints} 點，目前餘額 ${wallet.balance} 點，請先補充點數再試（沒有扣點）`,
      balance: wallet.balance,
    };
  }
  return {
    ok: true,
    charge: {
      label: input.label,
      settings,
      campaignState,
      holdPoints: estimatedPoints,
      estimatedPoints,
      birthdayUseReserved,
      birthdayUnavailable,
      todayStr,
    },
  };
}

/** 預扣預估點數 E；失敗（並行搶點數）時歸還生日次數。 */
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
  /** 使用者實際被扣的總點數（預扣 ± 結算差額；免除後可能低於應收價） */
  finalPoints: number;
  /** 依實際用量算出的應收價 A（折扣鏈後、免除前） */
  duePoints: number;
  /** 應收但因餘額不足免除的點數（0 = 全額收齊；只進後台紀錄） */
  shortfallPoints: number;
  balance: number;
  memberNote: string;
}

/**
 * 成功結算：實際價 A = 用量原價 → 活動 → 會員定價，與預扣額 E 多退少補。
 * A ≤ E 退回差額；A > E 原子補扣最多剩餘餘額，補不滿的差額免除
 * （shortfallPoints 回傳給呼叫端寫入 ai_usage 後台紀錄），
 * 餘額永不扣成負數。使用者帳本只寫實際扣點。
 */
export async function settleTokenCharge(input: {
  charge: PreparedTokenCharge;
  user: TokenChargeUser;
  jobId: string;
  usage: TokenUsage;
}): Promise<SettledTokenCharge> {
  const { charge, user } = input;
  const priceActual = (birthdayToday: boolean, birthdayUsesLeft: number) =>
    calculateTokenFinalPrice({
      totalTokens: input.usage.totalTokens,
      settings: charge.settings,
      campaignState: charge.campaignState,
      planSlug: user.planSlug,
      birthdayToday,
      birthdayUsesLeft,
    });
  let priced = priceActual(
    charge.birthdayUseReserved ? true : user.isBirthdayToday,
    charge.birthdayUnavailable
      ? 0
      : charge.birthdayUseReserved
        ? Math.max(1, user.birthdayUsesLeft)
        : user.birthdayUsesLeft,
  );
  if (priced.member.consumesBirthdayUse && !charge.birthdayUseReserved) {
    // 防禦：沒有預約到生日次數就不得在結算時消耗（正常流程預約判斷
    // 已涵蓋最高可能結算價，此分支理論上不會觸發）。
    priced = priceActual(false, 0);
  }
  const duePoints = priced.finalPoints;
  const estimatedPoints = charge.holdPoints;
  let finalPoints: number;
  let shortfallPoints = 0;
  let balance: number;
  if (duePoints < estimatedPoints) {
    const refund = estimatedPoints - duePoints;
    finalPoints = duePoints;
    balance =
      (await refundCredits(
        user.id,
        refund,
        input.jobId,
        `${charge.label}結算：實際 ${finalPoints} 點，退回差額 ${refund} 點`,
      )) ?? (await ensureWallet(user.id)).balance;
  } else if (duePoints === estimatedPoints) {
    finalPoints = duePoints;
    balance = await recordCreditNote(
      user.id,
      input.jobId,
      `${charge.label}結算：實際 ${finalPoints} 點`,
    );
  } else {
    const extraDue = duePoints - estimatedPoints;
    const extra = await spendCreditsUpTo(user.id, extraDue, input.jobId, (charged) =>
      `${charge.label}結算：實際 ${estimatedPoints + charged} 點，補扣差額 ${charged} 點`,
    );
    finalPoints = estimatedPoints + extra.charged;
    shortfallPoints = duePoints - finalPoints;
    balance = extra.balance;
  }
  if (charge.birthdayUseReserved && !priced.member.consumesBirthdayUse) {
    await releaseBirthdayDayUse(user.id, charge.todayStr).catch(() => {});
    charge.birthdayUseReserved = false;
  }
  return { finalPoints, duePoints, shortfallPoints, balance, memberNote: priced.member.note };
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
  /** 結算免除差額（後台查看）：>0 時寫入 error 欄位備註，使用者看不到 */
  shortfallPoints?: number;
  /** 免除備註用：執行前預估點數 E */
  estimatedPoints?: number;
  /** 免除備註用：依實際用量應收點數 A */
  duePoints?: number;
}

/**
 * 寫入 ai_usage（含 token 數，後台查看）。舊資料庫尚未補 token 欄位時
 * 第一次 insert 會失敗，自動退回不寫 token 欄位再試一次，
 * 讓部署順序不影響主流程；用量紀錄失敗永遠不拖垮主流程。
 * 結算差額免除（餘額不足補不滿）記錄在 error 欄位備註，
 * 後台 AI 用量頁看得到，使用者介面與帳本都不顯示免除。
 */
export async function logAiUsage(row: AiUsageRow): Promise<void> {
  const shortfallNote =
    row.shortfallPoints && row.shortfallPoints > 0
      ? `結算差額免除：預估 ${row.estimatedPoints ?? 0} 點、應收 ${row.duePoints ?? row.creditsCharged + row.shortfallPoints} 點，餘額不足僅收 ${row.creditsCharged} 點，免除 ${row.shortfallPoints} 點`
      : null;
  const base = {
    userId: row.userId,
    toolId: row.toolId,
    model: row.model,
    status: row.status,
    latencyMs: row.latencyMs,
    inputBytes: row.inputBytes,
    outputBytes: row.outputBytes,
    creditsCharged: row.creditsCharged,
    error: row.error ?? shortfallNote,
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
