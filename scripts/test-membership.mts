// 會員制測試：會員日、生日禮、定價、搶先體驗、AI 優先（純邏輯，不需資料庫）
//   npx tsx scripts/test-membership.mts
import {
  MEMBER_DAY_OF_MONTH,
  BIRTHDAY_DAY_CAP,
  BIRTHDAY_DAY_MAX_USES,
  applyMemberPricing,
  aiMaxRetriesForPlan,
  birthdayMonthPointsForPlan,
  canUseEarlyAccessTool,
  checkinPointsToday,
  isBirthdayMonth,
  isBirthdayToday,
  isBirthdayEditable,
  isEarlyAccessActive,
  isMemberDay,
  memberDayDiscountForPlan,
  taipeiParts,
} from "../src/lib/membership";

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

// 台北時間：用明確的 UTC 時間構造（2026-12-17 00:30 UTC = 台北 12-17 08:30）
const utc = (iso: string) => new Date(iso);

console.log("== 會員日（每月 17 號，台北日期） ==");
check("會員日是 17 號", MEMBER_DAY_OF_MONTH === 17);
check("台北 12/17 是會員日", isMemberDay(utc("2026-12-16T16:30:00Z")), "12/16 16:30 UTC = 台北 12/17 00:30");
check("台北 12/16 不是會員日", !isMemberDay(utc("2026-12-16T15:30:00Z")), "12/16 15:30 UTC = 台北 12/16 23:30");
check("台北 12/18 不是會員日", !isMemberDay(utc("2026-12-17T16:30:00Z")));
check("台北 1/17 是會員日", isMemberDay(utc("2027-01-16T16:30:00Z")));
check("taipeiParts 拆出台北年月日", (() => { const p = taipeiParts(utc("2026-12-16T16:30:00Z")); return p.y === 2026 && p.m === 12 && p.d === 17; })());

console.log("== 簽到雙倍（17 號） ==");
check("平日免費簽到 10 點", checkinPointsToday("free", utc("2026-12-16T15:30:00Z")).points === 10);
check("會員日免費簽到 20 點", checkinPointsToday("free", utc("2026-12-16T16:30:00Z")).points === 20);
check("會員日 PRO 簽到 40 點", checkinPointsToday("professional", utc("2026-12-16T16:30:00Z")).points === 40);
check("會員日 ULTIMATE 簽到 100 點", checkinPointsToday("ultimate", utc("2026-12-16T16:30:00Z")).points === 100);
check("會員日旗標正確", checkinPointsToday("free", utc("2026-12-16T16:30:00Z")).isMemberDay === true);
check("平日旗標為 false", checkinPointsToday("free", utc("2026-12-16T15:30:00Z")).isMemberDay === false);

console.log("== 會員日折扣（9/8/7 折，小數捨去） ==");
check("免費 10% off", memberDayDiscountForPlan("free") === 10);
check("PRO 20% off", memberDayDiscountForPlan("professional") === 20);
check("ULTIMATE 30% off", memberDayDiscountForPlan("ultimate") === 30);
const md = (cost: number, plan: string) =>
  applyMemberPricing({ planSlug: plan, baseCost: cost, date: utc("2026-12-16T16:30:00Z"), birthdayToday: false, birthdayUsesLeft: 0 });
check("40 點 PRO 會員日 = 32 點", md(40, "professional").finalCost === 32);
check("35 點 ULTIMATE 會員日 = 24 點（24.5 捨去）", md(35, "ultimate").finalCost === 24, `實際 ${md(35, "ultimate").finalCost}`);
check("45 點免費會員日 = 40 點（40.5 捨去）", md(45, "free").finalCost === 40);
check("99 點 PRO 會員日 = 79 點（79.2 捨去）", md(99, "professional").finalCost === 79);
check("1 點不會變 0 點", md(1, "ultimate").finalCost === 1);
check("0 點維持 0 點", md(0, "ultimate").finalCost === 0);
check("平日沒有折扣", applyMemberPricing({ planSlug: "ultimate", baseCost: 40, date: utc("2026-12-16T15:30:00Z"), birthdayToday: false, birthdayUsesLeft: 0 }).applied === "none");
check("會員日備註寫折扣", md(40, "professional").note.includes("會員日"));

console.log("== 生日當天（上限 10 點、最多 5 次） ==");
check("生日上限是 10 點", BIRTHDAY_DAY_CAP === 10);
check("生日最多 5 次", BIRTHDAY_DAY_MAX_USES === 5);
const bd = (cost: number, usesLeft: number, date = utc("2026-06-09T16:30:00Z")) =>
  applyMemberPricing({ planSlug: "free", baseCost: cost, date, birthdayToday: true, birthdayUsesLeft: usesLeft });
