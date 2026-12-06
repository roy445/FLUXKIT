// 每週任務：伺服器端進度查詢與領取（登入後才能呼叫，見 src/app/api/quests/route.ts）。
// 條件一律從 processing_jobs + daily_checkins 現場算，不信任客戶端回報的進度。
// 領取是原子交易：quest_completions 的 (user, quest, week) 唯一索引 + 同一交易內發點，
// 並行重複領取只有第一次會成功。
import { db } from "@/db";
import { creditTransactions, creditWallets, dailyCheckins, processingJobs, questCompletions } from "@/db/schema";
import { and, asc, eq, gte, lt, lte } from "drizzle-orm";
import { getQuestsSettings } from "@/lib/feature-settings-server";
import { type QuestDefinition } from "@/lib/feature-settings";
import { taipeiWeekRange } from "@/lib/taipei";
import { canClaimQuest, computeWeekStats, evaluateQuestProgress, type WeekStats } from "@/lib/quest-rules";

export interface QuestProgressView {
  id: string;
  title: string;
  description: string;
  rewardPoints: number;
  current: number;
  target: number;
  done: boolean;
  claimed: boolean;
  pointsAwarded: number | null;
}

export interface WeekQuestProgress {
  enabled: boolean;
  weekKey: string;
  monday: string;
  sunday: string;
  stats: WeekStats;
  quests: QuestProgressView[];
}

export async function getWeekQuestProgress(userId: string): Promise<WeekQuestProgress> {
  const settings = await getQuestsSettings();
  const week = taipeiWeekRange();
  const empty: WeekQuestProgress = {
    enabled: settings.enabled,
    weekKey: week.weekKey,
    monday: week.monday,
    sunday: week.sunday,
    stats: { distinctTools: 0, checkinDays: 0, jobsCompleted: 0 },
    quests: [],
  };
  if (!settings.enabled) return empty;

  const [jobs, checkins, completions] = await Promise.all([
    db
      .select({ toolId: processingJobs.toolId, status: processingJobs.status, createdAt: processingJobs.createdAt })
      .from(processingJobs)
      .where(
        and(
          eq(processingJobs.userId, userId),
          gte(processingJobs.createdAt, week.start),
          lt(processingJobs.createdAt, week.end),
        ),
      ),
    db
      .select({ checkinDate: dailyCheckins.checkinDate })
      .from(dailyCheckins)
      .where(and(eq(dailyCheckins.userId, userId), gte(dailyCheckins.checkinDate, week.monday), lte(dailyCheckins.checkinDate, week.sunday)))
      .orderBy(asc(dailyCheckins.checkinDate)),
    db
      .select()
      .from(questCompletions)
      .where(and(eq(questCompletions.userId, userId), eq(questCompletions.weekKey, week.weekKey))),
  ]);
  const stats = computeWeekStats(jobs, checkins.map((c) => c.checkinDate), week);
  const quests: QuestProgressView[] = settings.quests
    .filter((q) => q.active)
    .map((q) => {
      const p = evaluateQuestProgress(q, stats);
      const claimed = completions.find((c) => c.questId === q.id);
      return {
        id: q.id,
        title: q.title,
        description: q.description,
        rewardPoints: q.rewardPoints,
        current: p.current,
        target: p.target,
        done: p.done,
        claimed: Boolean(claimed),
        pointsAwarded: claimed?.pointsAwarded ?? null,
      };
    });
  return { ...empty, stats, quests };
}

/** 領取每週任務獎勵。回傳 ok 或失敗原因；點數只在條件達成且未領過時發放。 */
export async function claimQuest(
  userId: string,
  questId: string,
): Promise<{ ok: boolean; error?: string; points?: number; balance?: number }> {
  const settings = await getQuestsSettings();
  if (!settings.enabled) return { ok: false, error: "每週任務目前未開放" };
  const quest: QuestDefinition | undefined = settings.quests.find((q) => q.id === questId && q.active);
  if (!quest) return { ok: false, error: "查無此任務" };

  try {
    const result = await db.transaction(async (tx) => {
      const week = taipeiWeekRange();
      const [jobs, checkins, existing] = await Promise.all([
        tx
          .select({ toolId: processingJobs.toolId, status: processingJobs.status, createdAt: processingJobs.createdAt })
          .from(processingJobs)
          .where(
            and(
              eq(processingJobs.userId, userId),
              gte(processingJobs.createdAt, week.start),
              lt(processingJobs.createdAt, week.end),
            ),
          ),
        tx
          .select({ checkinDate: dailyCheckins.checkinDate })
          .from(dailyCheckins)
          .where(and(eq(dailyCheckins.userId, userId), gte(dailyCheckins.checkinDate, week.monday), lte(dailyCheckins.checkinDate, week.sunday))),
        tx
          .select()
          .from(questCompletions)
          .where(
            and(
              eq(questCompletions.userId, userId),
              eq(questCompletions.questId, questId),
              eq(questCompletions.weekKey, week.weekKey),
            ),
          )
          .limit(1),
      ]);
      if (!canClaimQuest(existing, questId, week.weekKey)) return null; // 本週已領過
      const stats = computeWeekStats(jobs, checkins.map((c) => c.checkinDate), week);
      const progress = evaluateQuestProgress(quest, stats);
      if (!progress.done) return { notDone: true } as const;

      // 先插領取紀錄：唯一索引擋下並行重複領取，衝突時整個交易失敗、不發點。
      await tx.insert(questCompletions).values({
        userId,
        questId,
        weekKey: week.weekKey,
        pointsAwarded: quest.rewardPoints,
      });
      let balance: number | undefined;
      if (quest.rewardPoints > 0) {
        const walletRows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
        let wallet = walletRows[0];
        if (!wallet) {
          const created = await tx.insert(creditWallets).values({ userId, balance: 0 }).returning();
          wallet = created[0];
        }
        balance = wallet.balance + quest.rewardPoints;
        await tx
          .update(creditWallets)
          .set({ balance, totalEarned: wallet.totalEarned + quest.rewardPoints, updatedAt: new Date() })
          .where(eq(creditWallets.userId, userId));
        await tx.insert(creditTransactions).values({
          userId,
          type: "grant",
          amount: quest.rewardPoints,
          balanceAfter: balance,
          note: `每週任務獎勵：${quest.title}`,
        });
      } else {
        const walletRows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
        balance = walletRows[0]?.balance ?? 0;
      }
      return { points: quest.rewardPoints, balance };
    });
    if (result === null) return { ok: false, error: "本週已領過這個任務獎勵" };
    if (result && "notDone" in result) return { ok: false, error: "任務條件尚未達成" };
    return { ok: true, points: result.points, balance: result.balance };
  } catch (e) {
    console.error("[quests claim]", e);
    return { ok: false, error: "領取失敗，請稍後再試" };
  }
}
