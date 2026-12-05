// 活動排程測試：狀態解析、台北時間轉換、payload 驗證、主題解析順序、
// 禮物／兌換窗口規則（純邏輯，不需資料庫）
//   npx tsx scripts/test-scheduler.mts
import {
  activeOfType,
  activeSchedules,
  formatTaipei,
  hasGiftSchedules,
  hasRedeemSchedules,
  isRedeemWindowOpen,
  isGiftWindowOpen,
  isScheduleActive,
  parseSchedulePayload,
  resolveScheduledTheme,
  resolveThemeWithSchedule,
  scheduleStatus,
  scheduledAnnouncementIds,
  scheduledFeaturedRedeem,
  taipeiWallToDate,
  toTaipeiInputValue,
  type ScheduleRow,
} from "../src/lib/schedules";
import { autoFestivalTheme } from "../src/lib/festival";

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

function row(partial: Partial<ScheduleRow> & { type: ScheduleRow["type"] }): ScheduleRow {
  return {
    id: partial.id ?? "s1",
    type: partial.type,
    title: partial.title ?? "測試排程",
    payload: partial.payload ?? {},
    startAt: partial.startAt ?? new Date("2026-12-20T00:00:00Z"),
    endAt: partial.endAt ?? new Date("2026-12-26T16:00:00Z"),
    isEnabled: partial.isEnabled ?? true,
    createdAt: partial.createdAt ?? new Date("2026-12-01T00:00:00Z"),
    updatedAt: partial.updatedAt ?? new Date("2026-12-01T00:00:00Z"),
  };
}

const NOW = new Date("2026-12-22T12:00:00Z"); // 2026-12-22 20:00 台北

console.log("== 台北時間轉換 ==");
check("台北 12/24 10:00 = UTC 12/24 02:00", (() => {
  const d = taipeiWallToDate("2026-12-24T10:00");
  return d !== null && d.toISOString() === "2026-12-24T02:00:00.000Z";
})());
check("台北 12/24 00:30 = UTC 前一天 16:30", (() => {
  const d = taipeiWallToDate("2026-12-24T00:30");
  return d !== null && d.toISOString() === "2026-12-23T16:30:00.000Z";
})());
check("格式錯誤回傳 null", taipeiWallToDate("2026/12/24 10:00") === null);
check("不存在的日期回傳 null（2/30）", taipeiWallToDate("2026-02-30T10:00") === null);
check("UTC 轉回台北輸入值", toTaipeiInputValue(new Date("2026-12-24T02:00:00Z")) === "2026-12-24T10:00");
check("台北顯示格式", formatTaipei(new Date("2026-12-24T02:00:00Z")).includes("2026/12/24"));

console.log("== 狀態解析 ==");
check("窗口內 = active", scheduleStatus(row({ type: "banner" }), NOW) === "active");
check("開始前 = upcoming", scheduleStatus(row({ type: "banner", startAt: new Date("2026-12-25T00:00:00Z") }), NOW) === "upcoming");
check("結束後 = ended", scheduleStatus(row({ type: "banner", endAt: new Date("2026-12-20T00:00:00Z") }), NOW) === "ended");
check("停用優先於時間", scheduleStatus(row({ type: "banner", isEnabled: false }), NOW) === "disabled");
check("結束當下那一刻仍算進行中", isScheduleActive(row({ type: "banner", endAt: NOW }), NOW));
check("開始當下那一刻算進行中", isScheduleActive(row({ type: "banner", startAt: NOW }), NOW));
check("activeSchedules 只挑進行中的", (() => {
  const rows = [
    row({ id: "a", type: "banner" }),
    row({ id: "b", type: "theme", startAt: new Date("2026-12-25T00:00:00Z") }),
    row({ id: "c", type: "gift", isEnabled: false }),
  ];
  const actives = activeSchedules(rows, NOW);
  return actives.length === 1 && actives[0].id === "a";
})());
check("activeOfType 按類型過濾", activeOfType([
  row({ id: "a", type: "banner" }),
  row({ id: "b", type: "theme" }),
], "theme", NOW).length === 1);

