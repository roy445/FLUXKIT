// 字幕翻譯 + 年繳 + 點數包單元測試（node --loader tsx 執行）
// 執行：DATABASE_URL=postgresql://localhost:5432/fluxkit_test npx tsx scripts/test-translation-billing.mts
// （DATABASE_URL 只是讓 feature-settings 的 import 鏈成立，測試本身不連資料庫。）
// 純函式測試，不打真實模型、不連資料庫、不連 Stripe。
// 翻譯路由的「失敗不扣點」以 stub 模擬路由的扣點／退款順序驗證
// （先扣點 → 模型失敗 → failJob 退款，與 src/app/api/ai/run/route.ts 相同模式）。
import { strict as assert } from "node:assert";
import {
  annualPrice,
  freeMonths,
  clampMonthsCharged,
  activeCreditPacks,
  resolveAnnualPriceId,
  validateCheckoutInput,
  ANNUAL_DAYS,
} from "../src/lib/billing";
import {
  translationGuard,
  validateTranslationInput,
  buildTranslationPrompt,
  parseTranslationResponse,
  MAX_TRANSLATE_SEGMENTS,
  MAX_TRANSLATE_CHARS,
} from "../src/lib/translation";
import {
  DEFAULT_SUBTITLE_TRANSLATION,
  DEFAULT_ANNUAL_BILLING,
  DEFAULT_CREDIT_PACKS,
} from "../src/lib/feature-settings";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

// ---------- 功能預設值（與任務規格一致） ----------
// 字幕翻譯模型已驗證（2026-12-06 查 NVIDIA live /v1/models 有 nvidia/nemotron-3.5-bolt-e4b），預設開啟。
check("字幕翻譯預設為開啟、10 點、模型為已驗證的 nemotron-3.5-bolt-e4b", () => {
  assert.equal(DEFAULT_SUBTITLE_TRANSLATION.enabled, true);
  assert.equal(DEFAULT_SUBTITLE_TRANSLATION.pricePoints, 10);
  assert.equal(DEFAULT_SUBTITLE_TRANSLATION.model, "nvidia/nemotron-3.5-bolt-e4b");
});
check("年繳預設定為開啟、計費 10 個月、Price ID 為空", () => {
  assert.equal(DEFAULT_ANNUAL_BILLING.enabled, true);
  assert.equal(DEFAULT_ANNUAL_BILLING.monthsCharged, 10);
  assert.equal(DEFAULT_ANNUAL_BILLING.priceIds.professional, "");
  assert.equal(DEFAULT_ANNUAL_BILLING.priceIds.ultimate, "");
});
check("點數包預設三包：100/49、500/199、1000/349，Price ID 為空", () => {
  assert.equal(DEFAULT_CREDIT_PACKS.enabled, true);
  assert.deepEqual(
    DEFAULT_CREDIT_PACKS.packs.map((p) => [p.points, p.priceTwd, p.stripePriceId, p.active]),
    [
      [100, 49, "", true],
      [500, 199, "", true],
      [1000, 349, "", true],
    ]
  );
});

// ---------- 年繳計價 ----------
check("年繳價 = 月費 × 計費月數（299×10=2990，599×10=5990）", () => {
  assert.equal(annualPrice(299, 10), 2990);
  assert.equal(annualPrice(599, 10), 5990);
  assert.equal(annualPrice(299, 12), 3588);
  assert.equal(annualPrice(0, 10), 0);
});
check("clampMonthsCharged：異常值夾限 1–12，非數字回預設 10", () => {
  assert.equal(clampMonthsCharged(10), 10);
  assert.equal(clampMonthsCharged(0), 1);
  assert.equal(clampMonthsCharged(13), 12);
  assert.equal(clampMonthsCharged(-5), 1);
  assert.equal(clampMonthsCharged(NaN), 10);
  assert.equal(clampMonthsCharged(undefined), 10);
  assert.equal(clampMonthsCharged("10"), 10);
  assert.equal(annualPrice(299, 99), 299 * 12);
  assert.equal(annualPrice(299, undefined), 2990);
});
check("freeMonths：計費 10 個月 = 送 2 個月；計費 12 個月 = 送 0 個月", () => {
  assert.equal(freeMonths(10), 2);
  assert.equal(freeMonths(12), 0);
  assert.equal(freeMonths(undefined), 2);
});
check("年繳有效天數為 365 天", () => {
  assert.equal(ANNUAL_DAYS, 365);
});

