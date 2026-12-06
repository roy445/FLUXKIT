// 參與功能測試：台北週 key 邊界、每週任務條件評估、每週一次領取規則。
// 只測純邏輯（src/lib/taipei.ts、src/lib/quest-rules.ts），不連資料庫。
//   npx tsx scripts/test-engagement.mts
import { taipeiWeekKey, taipeiWeekRange } from "../src/lib/taipei";
import {
  canClaimQuest,
  computeWeekStats,
  evaluateQuestProgress,
  type WeekStats,
} from "../src/lib/quest-rules";
import type { QuestDefinition } from "../src/lib/feature-settings";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const tools3: QuestDefinition = {
  id: "quest_tools_3", title: "多才多藝", description: "本週使用 3 種不同工具",
  condition: { type: "distinct_tools", count: 3 }, rewardPoints: 20, active: true,
};
const checkin3: QuestDefinition = {
  id: "quest_checkin_3", title: "天天報到", description: "本週簽到 3 天",
  condition: { type: "checkin_days", count: 3 }, rewardPoints: 20, active: true,
};
const jobs5: QuestDefinition = {
  id: "quest_jobs_5", title: "效率達人", description: "本週完成 5 個任務",
  condition: { type: "jobs_completed", count: 5 }, rewardPoints: 30, active: true,
};

console.log("== 台北週 key（ISO 週，週一～週日） ==");
check("2026-12-07 週一 = 2026-W50", taipeiWeekKey(new Date("2026-12-07T00:00:00Z")) === "2026-W50");
check("2026-12-06 週日 = 2026-W49", taipeiWeekKey(new Date("2026-12-06T12:00:00Z")) === "2026-W49");
check("2026-12-13 週日 = 2026-W50", taipeiWeekKey(new Date("2026-12-13T12:00:00Z")) === "2026-W50");
check("2026-12-14 週一 = 2026-W51", taipeiWeekKey(new Date("2026-12-14T00:00:00Z")) === "2026-W51");
check("2026-12-28 週一 = 2026-W53（2026 有 53 週）", taipeiWeekKey(new Date("2026-12-28T00:00:00Z")) === "2026-W53");
check("2027-01-01 週五仍屬 2026-W53", taipeiWeekKey(new Date("2027-01-01T12:00:00Z")) === "2026-W53");
check("2027-01-03 週日仍屬 2026-W53", taipeiWeekKey(new Date("2027-01-03T12:00:00Z")) === "2026-W53");
check("2027-01-04 週一 = 2027-W01", taipeiWeekKey(new Date("2027-01-04T00:00:00Z")) === "2027-W01");
check("2026-01-01 週四 = 2026-W01", taipeiWeekKey(new Date("2026-01-01T12:00:00Z")) === "2026-W01");
// 台北時區邊界：UTC 週日 15:59 = 台北週日 23:59，仍是同一週；UTC 16:00 = 台北週一 00:00，新的一週。
check(
  "UTC 12/6 15:59 = 台北週日 = W49",
  taipeiWeekKey(new Date("2026-12-06T15:59:00Z")) === "2026-W49",
);
check(
  "UTC 12/6 16:00 = 台北週一 00:00 = W50",
  taipeiWeekKey(new Date("2026-12-06T16:00:00Z")) === "2026-W50",
);

console.log("== 台北週範圍 ==");
const w50 = taipeiWeekRange(new Date("2026-12-09T12:00:00Z")); // 週三
check("W50 週一 = 2026-12-07", w50.monday === "2026-12-07", w50.monday);
check("W50 週日 = 2026-12-13", w50.sunday === "2026-12-13", w50.sunday);
check("W50 key = 2026-W50", w50.weekKey === "2026-W50");
check(
  "W50 開始 = 台北週一 00:00（UTC 12/6 16:00）",
  w50.start.toISOString() === "2026-12-06T16:00:00.000Z",
  w50.start.toISOString(),
);
check(
  "W50 結束 = 下週一 00:00（UTC 12/13 16:00）",
  w50.end.toISOString() === "2026-12-13T16:00:00.000Z",
  w50.end.toISOString(),
);
const w49 = taipeiWeekRange(new Date("2026-12-06T12:00:00Z")); // 週日仍屬上週
check("週日 12/6 的週一 = 2026-11-30", w49.monday === "2026-11-30", w49.monday);
check("週日 12/6 的週日 = 2026-12-06", w49.sunday === "2026-12-06", w49.sunday);