console.log("== payload 驗證 ==");
check("主題 payload 合法", (() => {
  const p = parseSchedulePayload("theme", { themeKey: "halloween" });
  return p !== null && "themeKey" in p && p.themeKey === "halloween";
})());
check("未知主題拒絕", parseSchedulePayload("theme", { themeKey: "nope" }) === null);
check("橫幅文字必填", parseSchedulePayload("banner", { text: "  " }) === null);
check("橫幅文字過長拒絕", parseSchedulePayload("banner", { text: "x".repeat(201) }) === null);
check("橫幅外部連結拒絕（只准站內）", (() => {
  const p = parseSchedulePayload("banner", { text: "hi", actionHref: "https://evil.example" });
  return p !== null && p.actionHref === undefined;
})());
check("橫幅站內連結保留", (() => {
  const p = parseSchedulePayload("banner", { text: "hi", actionHref: "/pricing" });
  return p !== null && "actionHref" in p && p.actionHref === "/pricing";
})());
check("禮物不需要 payload", parseSchedulePayload("gift", {}) !== null);
check("兌換缺少 codeId 拒絕", parseSchedulePayload("redeem", {}) === null);
check("兌換 featured 預設 false", (() => {
  const p = parseSchedulePayload("redeem", { codeId: "abc" });
  return p !== null && "featured" in p && p.featured === false;
})());
check("公告缺少 id 拒絕", parseSchedulePayload("announcement", {}) === null);

console.log("== 主題排程解析 ==");
check("沒有主題排程回傳 null", resolveScheduledTheme([row({ type: "banner" })], NOW) === null);
check("進行中的主題排程生效", resolveScheduledTheme([
  row({ type: "theme", payload: { themeKey: "black_friday" } }),
], NOW) === "black_friday");
check("多個同時進行中：最晚開始的贏", resolveScheduledTheme([
  row({ id: "a", type: "theme", payload: { themeKey: "halloween" }, startAt: new Date("2026-12-20T00:00:00Z") }),
  row({ id: "b", type: "theme", payload: { themeKey: "double_11" }, startAt: new Date("2026-12-22T00:00:00Z") }),
], NOW) === "double_11");
check("已結束的主題排程不生效", resolveScheduledTheme([
  row({ type: "theme", payload: { themeKey: "halloween" }, endAt: new Date("2026-12-21T00:00:00Z") }),
], NOW) === null);
check("壞 payload 的主題排程不生效", resolveScheduledTheme([
  row({ type: "theme", payload: { themeKey: "nope" } }),
], NOW) === null);

console.log("== 主題解析總順序 ==");
check("手動指定贏排程", resolveThemeWithSchedule("halloween", "christmas", "default") === "halloween");
check("手動 default 不算指定，排程贏", resolveThemeWithSchedule("default", "christmas", "default") === "christmas");
check("沒有手動與排程時跟自動排程", resolveThemeWithSchedule(null, null, "christmas") === "christmas");
check("全部沒有時是預設", resolveThemeWithSchedule(null, null, "default") === "default");
check("自動排程本身不變（12/22 是聖誕窗口）", autoFestivalTheme(new Date(2026, 11, 22)) === "christmas");

console.log("== 禮物窗口 ==");
check("沒有禮物排程 = 沒有排程控制", hasGiftSchedules([row({ type: "banner" })]) === false);
check("有禮物排程 = 排程控制", hasGiftSchedules([row({ type: "gift" })]) === true);
check("停用的禮物排程不算控制", hasGiftSchedules([row({ type: "gift", isEnabled: false })]) === false);
check("禮物窗口進行中", isGiftWindowOpen([row({ type: "gift" })], NOW));
check("禮物窗口未開始不開", !isGiftWindowOpen([
  row({ type: "gift", startAt: new Date("2026-12-25T00:00:00Z") }),
], NOW));

console.log("== 兌換窗口 ==");
const redeemRows = [
  row({ id: "r1", type: "redeem", payload: { codeId: "code-1", featured: true } }),
  row({ id: "r2", type: "redeem", payload: { codeId: "code-2" }, startAt: new Date("2026-12-25T00:00:00Z") }),
];
check("有排程的代碼偵測得到", hasRedeemSchedules(redeemRows, "code-1"));
check("沒有排程的代碼偵測不到", !hasRedeemSchedules(redeemRows, "code-9"));
check("窗口內的代碼可兌換", isRedeemWindowOpen(redeemRows, "code-1", NOW));
check("窗口外的代碼不可兌換", !isRedeemWindowOpen(redeemRows, "code-2", NOW));
check("橫幅代碼取進行中且 featured 的", (() => {
  const f = scheduledFeaturedRedeem(redeemRows, NOW);
  return f !== null && f.codeId === "code-1";
})());
check("沒有 featured 排程回傳 null", scheduledFeaturedRedeem([
  row({ type: "redeem", payload: { codeId: "code-1" } }),
], NOW) === null);

console.log("== 公告排程 ==");
check("進行中的公告 id 列得出（去重）", (() => {
  const ids = scheduledAnnouncementIds([
    row({ id: "a", type: "announcement", payload: { announcementId: "ann-1" } }),
    row({ id: "b", type: "announcement", payload: { announcementId: "ann-1" } }),
    row({ id: "c", type: "announcement", payload: { announcementId: "ann-2" }, startAt: new Date("2026-12-25T00:00:00Z") }),
  ], NOW);
  return ids.length === 1 && ids[0] === "ann-1";
})());

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
