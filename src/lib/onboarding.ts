// 新手導覽：進度一律由伺服器端從實際紀錄算出，不信任客戶端回報。
// 步驟（管理員在 /admin/features 的 feature_onboarding 設定 steps，預設三步）：
//   upload  = 完成第一個任務（processing_jobs 有一筆 completed）
//   checkin = 簽到一次（daily_checkins 有紀錄）
//   ai_tool = 完成一次 AI 工具任務（completed 的任務其工具 isAi=true）
// 50 點註冊禮早就有了，這裡不另送註冊禮；只有「全部完成」的獎勵 bonusPoints，
// 預設 0 = 不送，管理員改成 > 0 才發，且每人只領一次（bonus_claimed 原子旗標）。
import { db } from "@/db";
import { creditTransactions, creditWallets, dailyCheckins, onboardingProgress, processingJobs } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { getOnboardingSettings } from "@/lib/feature-settings-server";
import { getTool } from "@/lib/tools";

export const ONBOARDING_STEP_LABELS: Record<string, string> = {
  upload: "完成第一個任務",
  checkin: "每日簽到一次",
  ai_tool: "試用一次 AI 工具",
};

export interface OnboardingStepView {
  id: string;
  label: string;
  done: boolean;
}

export interface OnboardingProgressView {
  enabled: boolean;
  steps: OnboardingStepView[];
  allDone: boolean;
  bonusPoints: number;
  bonusClaimed: boolean;
  canClaim: boolean;
}

/** 從實際紀錄算出每一步是否完成，並把結果寫回 onboarding_progress（供後台／其他地方讀）。 */
export async function evaluateOnboarding(userId: string): Promise<OnboardingProgressView> {
  const settings = await getOnboardingSettings();
  const empty: OnboardingProgressView = {
    enabled: settings.enabled,
    steps: [],
    allDone: false,
    bonusPoints: settings.bonusPoints,
    bonusClaimed: false,
    canClaim: false,
  };
  if (!settings.enabled) return empty;

  const [completedJobs, checkinRows, progressRows] = await Promise.all([
    db
      .select({ toolId: processingJobs.toolId })
      .from(processingJobs)
      .where(and(eq(processingJobs.userId, userId), eq(processingJobs.status, "completed")))
      .limit(200),
    db.select({ id: dailyCheckins.id }).from(dailyCheckins).where(eq(dailyCheckins.userId, userId)).limit(1),
    db.select().from(onboardingProgress).where(eq(onboardingProgress.userId, userId)).limit(1),
  ]);

  const done = new Set<string>();
  if (completedJobs.length > 0) done.add("upload");
  if (checkinRows.length > 0) done.add("checkin");
  if (completedJobs.some((j) => getTool(j.toolId)?.isAi)) done.add("ai_tool");

  const completedSteps = settings.steps.filter((s) => done.has(s));
  const allDone = settings.steps.length > 0 && completedSteps.length === settings.steps.length;
  const bonusClaimed = progressRows[0]?.bonusClaimed ?? false;

  // 進度寫回（不存在就建立；bonus_claimed 絕不由這裡改動，只由領取交易改）。
  const existing = progressRows[0]?.completedSteps ?? [];
  if (JSON.stringify([...existing].sort()) !== JSON.stringify([...completedSteps].sort())) {
    await db
      .insert(onboardingProgress)
      .values({ userId, completedSteps, bonusClaimed })
      .onConflictDoUpdate({
        target: onboardingProgress.userId,
        set: { completedSteps, updatedAt: new Date() },
      })
      .catch(() => {});
  }

  return {
    enabled: true,
    steps: settings.steps.map((s) => ({ id: s, label: ONBOARDING_STEP_LABELS[s] ?? s, done: done.has(s) })),
    allDone,
    bonusPoints: settings.bonusPoints,
    bonusClaimed,
    canClaim: allDone && !bonusClaimed && settings.bonusPoints > 0,
  };
}

/** 領取「完成導覽」獎勵：全部步驟完成、bonusPoints > 0、未領過，三者缺一不可。 */
export async function claimOnboardingBonus(
  userId: string,
): Promise<{ ok: boolean; error?: string; points?: number; balance?: number }> {
  const settings = await getOnboardingSettings();
  if (!settings.enabled) return { ok: false, error: "新手導覽目前未開放" };
  if (settings.bonusPoints <= 0) return { ok: false, error: "完成導覽目前沒有額外獎勵" };

  // 先現場驗算步驟（不信任客戶端說的「做完了」）。
  const progress = await evaluateOnboarding(userId);
  if (!progress.allDone) return { ok: false, error: "還有導覽步驟尚未完成" };
  if (progress.bonusClaimed) return { ok: false, error: "導覽獎勵已經領過了" };

  try {
    const result = await db.transaction(async (tx) => {
      // 原子旗標：只有 bonus_claimed 仍為 false 的列才能被改成 true，
      // 並行重複領取只有第一次會成功。
      const updated = await tx
        .update(onboardingProgress)
        .set({ bonusClaimed: true, updatedAt: new Date() })
        .where(and(eq(onboardingProgress.userId, userId), eq(onboardingProgress.bonusClaimed, false)))
        .returning();
      if (!updated.length) return null;

      const walletRows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
      let wallet = walletRows[0];
      if (!wallet) {
        const created = await tx.insert(creditWallets).values({ userId, balance: 0 }).returning();
        wallet = created[0];
      }
      const balance = wallet.balance + settings.bonusPoints;
      await tx
        .update(creditWallets)
        .set({ balance, totalEarned: wallet.totalEarned + settings.bonusPoints, updatedAt: new Date() })
        .where(eq(creditWallets.userId, userId));
      await tx.insert(creditTransactions).values({
        userId,
        type: "grant",
        amount: settings.bonusPoints,
        balanceAfter: balance,
        note: "完成新手導覽獎勵",
      });
      return { points: settings.bonusPoints, balance };
    });
    if (!result) return { ok: false, error: "導覽獎勵已經領過了" };
    return { ok: true, points: result.points, balance: result.balance };
  } catch (e) {
    console.error("[onboarding claim]", e);
    return { ok: false, error: "領取失敗，請稍後再試" };
  }
}