console.log("== 本週統計（computeWeekStats） ==");
const week = taipeiWeekRange(new Date("2026-12-09T12:00:00Z")); // W50：台北 12/7–12/13
const jobs = [
  { toolId: "img-upscale", status: "completed", createdAt: new Date("2026-12-07T00:00:00Z") }, // 台北週一早上
  { toolId: "img-upscale", status: "completed", createdAt: new Date("2026-12-08T10:00:00Z") }, // 同工具重複，只算一種
  { toolId: "vid-subtitles", status: "completed", createdAt: new Date("2026-12-09T10:00:00Z") },
  { toolId: "img-repair", status: "failed", createdAt: new Date("2026-12-09T11:00:00Z") }, // 失敗不算完成
  { toolId: "img-ocr", status: "processing", createdAt: new Date("2026-12-09T12:00:00Z") }, // 進行中不算完成
  { toolId: "pdf-ocr", status: "completed", createdAt: new Date("2026-12-06T15:59:00Z") }, // 台北週日 23:59，上週，不算
  { toolId: "img-generate", status: "completed", createdAt: new Date("2026-12-13T15:59:00Z") }, // 台北週日 23:59，本週，算
  { toolId: "img-generate", status: "completed", createdAt: new Date("2026-12-13T16:00:00Z") }, // 台北下週一 00:00，下週，不算
];
const stats = computeWeekStats(jobs, ["2026-12-07", "2026-12-07", "2026-12-09", "2026-12-06", "2026-12-14"], week);
check("不同工具 = 3（upscale、subtitles、generate）", stats.distinctTools === 3, `got ${stats.distinctTools}`);
check("完成任務 = 4（失敗／進行中／跨週不算）", stats.jobsCompleted === 4, `got ${stats.jobsCompleted}`);
check("簽到天數 = 2（同一天重複、跨週不算）", stats.checkinDays === 2, `got ${stats.checkinDays}`);
const emptyStats = computeWeekStats([], [], week);
check(
  "空資料 = 全部 0",
  emptyStats.distinctTools === 0 && emptyStats.checkinDays === 0 && emptyStats.jobsCompleted === 0,
);

console.log("== 任務條件評估 ==");
const full: WeekStats = { distinctTools: 3, checkinDays: 3, jobsCompleted: 5 };
const partial: WeekStats = { distinctTools: 2, checkinDays: 2, jobsCompleted: 4 };
check("3 種工具 → 多才多藝達成", evaluateQuestProgress(tools3, full).done === true);
check("2 種工具 → 多才多藝未達成，current=2", (() => { const p = evaluateQuestProgress(tools3, partial); return !p.done && p.current === 2 && p.target === 3; })());
check("簽到 3 天 → 天天報到達成", evaluateQuestProgress(checkin3, full).done === true);
check("簽到 2 天 → 天天報到未達成", evaluateQuestProgress(checkin3, partial).done === false);
check("完成 5 任務 → 效率達人達成", evaluateQuestProgress(jobs5, full).done === true);
check("完成 4 任務 → 效率達人未達成", evaluateQuestProgress(jobs5, partial).done === false);
check("超標也算達成（5 種工具）", evaluateQuestProgress(tools3, { distinctTools: 5, checkinDays: 0, jobsCompleted: 0 }).done === true);

console.log("== 每週一次領取規則 ==");
const completions = [{ questId: "quest_tools_3", weekKey: "2026-W50" }];
check("沒領過 → 可以領", canClaimQuest([], "quest_tools_3", "2026-W50") === true);
check("同題同週已領 → 不能再領", canClaimQuest(completions, "quest_tools_3", "2026-W50") === false);
check("同題換週 → 可以再領", canClaimQuest(completions, "quest_tools_3", "2026-W51") === true);
check("同週不同題 → 可以領", canClaimQuest(completions, "quest_checkin_3", "2026-W50") === true);

console.log(`\n參與功能：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