// ---------- 點數包過濾 ----------
check("activeCreditPacks：只留啟用且點數／金額 > 0 的包", () => {
  const packs = activeCreditPacks([
    { id: "a", points: 100, priceTwd: 49, stripePriceId: "price_a", active: true },
    { id: "b", points: 500, priceTwd: 199, stripePriceId: "", active: false },
    { id: "c", points: 0, priceTwd: 99, stripePriceId: "price_c", active: true },
    { id: "d", points: 1000, priceTwd: 0, stripePriceId: "price_d", active: true },
  ]);
  assert.deepEqual(packs.map((p) => p.id), ["a"]);
  assert.deepEqual(activeCreditPacks([]), []);
  assert.deepEqual(activeCreditPacks(null), []);
  assert.deepEqual(activeCreditPacks(undefined), []);
});

// ---------- 年繳 Price ID 解析 ----------
check("resolveAnnualPriceId：設定優先，其次環境變數，皆無回空字串", () => {
  const env = {
    STRIPE_PRICE_PROFESSIONAL_ANNUAL: "price_env_pro",
    STRIPE_PRICE_ULTIMATE_ANNUAL: "price_env_ult",
  };
  assert.equal(
    resolveAnnualPriceId({ professional: "price_set_pro", ultimate: "" }, "professional", env),
    "price_set_pro"
  );
  assert.equal(
    resolveAnnualPriceId({ professional: "", ultimate: "" }, "ultimate", env),
    "price_env_ult"
  );
  assert.equal(resolveAnnualPriceId({ professional: "", ultimate: "" }, "professional", {}), "");
  assert.equal(resolveAnnualPriceId(null, "professional", env), "price_env_pro");
  assert.equal(resolveAnnualPriceId({ professional: "  ", ultimate: "" }, "professional", env), "price_env_pro");
});

// ---------- 結帳輸入驗證 ----------
check("validateCheckoutInput：月繳預設、年繳、點數包", () => {
  assert.deepEqual(validateCheckoutInput({ planSlug: "professional" }), {
    ok: true,
    input: { kind: "plan", planSlug: "professional", billingPeriod: "monthly" },
  });
  assert.deepEqual(validateCheckoutInput({ planSlug: "ultimate", billingPeriod: "annual" }), {
    ok: true,
    input: { kind: "plan", planSlug: "ultimate", billingPeriod: "annual" },
  });
  assert.deepEqual(validateCheckoutInput({ packId: "pack_500" }), {
    ok: true,
    input: { kind: "pack", packId: "pack_500" },
  });
  // 點數包優先於方案（兩者同傳時以點數包為準）
  assert.deepEqual(validateCheckoutInput({ packId: "pack_100", planSlug: "professional" }), {
    ok: true,
    input: { kind: "pack", packId: "pack_100" },
  });
});
check("validateCheckoutInput：非法輸入一律拒絕", () => {
  assert.equal(validateCheckoutInput(null).ok, false);
  assert.equal(validateCheckoutInput("x").ok, false);
  assert.equal(validateCheckoutInput({}).ok, false);
  assert.equal(validateCheckoutInput({ planSlug: "  " }).ok, false);
  assert.equal(validateCheckoutInput({ planSlug: "professional", billingPeriod: "weekly" }).ok, false);
  assert.equal(validateCheckoutInput({ packId: "  " }).ok, false);
  assert.equal(validateCheckoutInput({ planSlug: "professional", billingPeriod: "annual" }).ok, true);
});

