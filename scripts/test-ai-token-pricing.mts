// 文字 AI 用量計價單元測試（2026-12-15）：
// AI 文案、字幕翻譯、字幕檔翻譯、AI OCR 依實際用量收費——
// 點數 = clamp(ceil(總 token / 1000 * 10), 10, 150)（後台可調），
// 活動/會員日/生日折扣照常套用；使用者介面只顯示點數。
// 執行：npx tsx scripts/test-ai-token-pricing.mts（不連資料庫、不打真實模型）
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  DEFAULT_TOKEN_PRICING,
  sanitizeTokenPricing,
  tokenPricePoints,
  parseTokenUsage,
  sumTokenUsage,
  estimateTextTokens,
  fallbackTokenUsage,
  resolveTokenUsage,
  estimateRunTokens,
  estimateOcrTokens,
  tokenPricingListLabel,
  tokenPricingEstimateLabel,
} from "../src/lib/token-pricing";
import {
  calculateTokenFinalPrice,
  calculateTokenHoldPoints,
  applyCampaignDiscount,
} from "../src/lib/pricing";
import {
  DEFAULT_AI_TOKEN_PRICING,
  DEFAULT_SUBTITLE_TRANSLATION,
  DEFAULT_AI_COPYWRITE,
  DEFAULT_SUBTITLE_FILE_TRANSLATE,
  FEATURE_AI_TOKEN_PRICING,
  FEATURE_DEFAULTS,
} from "../src/lib/feature-settings";
import { getTool, TOOLS } from "../src/lib/tools";
import { AI_TOOL_DEFAULTS } from "../src/lib/ai/config";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---------- 預設費率（Wei 2026-12-15 定案） ----------
check("預設費率：每千 10 點、最低 10 點、單次上限 150 點", () => {
  assert.deepEqual(DEFAULT_TOKEN_PRICING, { ratePer1000Tokens: 10, minPoints: 10, capPoints: 150 });
  assert.deepEqual(DEFAULT_AI_TOKEN_PRICING, DEFAULT_TOKEN_PRICING);
  assert.deepEqual(FEATURE_DEFAULTS[FEATURE_AI_TOKEN_PRICING], DEFAULT_TOKEN_PRICING);
  assert.equal(Object.keys(FEATURE_DEFAULTS).length, 44);
});

check("計價公式與邊界：ceil 進位、最低、上限", () => {
  const s = DEFAULT_TOKEN_PRICING;
  assert.equal(tokenPricePoints(0, s), 10); // 永不收 0
  assert.equal(tokenPricePoints(1, s), 10);
  assert.equal(tokenPricePoints(700, s), 10); // AI 文案典型用量 → 最低
  assert.equal(tokenPricePoints(1000, s), 10);
  assert.equal(tokenPricePoints(1001, s), 11); // ceil(10.01)
  assert.equal(tokenPricePoints(4000, s), 40); // 字幕檔 100 條典型用量
  assert.equal(tokenPricePoints(2500, s), 25); // OCR 典型用量
  assert.equal(tokenPricePoints(14999, s), 150);
  assert.equal(tokenPricePoints(15000, s), 150);
  assert.equal(tokenPricePoints(500000, s), 150); // 1000 條字幕 → 上限
  assert.equal(tokenPricePoints(Number.NaN, s), 10);
  assert.equal(tokenPricePoints(-5, s), 10);
});

check("管理員調整費率後公式跟著變；異常值整理成安全設定", () => {
  const custom = { ratePer1000Tokens: 5, minPoints: 3, capPoints: 100 };
  assert.equal(tokenPricePoints(4000, custom), 20);
  assert.equal(tokenPricePoints(100, custom), 3);
  assert.equal(tokenPricePoints(999999, custom), 100);
  assert.deepEqual(sanitizeTokenPricing(null), DEFAULT_TOKEN_PRICING);
  assert.deepEqual(sanitizeTokenPricing({ ratePer1000Tokens: "x" }), DEFAULT_TOKEN_PRICING);
  assert.deepEqual(sanitizeTokenPricing({ ratePer1000Tokens: -1, minPoints: -2, capPoints: 1 }), { ratePer1000Tokens: 0, minPoints: 0, capPoints: 1 });
  const inverted = sanitizeTokenPricing({ ratePer1000Tokens: 10, minPoints: 50, capPoints: 20 });
  assert.equal(inverted.capPoints, 50); // 上限小於最低時拉齊
});

