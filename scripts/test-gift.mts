// 聖誕禮物＋每日簽到測試：純邏輯（不需資料庫）
//   npx tsx scripts/test-gift.mts
import { readFileSync } from "node:fs";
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
import {
  giftVariantForTheme,
  giftVisualForTheme,
} from "../src/lib/gift-variant";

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

console.log("== 節慶禮物外觀（只換視覺，不換獎勵） ==");
check("聖誕節 → 禮物盒 🎁", giftVariantForTheme("christmas") === "gift");
check("萬聖節 → 南瓜 🎃", giftVariantForTheme("halloween") === "pumpkin");
check("農曆新年 → 紅包 🧧", giftVariantForTheme("lunar_new_year") === "envelope");
check("預設主題 → 禮物盒（fallback）", giftVariantForTheme("default") === "gift");
check("其他節慶 → 禮物盒（fallback）", giftVariantForTheme("black_friday") === "gift" && giftVariantForTheme("double_11") === "gift" && giftVariantForTheme("new_year") === "gift");
check("未知主題／null → 禮物盒（fallback）", giftVariantForTheme("unknown-theme") === "gift" && giftVariantForTheme(null) === "gift" && giftVariantForTheme(undefined) === "gift");
check("南瓜版：標題＋物品＋掉落文案", (() => {
  const v = giftVisualForTheme("halloween");
  return v.title === "萬聖節禮物" && v.itemEmoji === "🎃" && v.itemName === "南瓜" && v.fallingText.includes("南瓜");
})());
check("紅包版：標題＋物品＋掉落文案", (() => {
  const v = giftVisualForTheme("lunar_new_year");
  return v.title === "新春紅包" && v.itemEmoji === "🧧" && v.itemName === "紅包" && v.fallingText.includes("紅包");
})());
check("聖誕版：標題＋物品不變（回歸）", (() => {
  const v = giftVisualForTheme("christmas");
  return v.title === "聖誕禮物" && v.itemEmoji === "🎁" && v.fallingText.includes("禮物");
})());
check("三種外觀的光暈與漸層各不相同", (() => {
  const g = giftVisualForTheme("christmas");
  const p = giftVisualForTheme("halloween");
  const e = giftVisualForTheme("lunar_new_year");
  return g.glow !== p.glow && p.glow !== e.glow && g.stageGradient !== p.stageGradient && p.stageGradient !== e.stageGradient;
})());

console.log("== 已領取狀態：每個入口都顯示灰色 disabled「已領取」 ==");
const srcFile = (p: string) => readFileSync(p, "utf-8");
const homeBanner = srcFile("src/components/GiftHomeBanner.tsx");
const giftPage = srcFile("src/app/gift/page.tsx");
const dashboard = srcFile("src/app/dashboard/page.tsx");
const giftClaim = srcFile("src/components/GiftClaim.tsx");
const claimRoute = srcFile("src/app/api/gift/claim/route.ts");
const giftRoute = srcFile("src/app/api/gift/route.ts");
const giftServer = srcFile("src/lib/gift-server.ts");
const campaignBanner = srcFile("src/components/CampaignBanner.tsx");

// 首頁橫幅（GuestHome＋MemberHome 共用）：已領取分支必須是灰色 disabled 按鈕，不是導向連結
check("首頁橫幅：已領取分支有 disabled 灰色「已領取」按鈕", homeBanner.includes("gift.claimed") && homeBanner.includes("disabled") && homeBanner.includes("已領取") && homeBanner.includes("bg-[#94A3B8]") && homeBanner.includes("cursor-not-allowed"));
check("首頁橫幅：已領取時不導向 /gift（沒有可點的領取連結）", !/gift\.claimed[\s\S]{0,600}href="\/gift"/.test(homeBanner));
check("首頁橫幅：問 /api/gift 拿 claimed 狀態", homeBanner.includes('fetch("/api/gift")'));
check("首頁橫幅：監聽 fluxkit:gift-claimed，領完立即重抓不用重新整理", homeBanner.includes('addEventListener("fluxkit:gift-claimed"'));

// /gift 頁：已領取分支有灰色 disabled 按鈕＋獎勵，領完當下就同步狀態
check("/gift 頁：已領取分支有 disabled 灰色「已領取」按鈕＋獎勵", giftPage.includes("status.claimed") && giftPage.includes("disabled") && giftPage.includes("已領取") && giftPage.includes("bg-[#94A3B8]"));
check("/gift 頁：把 onClaimed 傳給 GiftClaim，領完立刻把狀態標為已領取", giftPage.includes("onClaimed={(reward, choice)") && giftPage.includes("claimed: true"));
check("/gift 頁：剛領完仍顯示開獎結果（claimedThisSession 時不切到已領取卡）", giftPage.includes("claimedThisSession") && giftPage.includes("!claimedThisSession"));

// 會員總覽禮物卡：已領取分支有灰色 disabled 按鈕
check("會員總覽：已領取分支有 disabled 灰色「已領取」按鈕＋獎勵", dashboard.includes("gift.claimed") && dashboard.includes("disabled") && dashboard.includes("已領取") && dashboard.includes("bg-[#94A3B8]"));
check("會員總覽：監聽 fluxkit:gift-claimed，領完立即重抓", dashboard.includes('addEventListener("fluxkit:gift-claimed"'));

// GiftClaim：領完後重播動畫也不能再領——開始／二選一按鈕維持灰色 disabled
check("GiftClaim：領過後 claim() 直接擋下，不再打 API", giftClaim.includes("if (claimedReward) return;"));
check("GiftClaim：領過後發 fluxkit:gift-claimed 事件通知其他入口", giftClaim.includes('dispatchEvent(new CustomEvent("fluxkit:gift-claimed"'));
check("GiftClaim：領完回呼 onClaimed 讓父層同步狀態", giftClaim.includes("onClaimed?.(d.reward as GiftReward, c)"));
check("GiftClaim：開始領取按鈕領過後變灰色 disabled「已領取」", giftClaim.includes("claimedReward ? (") && giftClaim.includes("已領取"));
check("GiftClaim：二選一按鈕領過後 disabled（fixed＋chance 皆鎖）", giftClaim.includes("disabled={preview || claimedReward !== null}"));
check("GiftClaim：二選一按鈕領過後顯示灰色「已領取」而非「就選這個／賭一把」", giftClaim.includes('claimedReward ? "已領取" : "就選這個"') && giftClaim.includes('claimedReward ? "已領取" : "賭一把"'));

// 伺服器端：第二次領取一定被擋（唯一索引＋409），UI 變灰只是第一道防線
check("伺服器：重複領取回 409「你已經領過節慶禮物了」", claimRoute.includes("status: 409") && claimRoute.includes("你已經領過節慶禮物了"));
check("伺服器：insertGiftClaimTx 用 onConflictDoNothing，並發也只成功一次", giftServer.includes("onConflictDoNothing()"));
check("伺服器：GET /api/gift 回傳 claimed 供各入口判斷", giftRoute.includes("claimed: Boolean(claim)"));

// 橫幅輪播 CampaignBanner 沒有禮物領取入口（沒有 /gift 連結），本項不用改它
check("CampaignBanner：沒有任何禮物領取入口（無 /gift 連結）", !campaignBanner.includes("/gift"));

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