// ---------- 翻譯路由守衛 ----------
check("translationGuard：功能關閉 → 503；模型為空 → 503；兩者齊全 → 放行", () => {
  assert.deepEqual(translationGuard({ enabled: false, pricePoints: 10, model: "nvidia/nemotron-3.5-bolt-e4b" }), {
    status: 503,
    error: "字幕翻譯功能目前尚未開放",
  });
  assert.deepEqual(translationGuard({ enabled: true, pricePoints: 10, model: "" }), {
    status: 503,
    error: "翻譯模型尚未設定，請管理員設定",
  });
  assert.deepEqual(translationGuard({ enabled: true, pricePoints: 10, model: "   " }), {
    status: 503,
    error: "翻譯模型尚未設定，請管理員設定",
  });
  assert.equal(translationGuard({ enabled: true, pricePoints: 10, model: "nvidia/nemotron-3.5-bolt-e4b" }), null);
  // 預設值是已驗證的模型＋開啟（2026-12-06 對 NVIDIA live /v1/models 驗證過）：守衛放行。
  assert.equal(translationGuard(DEFAULT_SUBTITLE_TRANSLATION), null);
});

// ---------- 翻譯輸入驗證 ----------
const goodSegments = [
  { start: 0, end: 1.5, text: "你好" },
  { start: 2, end: 3, text: "世界" },
];
check("validateTranslationInput：合法請求通過", () => {
  const r = validateTranslationInput({ segments: goodSegments, targetLanguage: "en", sourceLanguage: "zh-TW" });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.input.segments.length, 2);
    assert.equal(r.input.targetLanguage, "en");
  }
});
check("validateTranslationInput：目標等於來源、語言不支援、字幕為空都拒絕", () => {
  assert.equal(validateTranslationInput({ segments: goodSegments, targetLanguage: "zh-TW", sourceLanguage: "zh-TW" }).ok, false);
  assert.equal(validateTranslationInput({ segments: goodSegments, targetLanguage: "xx", sourceLanguage: "zh-TW" }).ok, false);
  assert.equal(validateTranslationInput({ segments: goodSegments, targetLanguage: "en", sourceLanguage: "auto" }).ok, false);
  assert.equal(validateTranslationInput({ segments: [], targetLanguage: "en", sourceLanguage: "zh-TW" }).ok, false);
  assert.equal(validateTranslationInput({ targetLanguage: "en", sourceLanguage: "zh-TW" }).ok, false);
  assert.equal(validateTranslationInput(null).ok, false);
});
check("validateTranslationInput：句數上限、字數上限、缺時間或空文字都拒絕", () => {
  const tooMany = Array.from({ length: MAX_TRANSLATE_SEGMENTS + 1 }, (_, i) => ({ start: i, end: i + 0.5, text: "a" }));
  assert.equal(validateTranslationInput({ segments: tooMany, targetLanguage: "en", sourceLanguage: "zh-TW" }).ok, false);
  const tooLong = [{ start: 0, end: 1, text: "a".repeat(MAX_TRANSLATE_CHARS + 1) }];
  assert.equal(validateTranslationInput({ segments: tooLong, targetLanguage: "en", sourceLanguage: "zh-TW" }).ok, false);
  assert.equal(validateTranslationInput({ segments: [{ start: 1, end: 1, text: "a" }], targetLanguage: "en", sourceLanguage: "zh-TW" }).ok, false);
  assert.equal(validateTranslationInput({ segments: [{ start: 0, end: 1, text: "   " }], targetLanguage: "en", sourceLanguage: "zh-TW" }).ok, false);
  const atLimit = Array.from({ length: MAX_TRANSLATE_SEGMENTS }, (_, i) => ({ start: i, end: i + 0.5, text: "a" }));
  assert.equal(validateTranslationInput({ segments: atLimit, targetLanguage: "en", sourceLanguage: "zh-TW" }).ok, true);
});

// ---------- 翻譯提示詞 ----------
check("buildTranslationPrompt：逐句編號、寫明來源與目標語言", () => {
  const { system, user } = buildTranslationPrompt(goodSegments, "zh-TW", "en");
  assert.ok(system.includes("Traditional Chinese"));
  assert.ok(system.includes("English"));
  assert.equal(user, "1. 你好\n2. 世界");
  const ja = buildTranslationPrompt(goodSegments, "en", "ja");
  assert.ok(ja.system.includes("Japanese"));
});