// ---------- usage 擷取與分段加總 ----------
check("usage 擷取：完整欄位、缺 total 以 prompt+completion 補、全缺回 null", () => {
  assert.deepEqual(
    parseTokenUsage({ usage: { prompt_tokens: 3000, completion_tokens: 1000, total_tokens: 4000 } }),
    { promptTokens: 3000, completionTokens: 1000, totalTokens: 4000, estimated: false },
  );
  assert.equal(parseTokenUsage({ usage: { prompt_tokens: 300, completion_tokens: 200 } })?.totalTokens, 500);
  assert.equal(parseTokenUsage({ usage: { total_tokens: 800 } })?.totalTokens, 800);
  assert.equal(parseTokenUsage({}), null);
  assert.equal(parseTokenUsage({ usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }), null);
  assert.equal(parseTokenUsage(null), null);
});

check("分段用量加總（字幕檔每段 ≤100 條）", () => {
  const sum = sumTokenUsage([
    { promptTokens: 2000, completionTokens: 1000, totalTokens: 3000, estimated: false },
    { promptTokens: 1500, completionTokens: 500, totalTokens: 2000, estimated: true },
  ]);
  assert.deepEqual(sum, { promptTokens: 3500, completionTokens: 1500, totalTokens: 5000, estimated: true });
  assert.equal(tokenPricePoints(sum.totalTokens, DEFAULT_TOKEN_PRICING), 50);
});

// ---------- 缺 usage 的字元估算備援 ----------
check("字元估算公式：非 ASCII 1 字=1、ASCII 4 字=1，ceil 進位", () => {
  assert.equal(estimateTextTokens("你好世界"), 4);
  assert.equal(estimateTextTokens("hello world!"), 3); // 12 ASCII / 4
  assert.equal(estimateTextTokens("你好 hello"), 4); // 2 + ceil(6/4)=2 → 4
  assert.equal(estimateTextTokens(""), 0);
  const fb = fallbackTokenUsage("字".repeat(1000), "字".repeat(500));
  assert.deepEqual(fb, { promptTokens: 1000, completionTokens: 500, totalTokens: 1500, estimated: true });
  assert.equal(tokenPricePoints(fb.totalTokens, DEFAULT_TOKEN_PRICING), 15);
  // 備援永遠不免費、不超上限
  assert.ok(tokenPricePoints(fallbackTokenUsage("", "").totalTokens, DEFAULT_TOKEN_PRICING) >= 10);
  assert.equal(
    tokenPricePoints(fallbackTokenUsage("字".repeat(500000), "").totalTokens, DEFAULT_TOKEN_PRICING),
    150,
  );
  // 有真實 usage 用真實值
  const real = { promptTokens: 1, completionTokens: 1, totalTokens: 2, estimated: false };
  assert.equal(resolveTokenUsage(real, "字".repeat(9999), ""), real);
  assert.equal(resolveTokenUsage(null, "你好", "世界").estimated, true);
});

check("執行前預估：輸入+輸出+固定開銷；OCR 以檔案大小粗估並夾限", () => {
  assert.equal(estimateRunTokens("字".repeat(1000)), 200 + 1000 + 1000);
  assert.equal(estimateRunTokens("主題", 150), 200 + 2 + 150);
  assert.equal(estimateOcrTokens(0), 1200);
  assert.equal(estimateOcrTokens(2 * 1024 * 1024), 2048);
  assert.equal(estimateOcrTokens(10 * 1024 * 1024), 6000);
});

// ---------- 活動 / 會員日 / 生日互動（與固定價相同） ----------
const memberDay = new Date("2026-12-17T04:00:00Z"); // 台北 12/17 中午
const normalDay = new Date("2026-12-15T04:00:00Z");

