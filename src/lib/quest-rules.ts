// 每週任務的純邏輯（無 DB、無 React），可單元測試。
// 條件型別與管理員設定（src/lib/feature-settings.ts 的 QuestDefinition）一致，
// 這裡只用 import type，執行期不載入 DB。
import type { QuestDefinition } from "./feature-settings";

export interface WeekStats {
  /** 本週完成任務用過的不同工具數 */
  distinctTools: number;
  /** 本週簽到的天數 */
  checkinDays: number;
  /** 本週完成的任務數 */
  jobsCompleted: number;
}

export interface QuestProgress {
  current: number;
  target: number;
  done: boolean;
}

/** 依條件型別從本週統計取對應數字；未達標也不謊報完成。 */
export function evaluateQuestProgress(quest: QuestDefinition, stats: WeekStats): QuestProgress {
  const current =
    quest.condition.type === "distinct_tools"
      ? stats.distinctTools
      : quest.condition.type === "checkin_days"
        ? stats.checkinDays
        : stats.jobsCompleted;
  return { current, target: quest.condition.count, done: current >= quest.condition.count };
}

export interface WeekJobRow {
  toolId: string;
  status: string;
  createdAt: Date;
}

/**
 * 從原始列算出本週統計（純函式，方便測試）。
 * - 任務：createdAt 落在 [weekStart, weekEnd) 且 status = "completed" 才算；
 *   失敗／取消／處理中的不算完成。
 * - 簽到：checkinDate（台北 YYYY-MM-DD 字串）落在 [monday, sunday] 內的天數，
 *   同一天重複列只算一天。
 */
export function computeWeekStats(
  jobs: WeekJobRow[],
  checkinDates: string[],
  week: { start: Date; end: Date; monday: string; sunday: string },
): WeekStats {
  const doneJobs = jobs.filter(
    (j) => j.status === "completed" && j.createdAt >= week.start && j.createdAt < week.end,
  );
  const distinctTools = new Set(doneJobs.map((j) => j.toolId)).size;
  const days = new Set(checkinDates.filter((d) => d >= week.monday && d <= week.sunday));
  return { distinctTools, checkinDays: days.size, jobsCompleted: doneJobs.length };
}

/**
 * 每週一次領取規則：同一 quest 在同一 weekKey 只能領一次。
 * completions 是該使用者已有的領取紀錄（questId + weekKey）。
 * 換週後 weekKey 不同，同一 quest 可以再領——這是預期行為。
 */
export function canClaimQuest(
  completions: { questId: string; weekKey: string }[],
  questId: string,
  weekKey: string,
): boolean {
  return !completions.some((c) => c.questId === questId && c.weekKey === weekKey);
}