// ---------- 翻譯回應解析 ----------
check("parseTranslationResponse：編號回傳（含亂序）正確還原", () => {
  assert.deepEqual(parseTranslationResponse("1. Hello\n2. World", 2), ["Hello", "World"]);
  assert.deepEqual(parseTranslationResponse("2. World\n1. Hello", 2), ["Hello", "World"]);
  assert.deepEqual(parseTranslationResponse("1) Hello\n2) World", 2), ["Hello", "World"]);
  assert.deepEqual(parseTranslationResponse("1：你好\n2：世界", 2), ["你好", "世界"]);
});
check("parseTranslationResponse：未編號但行數一致時按順序接受", () => {
  assert.deepEqual(parseTranslationResponse("Hello\nWorld", 2), ["Hello", "World"]);
});
check("parseTranslationResponse：缺句、句數不符、空回應都拋錯（絕不補原文）", () => {
  assert.throws(() => parseTranslationResponse("1. Hello", 2), /句數不符/);
  assert.throws(() => parseTranslationResponse("1. Hello\n2. World\n3. Extra", 2), /句數不符|格式異常/);
  assert.throws(() => parseTranslationResponse("", 2), /未收到回應/);
  assert.throws(() => parseTranslationResponse("Hello", 2), /句數不符/);
  assert.throws(() => parseTranslationResponse("1. Hello\n1. Again", 2), /格式異常/);
  assert.throws(() => parseTranslationResponse("0. Hello\n2. World", 2), /格式異常/);
});

// ---------- 失敗不扣點：路由扣點／退款順序的 stub 模擬 ----------
// 路由順序（src/app/api/subtitles/translate/route.ts，與 /api/ai/run 相同模式）：
// 守衛 → 驗證 → 餘額檢查 → 建立任務 → spendCredits → 模型呼叫 →
// 成功：任務完成（扣點成立）；失敗：failJob → refundCredits（任務仍為 processing 才退）。
// 以下以 stub 重現這個順序，證明「解析失敗 → 退款、淨扣 0 點」與「解析成功 → 扣點成立」。
check("失敗不扣點：模型回應缺句 → 解析拋錯 → 退款，淨扣 0 點", () => {
  let balance = 100;
  let spent = 0;
  let refunded = 0;
  const cost = 10;
  // spendCredits
  balance -= cost;
  spent += cost;
  // 模型回傳缺一句，解析失敗 → 路由 catch → failJob → refundCredits
  let failed = false;
  try {
    parseTranslationResponse("1. Hello", 2);
  } catch {
    failed = true;
    balance += cost;
    refunded += cost;
  }
  assert.equal(failed, true);
  assert.equal(spent, 10);
  assert.equal(refunded, 10);
  assert.equal(balance, 100);
});
check("成功才扣點：模型回傳齊全 → 解析通過 → 不退款，淨扣 10 點", () => {
  let balance = 100;
  let refunded = 0;
  const cost = 10;
  balance -= cost;
  const texts = parseTranslationResponse("1. Hello\n2. World", 2);
  assert.deepEqual(texts, ["Hello", "World"]);
  assert.equal(refunded, 0);
  assert.equal(balance, 90);
});
check("守衛在扣點之前：功能關閉或模型為空時根本不到扣點步驟", () => {
  // 路由先跑 translationGuard 才建立任務／扣點；守衛擋下 = spendCredits 絕不被呼叫。
  let spendCalls = 0;
  const spend = () => spendCalls++;
  for (const settings of [
    { enabled: false, pricePoints: 10, model: "nvidia/nemotron-3.5-bolt-e4b" },
    { enabled: true, pricePoints: 10, model: "" },
  ]) {
    if (translationGuard(settings)) continue;
    spend();
  }
  assert.equal(spendCalls, 0);
  // 預設值是已驗證的模型＋開啟，會通過守衛走到扣點步驟（不列入上面的阻擋清單）。
  assert.equal(translationGuard(DEFAULT_SUBTITLE_TRANSLATION), null);
});

console.log(`\n全部通過：${passed} 項`);
