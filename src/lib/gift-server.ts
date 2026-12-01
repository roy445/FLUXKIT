// 聖誕禮物伺服器端輔助：設定讀取、交易內發放（點數＋限時會員授權）。
// 發放一律在 db.transaction 內完成：領取紀錄、點數、會員授權要嘛全寫入，要嘛全不寫。
import { db } from "@/db";
import { creditWallets, creditTransactions, giftClaims, planGrants, plans } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getSetting } from "@/lib/seed";
import {
  DEFAULT_GIFT_CONFIG,
  GIFT_EVENT_KEY,
  GIFT_SETTING_KEY,
  grantExpiry,
  type GiftChoice,
  type GiftConfig,
  type GiftTier,
} from "@/lib/gift";

/** 交易物件型別：db.transaction 回呼收到的 tx */
export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function getGiftConfig(): Promise<GiftConfig> {
  const raw = (await getSetting(GIFT_SETTING_KEY, null)) as Partial<GiftConfig> | null;
  if (!raw || typeof raw !== "object") return DEFAULT_GIFT_CONFIG;
  return {
    message1: typeof raw.message1 === "string" && raw.message1.trim() ? raw.message1 : DEFAULT_GIFT_CONFIG.message1,
    message2: typeof raw.message2 === "string" && raw.message2.trim() ? raw.message2 : DEFAULT_GIFT_CONFIG.message2,
    isActive: raw.isActive === true,
  };
}

/** 交易內發點數（與 grantCredits 同一語意：餘額＋totalEarned＋流水） */
export async function grantPointsTx(tx: DbTx, userId: string, amount: number, note: string): Promise<number> {
  if (amount <= 0) {
    const rows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
    return rows[0]?.balance ?? 0;
  }
  const walletRows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
  let wallet = walletRows[0];
  if (!wallet) {
    const inserted = await tx.insert(creditWallets).values({ userId, balance: 0 }).returning();
    wallet = inserted[0];
  }
  const newBalance = wallet.balance + amount;
  await tx
    .update(creditWallets)
    .set({ balance: newBalance, totalEarned: wallet.totalEarned + amount, updatedAt: new Date() })
    .where(eq(creditWallets.userId, userId));
  await tx.insert(creditTransactions).values({ userId, type: "grant", amount, balanceAfter: newBalance, note });
  return newBalance;
}

/** 交易內寫入限時會員授權（days = null 為永久） */
export async function grantPlanTx(
  tx: DbTx,
  userId: string,
  planSlug: "professional" | "ultimate",
  planDays: number | null,
  source: string,
): Promise<{ planId: string; expiresAt: Date | null }> {
  const planRows = await tx.select().from(plans).where(eq(plans.slug, planSlug)).limit(1);
  const plan = planRows[0];
  if (!plan) throw new Error(`找不到方案：${planSlug}`);
  const expiresAt = grantExpiry(planDays);
  await tx.insert(planGrants).values({ userId, planId: plan.id, source, expiresAt });
  return { planId: plan.id, expiresAt };
}

/** 交易內發放整份禮物獎勵：點數＋會員授權 */
export async function applyGiftRewardTx(
  tx: DbTx,
  userId: string,
  reward: Pick<GiftTier, "points" | "planSlug" | "planDays" | "label">,
  note: string,
): Promise<{ balance: number; planExpiresAt: Date | null }> {
  const balance = await grantPointsTx(tx, userId, reward.points, note);
  let planExpiresAt: Date | null = null;
  if (reward.planSlug) {
    const g = await grantPlanTx(tx, userId, reward.planSlug, reward.planDays, GIFT_EVENT_KEY);
    planExpiresAt = g.expiresAt;
  }
  return { balance, planExpiresAt };
}

export interface GiftClaimRow {
  id: string;
  userId: string;
  eventKey: string;
  choice: GiftChoice;
  rewardLabel: string;
  pointsAwarded: number;
  planSlug: string | null;
  planDays: number | null;
  createdAt: Date;
}

/**
 * 交易內寫入領取紀錄。uq_gift_claim 唯一索引保證每帳號每活動一次；
 * onConflictDoNothing 讓並發重複領取只成功一次（回傳 null = 已領過）。
 */
export async function insertGiftClaimTx(
  tx: DbTx,
  userId: string,
  choice: GiftChoice,
  reward: Pick<GiftTier, "label" | "points" | "planSlug" | "planDays">,
): Promise<GiftClaimRow | null> {
  const inserted = await tx
    .insert(giftClaims)
    .values({
      userId,
      eventKey: GIFT_EVENT_KEY,
      choice,
      rewardLabel: reward.label,
      pointsAwarded: reward.points,
      planSlug: reward.planSlug,
      planDays: reward.planDays,
    })
    .onConflictDoNothing()
    .returning();
  const row = inserted[0];
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    eventKey: row.eventKey,
    choice: row.choice as GiftChoice,
    rewardLabel: row.rewardLabel,
    pointsAwarded: row.pointsAwarded,
    planSlug: row.planSlug,
    planDays: row.planDays,
    createdAt: row.createdAt,
  };
}
