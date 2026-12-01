// 聖誕禮物＋每日簽到測試：純邏輯（不需資料庫）
//   npx tsx scripts/test-gift.mts
import {
  FIXED_GIFT,
  GIFT_CHANCE_TIERS,
  TOTAL_WEIGHT_BP,
  checkinPointsForPlan,
  drawChanceTier,
  formatOdds,
  grantExpiry,
  taipeiDateString,
} from "../src/lib/gift";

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

console.log("== 機率權重 ==");
const sum = GIFT_CHANCE_TIERS.reduce((a, t) => a + t.weightBp, 0);
check("獎池共 9 檔", GIFT_CHANCE_TIERS.length === 9, `實際 ${GIFT_CHANCE_TIERS.length} 檔`);
check("權重加總 = 10000（= 100%）", sum === TOTAL_WEIGHT_BP, `加總 ${sum}`);
check("每檔權重皆為正整數", GIFT_CHANCE_TIERS.every((t) => Number.isInteger(t.weightBp) && t.weightBp > 0));
check("永久 ULTIMATE 權重 = 1（0.01%）", GIFT_CHANCE_TIERS.find((t) => t.id === "ultimate-permanent")?.weightBp === 1);
check("固定禮物 = 100 點＋PRO 3 天", FIXED_GIFT.points === 100 && FIXED_GIFT.planSlug === "professional" && FIXED_GIFT.planDays === 3);

console.log("== 顯示機率與權重一致 ==");
const expectedOdds: Record<string, string> = {
  "points-50": "45%",
  "points-100": "25%",
  "points-200": "12%",
  "points-300-pro-7": "8%",
  "pro-30": "5%",
  "ultimate-7": "3%",
  "ultimate-30": "1.5%",
  "ultimate-90": "0.49%",
  "ultimate-permanent": "0.01%",
};
for (const t of GIFT_CHANCE_TIERS) {
  check(`顯示機率 ${t.id} = ${expectedOdds[t.id]}`, formatOdds(t.weightBp) === expectedOdds[t.id], `實際 ${formatOdds(t.weightBp)}`);
}

console.log("== 抽獎邊界（窮舉 0–9999 驗證每檔中獎數 = 權重） ==");
const counts = new Map<string, number>();
for (let roll = 0; roll < TOTAL_WEIGHT_BP; roll++) {
  const tier = drawChanceTier(roll);
  counts.set(tier.id, (counts.get(tier.id) ?? 0) + 1);
}
for (const t of GIFT_CHANCE_TIERS) {
  check(`窮舉中獎數 ${t.id} = ${t.weightBp}`, counts.get(t.id) === t.weightBp, `實際 ${counts.get(t.id)}`);
}
check("roll 0 → 50 點", drawChanceTier(0).id === "points-50");
check("roll 4499 → 50 點（區間尾）", drawChanceTier(4499).id === "points-50");
check("roll 4500 → 100 點（下一區間頭）", drawChanceTier(4500).id === "points-100");
check("roll 9998 → ULTIMATE 90 天", drawChanceTier(9998).id === "ultimate-90");
check("roll 9999 → 永久 ULTIMATE（唯一值）", drawChanceTier(9999).id === "ultimate-permanent");
let threw = false;
try {
  drawChanceTier(10000);
} catch {
  threw = true;
}
check("roll 10000 拋錯", threw);
threw = false;
try {
  drawChanceTier(-1);
} catch {
  threw = true;
}
check("roll -1 拋錯", threw);

console.log("== 會員授權到期計算 ==");
const now = new Date("2026-12-01T00:00:00Z");
check("PRO 3 天到期 = 2026-12-04", grantExpiry(3, now)?.toISOString() === "2026-12-04T00:00:00.000Z");
check("ULTIMATE 90 天到期 = 2027-03-01", grantExpiry(90, now)?.toISOString() === "2027-03-01T00:00:00.000Z");
check("永久 = null（不設到期日）", grantExpiry(null, now) === null);

console.log("== 每日簽到點數 ==");
check("免費 10 點", checkinPointsForPlan("free") === 10);
check("PRO 20 點", checkinPointsForPlan("professional") === 20);
check("ULTIMATE 50 點", checkinPointsForPlan("ultimate") === 50);
check("未知方案預設 10 點", checkinPointsForPlan("unknown") === 10);

console.log("== 台北時區日期（簽到以此為準） ==");
check("2026-12-01T15:59:59Z → 12-01（台北 23:59）", taipeiDateString(new Date("2026-12-01T15:59:59Z")) === "2026-12-01");
check("2026-12-01T16:00:00Z → 12-02（台北 00:00）", taipeiDateString(new Date("2026-12-01T16:00:00Z")) === "2026-12-02");
check("2026-06-01T00:00:00Z → 06-01（台北 08:00）", taipeiDateString(new Date("2026-06-01T00:00:00Z")) === "2026-06-01");
check("2025-12-31T16:30:00Z → 2026-01-01（跨年）", taipeiDateString(new Date("2025-12-31T16:30:00Z")) === "2026-01-01");

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