check("最終價：用量原價 → 活動 → 會員定價", () => {
  const base = calculateTokenFinalPrice({
    totalTokens: 4000, settings: DEFAULT_TOKEN_PRICING,
    planSlug: "free", birthdayToday: false, birthdayUsesLeft: 0, date: normalDay,
  });
  assert.equal(base.basePoints, 40);
  assert.equal(base.finalPoints, 40);
  const half = calculateTokenFinalPrice({
    totalTokens: 4000, settings: DEFAULT_TOKEN_PRICING,
    campaignState: { isFreeTrial: false, discountPercent: 50 },
    planSlug: "free", birthdayToday: false, birthdayUsesLeft: 0, date: normalDay,
  });
  assert.equal(half.finalPoints, 20);
  const freeTrial = calculateTokenFinalPrice({
    totalTokens: 4000, settings: DEFAULT_TOKEN_PRICING,
    campaignState: { isFreeTrial: true, discountPercent: 0 },
    planSlug: "free", birthdayToday: false, birthdayUsesLeft: 0, date: normalDay,
  });
  assert.equal(freeTrial.finalPoints, 0);
  assert.equal(applyCampaignDiscount(3, { isFreeTrial: false, discountPercent: 90 }).totalCost, 1);
});

check("會員日折扣套用到用量價（免費 9 折/PRO 8 折/ULTIMATE 7 折、捨去小數）", () => {
  for (const [plan, expected] of [["free", 36], ["professional", 32], ["ultimate", 28]] as const) {
    const r = calculateTokenFinalPrice({
      totalTokens: 4000, settings: DEFAULT_TOKEN_PRICING,
      planSlug: plan, birthdayToday: false, birthdayUsesLeft: 0, date: memberDay,
    });
    assert.equal(r.finalPoints, expected, plan);
    assert.equal(r.member.applied, "member-day");
  }
});

check("生日上限 10 點套用到用量價；原價 ≤10 不消耗次數；與會員日取較低不疊加", () => {
  const birthday = calculateTokenFinalPrice({
    totalTokens: 4000, settings: DEFAULT_TOKEN_PRICING,
    planSlug: "free", birthdayToday: true, birthdayUsesLeft: 5, date: normalDay,
  });
  assert.equal(birthday.finalPoints, 10);
  assert.equal(birthday.member.consumesBirthdayUse, true);
  const small = calculateTokenFinalPrice({
    totalTokens: 700, settings: DEFAULT_TOKEN_PRICING,
    planSlug: "free", birthdayToday: true, birthdayUsesLeft: 5, date: normalDay,
  });
  assert.equal(small.finalPoints, 10);
  assert.equal(small.member.consumesBirthdayUse, false);
  const both = calculateTokenFinalPrice({
    totalTokens: 4000, settings: DEFAULT_TOKEN_PRICING,
    planSlug: "ultimate", birthdayToday: true, birthdayUsesLeft: 5, date: memberDay,
  });
  assert.equal(both.finalPoints, 10); // 生日 10 < 會員日 28，不疊加
  const noUses = calculateTokenFinalPrice({
    totalTokens: 4000, settings: DEFAULT_TOKEN_PRICING,
    planSlug: "free", birthdayToday: true, birthdayUsesLeft: 0, date: normalDay,
  });
  assert.equal(noUses.finalPoints, 40);
});

check("預扣額（上限走折扣鏈）永遠 ≥ 實際結算價，餘額不會被扣成負數", () => {
  for (const planSlug of ["free", "professional", "ultimate"]) {
    for (const date of [normalDay, memberDay]) {
      for (const birthdayToday of [false, true]) {
        for (const campaignState of [
          { isFreeTrial: false, discountPercent: 0 },
          { isFreeTrial: false, discountPercent: 50 },
          { isFreeTrial: true, discountPercent: 0 },
        ]) {
          const hold = calculateTokenHoldPoints({
            settings: DEFAULT_TOKEN_PRICING, campaignState, planSlug,
            birthdayToday, birthdayUsesLeft: 5, date,
          }).finalPoints;
          for (const totalTokens of [0, 700, 4000, 15000, 500000]) {
            const final = calculateTokenFinalPrice({
              totalTokens, settings: DEFAULT_TOKEN_PRICING, campaignState, planSlug,
              birthdayToday, birthdayUsesLeft: 5, date,
            }).finalPoints;
            assert.ok(hold >= final, `${planSlug} hold=${hold} final=${final} tokens=${totalTokens}`);
          }
        }
      }
    }
  }
});