check("100 點工具生日當天 = 10 點", bd(100, 5).finalCost === 10);
check("生日特惠會消耗一次次數", bd(100, 5).consumesBirthdayUse === true);
check("12 點工具生日當天 = 10 點", bd(12, 5).finalCost === 10);
check("10 點工具不計次（省不到）", bd(10, 5).consumesBirthdayUse === false && bd(10, 5).finalCost === 10);
check("5 點工具照原價、不計次", bd(5, 5).finalCost === 5 && bd(5, 5).consumesBirthdayUse === false);
check("次數用完恢復原價", bd(100, 0).finalCost === 100 && bd(100, 0).applied === "none");
check("不是生日當天沒有特惠", applyMemberPricing({ planSlug: "free", baseCost: 100, date: utc("2026-06-10T16:30:00Z"), birthdayToday: false, birthdayUsesLeft: 5 }).finalCost === 100);

console.log("== 生日與會員日同一天：取較低價、不疊加 ==");
const both = (cost: number, plan: string) =>
  applyMemberPricing({ planSlug: plan, baseCost: cost, date: utc("2026-12-16T16:30:00Z"), birthdayToday: true, birthdayUsesLeft: 5 });
// 17 號同時是生日：100 點工具，生日上限 10 < 會員日 70 → 生日贏
check("100 點：生日 10 勝過會員日 70", both(100, "ultimate").finalCost === 10 && both(100, "ultimate").applied === "birthday-day");
// 12 點工具，生日上限 10 > 會員日 8（ULTIMATE 7 折）→ 會員日贏
check("12 點 ULTIMATE：會員日 8 勝過生日 10", both(12, "ultimate").finalCost === 8 && both(12, "ultimate").applied === "member-day");
check("絕不疊加（不會出現 7 點）", both(100, "ultimate").finalCost === 10);

console.log("== 生日日期判斷 ==");
check("生日當月", isBirthdayMonth(6, utc("2026-06-09T16:30:00Z")));
check("非生日月", !isBirthdayMonth(6, utc("2026-07-09T16:30:00Z")));
check("沒填生日就沒有生日月", !isBirthdayMonth(null, utc("2026-06-09T16:30:00Z")));
check("生日當天（台北 6/10）", isBirthdayToday(6, 10, utc("2026-06-09T16:30:00Z")), "6/9 16:30 UTC = 台北 6/10 00:30");
check("生日隔天不是生日", !isBirthdayToday(6, 10, utc("2026-06-10T16:30:00Z")));
check("2/29 生日：閏年 2/29 是生日", isBirthdayToday(2, 29, utc("2028-02-28T16:30:00Z")));
check("2/29 生日：非閏年 2/28 算生日", isBirthdayToday(2, 29, utc("2027-02-27T16:30:00Z")));
check("2/29 生日：非閏年 3/1 不是生日", !isBirthdayToday(2, 29, utc("2027-02-28T16:30:00Z")));

console.log("== 生日當月點數 ==");
check("免費生日月 50 點", birthdayMonthPointsForPlan("free") === 50);
check("PRO 生日月 100 點", birthdayMonthPointsForPlan("professional") === 100);
check("ULTIMATE 生日月 200 點", birthdayMonthPointsForPlan("ultimate") === 200);

console.log("== 生日一年鎖 ==");
check("沒設過生日可以設", isBirthdayEditable(null));
check("剛設好不能改", !isBirthdayEditable(new Date("2026-12-05T00:00:00Z"), new Date("2026-12-05T10:00:00Z")));
check("設好滿一年可以改", isBirthdayEditable(new Date("2025-12-05T00:00:00Z"), new Date("2026-12-05T10:00:00Z")));
check("設好 364 天還不能改", !isBirthdayEditable(new Date("2025-12-06T00:00:00Z"), new Date("2026-12-05T10:00:00Z")));

console.log("== 搶先體驗 ==");
check("有到期日且未到期 = 搶先體驗中", isEarlyAccessActive("2027-01-01T00:00:00Z", new Date("2026-12-05T00:00:00Z")));
check("到期後不再搶先體驗", !isEarlyAccessActive("2026-12-01T00:00:00Z", new Date("2026-12-05T00:00:00Z")));
check("沒有到期日 = 不是搶先體驗", !isEarlyAccessActive(undefined));
check("只有 ULTIMATE 能用搶先體驗工具", canUseEarlyAccessTool("ultimate") && !canUseEarlyAccessTool("professional") && !canUseEarlyAccessTool("free"));

console.log("== AI 優先處理（重試次數） ==");
check("免費 AI 重試 3 次", aiMaxRetriesForPlan("free") === 3);
check("PRO AI 重試 3 次", aiMaxRetriesForPlan("professional") === 3);
check("ULTIMATE AI 重試 5 次", aiMaxRetriesForPlan("ultimate") === 5);

console.log(`\n會員制：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