// ---------- 登錄與介面誠實性 ----------
check("四個工具標記用量計價；工具總數仍為 100；舊固定價設定已移除", () => {
  assert.equal(TOOLS.length, 100);
  assert.equal(getTool("doc-ai-copy")?.tokenPricing, true);
  assert.equal(getTool("vid-subtitle-translate")?.tokenPricing, true);
  assert.equal(getTool("img-ocr")?.ai?.tokenPricing, true);
  assert.equal(AI_TOOL_DEFAULTS["img-ocr"].tokenPricing, true);
  assert.ok(!("pricePoints" in DEFAULT_SUBTITLE_TRANSLATION));
  assert.ok(!("pricePoints" in DEFAULT_AI_COPYWRITE));
  assert.ok(!("pricePoints" in DEFAULT_SUBTITLE_FILE_TRANSLATE));
  // 圖片 AI 工具維持固定價
  assert.equal(AI_TOOL_DEFAULTS["img-generate"].tokenPricing, undefined);
});

check("使用者文案只顯示點數：列表「10 點起」、預估標籤無用量單位字眼", () => {
  assert.equal(tokenPricingListLabel(DEFAULT_TOKEN_PRICING), "10 點起");
  const label = tokenPricingEstimateLabel(40);
  assert.equal(label, "預估約 40 點，依實際用量計算");
  assert.ok(!/token/i.test(label));
  const ui = src("src/components/token-pricing-ui.tsx");
  assert.ok(ui.includes("預估約"));
  assert.ok(ui.includes("實際扣除"));
  assert.ok(ui.includes("點起"));
  // 渲染字串不得出現 token 字眼（import/識別字不在渲染範圍，逐行檢查含中文的字串）
  for (const line of ui.split("\n")) {
    if (/[一-鿿]/.test(line) && line.includes("`")) {
      assert.ok(!/token/i.test(line), line);
    }
  }
});

check("四條路由都走預扣→結算/失敗退款，帳本只寫點數", () => {
  for (const route of [
    "src/app/api/ai/copywrite/route.ts",
    "src/app/api/subtitles/translate/route.ts",
    "src/app/api/subtitles/translate-file/route.ts",
    "src/app/api/ai/run/route.ts",
  ]) {
    const s = src(route);
    assert.ok(s.includes("prepareTokenCharge"), route);
    assert.ok(s.includes("spendTokenHold"), route);
    assert.ok(s.includes("settleTokenCharge"), route);
    assert.ok(s.includes("failTokenCharge"), route);
    assert.ok(s.includes("resolveTokenUsage"), route);
    assert.ok(s.includes("logAiUsage"), route);
  }
  assert.ok(src("src/app/api/subtitles/translate-file/route.ts").includes("sumTokenUsage"));
  const billing = src("src/lib/token-billing-server.ts");
  assert.ok(billing.includes("結算：實際"));
  assert.ok(billing.includes("退回差額"));
  assert.ok(billing.includes("失敗退款"));
  // 帳本備註（使用者可見）不得出現 token 字眼
  for (const line of billing.split("\n")) {
    if (line.includes("`") && /[一-鿿]/.test(line)) {
      assert.ok(!/token/i.test(line), line);
    }
  }
  // 通用任務建立不得以固定價繞過用量計價
  assert.ok(src("src/app/api/jobs/route.ts").includes("vid-subtitle-translate"));
});

check("後台：第 44 區費率設定、AI 用量頁顯示 token 數", () => {
  const admin = src("src/app/admin/features/page.tsx");
  assert.ok(admin.includes("44. 文字 AI 用量計價"));
  assert.ok(admin.includes("ratePer1000Tokens"));
  const usage = src("src/app/admin/ai-usage/page.tsx");
  assert.ok(usage.includes("totalTokens"));
  assert.ok(usage.includes("依實際用量計價"));
  const sql = src("scripts/sql/ai-token-pricing.sql");
  assert.ok(sql.includes("add column if not exists total_tokens"));
  assert.ok(sql.includes("on conflict (key) do nothing"));
  assert.ok(!sql.includes("/*"));
});

console.log(`\ntest-ai-token-pricing: ${passed} checks passed`);
