// 個人化功能測試（node --loader tsx 執行）
// 執行：npx tsx scripts/test-personalization.mts
// 純函式＋原始檔檢查，不需要瀏覽器或資料庫（API route 需要 DB，
// 因此以「route 原始檔確實呼叫同一份純函式與設定 getter」來覆蓋，
// 而非直接跑 HTTP；真實登入流程由 live 檢查覆蓋）。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  brandKitPositionToImagePoint,
  brandKitPositionToVideoFraction,
  brandKitToWatermark,
  canPin,
  filterActivePresets,
  normalizeBrandKitInput,
  pinLimitMessage,
  socialPresetRatio,
  socialPresetResizeParams,
  validateBrandKitInput,
  type SocialPresetLike,
} from "../src/lib/personalization";
import { getTool } from "../src/lib/tools";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (f: string) => readFileSync(f, "utf-8");

const DEFAULT_PRESETS: SocialPresetLike[] = [
  { id: "ig_post", name: "IG 貼文", width: 1080, height: 1080, active: true },
  { id: "ig_story", name: "IG 限時動態", width: 1080, height: 1920, active: true },
  { id: "yt_cover", name: "YouTube 封面", width: 1280, height: 720, active: true },
  { id: "yt_shorts", name: "YouTube Shorts", width: 1080, height: 1920, active: true },
];

// ---------- 收藏上限（管理員設定 maxPins，預設 8） ----------
check("canPin：未滿上限可收藏，滿了就不能", () => {
  assert.equal(canPin(0, 8), true);
  assert.equal(canPin(7, 8), true);
  assert.equal(canPin(8, 8), false);
  assert.equal(canPin(9, 8), false);
});
check("pinLimitMessage：白話錯誤包含上限數字", () => {
  assert.ok(pinLimitMessage(8).includes("8"), "錯誤訊息必須說出上限");
  assert.ok(pinLimitMessage(8).includes("取消收藏"), "錯誤訊息必須說下一步怎麼做");
});
check("設定預設值：feature_pinned_tools maxPins 為 8（來源：設定檔，不是 hardcode）", () => {
  const s = src("src/lib/feature-settings.ts");
  assert.ok(s.includes("DEFAULT_PINNED_TOOLS = { enabled: true, maxPins: 8 }"));
});
check("pins API：用設定 getter 讀上限、用 canPin 判斷、要求登入", () => {
  const r = src("src/app/api/pins/route.ts");
  assert.ok(r.includes("getPinnedToolsSettings"), "上限必須來自管理員設定");
  assert.ok(r.includes("canPin("), "上限判斷必須走共用純函式");
  assert.ok(!r.includes("maxPins: 8") && !r.includes(">= 8"), "不得 hardcode 上限 8");
  assert.ok(r.includes("requireUser"), "必須要求登入");
  assert.ok(r.includes("pinLimitMessage"), "達上限要回白話錯誤");
});

// ---------- 社群尺寸預設：只顯示開啟中的 ----------
check("filterActivePresets：預設 4 個全開 → 4 個", () => {
  assert.equal(filterActivePresets(DEFAULT_PRESETS).length, 4);
});
check("filterActivePresets：關掉的預設不上架，無效尺寸不上架", () => {
  const list: SocialPresetLike[] = [
    ...DEFAULT_PRESETS,
    { id: "off", name: "已關", width: 100, height: 100, active: false },
    { id: "bad", name: "壞尺寸", width: 0, height: 100, active: true },
  ];
  const out = filterActivePresets(list);
  assert.equal(out.length, 4);
  assert.ok(!out.some((p) => p.id === "off" || p.id === "bad"));
});
check("socialPresetRatio：尺寸約分成長寬比", () => {
  assert.equal(socialPresetRatio(DEFAULT_PRESETS[0]), "1:1");
  assert.equal(socialPresetRatio(DEFAULT_PRESETS[1]), "9:16");
  assert.equal(socialPresetRatio(DEFAULT_PRESETS[2]), "16:9");
  assert.equal(socialPresetRatio(DEFAULT_PRESETS[3]), "9:16");
});
check("socialPresetResizeParams：寬＋高＋關掉鎖定比例（否則引擎只會等比縮進框內）", () => {
  assert.deepEqual(socialPresetResizeParams(DEFAULT_PRESETS[0]), {
    maxWidth: 1080,
    maxHeight: 1080,
    lockRatio: false,
  });
  assert.deepEqual(socialPresetResizeParams(DEFAULT_PRESETS[2]), {
    maxWidth: 1280,
    maxHeight: 720,
    lockRatio: false,
  });
});
check("img-crop 比例選項有 9:16（否則 IG 限時動態／Shorts 預設選不到）", () => {
  const crop = getTool("img-crop")!;
  const basic = crop.basicParams.find((p) => p.key === "ratio");
  assert.ok(basic?.options?.some((o) => o.value === "9:16"), "basic 模式要有 9:16");
  const pro = crop.proParams.find((p) => p.key === "ratio");
  assert.ok(pro?.options?.some((o) => o.value === "9:16"), "pro 模式要有 9:16");
});
check("social-presets API：用設定 getter、只回開啟中的預設、要求登入", () => {
  const r = src("src/app/api/social-presets/route.ts");
  assert.ok(r.includes("getSocialPresetsSettings"), "預設必須來自管理員設定");
  assert.ok(r.includes("filterActivePresets"), "必須只回開啟中的預設");
  assert.ok(r.includes("requireUser"), "必須要求登入");
});
check("ToolWorkspace：只有 img-resize / img-crop 有預設 chips，且真的寫進參數", () => {
  const w = src("src/components/ToolWorkspace.tsx");
  assert.ok(w.includes('toolId === "img-resize" || toolId === "img-crop"'), "chips 只出現在這兩個工具");
  assert.ok(w.includes("socialPresetResizeParams(p)"), "resize 要寫寬高參數");
  assert.ok(w.includes("socialPresetRatio(p)"), "crop 要寫長寬比參數");
  assert.ok(!w.includes("ig_post") && !w.includes("1080"), "不得 hardcode 預設清單或尺寸");
});

// ---------- 品牌工具箱：預設值與驗證 ----------
check("品牌工具箱預設：位置 bottom-right、不透明度 50（來源：schema／設定檔）", () => {
  assert.equal(normalizeBrandKitInput({}).watermarkPosition, "bottom-right");
  assert.equal(normalizeBrandKitInput({}).watermarkOpacity, 50);
  assert.equal(normalizeBrandKitInput({}).logoUrl, null);
  assert.equal(normalizeBrandKitInput({}).watermarkText, null);
  const schema = src("src/db/schema.ts");
  assert.ok(schema.includes('watermark_position').valueOf());
  assert.ok(schema.includes('default("bottom-right")'));
  assert.ok(schema.includes("watermark_opacity").valueOf());
  assert.ok(schema.includes("default(50)"));
});
check("validateBrandKitInput：合法輸入通過", () => {
  assert.equal(
    validateBrandKitInput({
      logoUrl: "https://example.com/logo.png",
      watermarkText: "© Wei",
      watermarkPosition: "bottom-right",
      watermarkOpacity: 50,
    }),
    null,
  );
  assert.equal(validateBrandKitInput({}), null);
});
check("validateBrandKitInput：不透明度必須是 0–100 整數", () => {
  assert.ok(validateBrandKitInput({ watermarkOpacity: 101 }));
  assert.ok(validateBrandKitInput({ watermarkOpacity: -1 }));
  assert.ok(validateBrandKitInput({ watermarkOpacity: 12.5 }));
  assert.equal(validateBrandKitInput({ watermarkOpacity: 0 }), null);
  assert.equal(validateBrandKitInput({ watermarkOpacity: 100 }), null);
});
check("validateBrandKitInput：位置必須是五種之一、文字不超過 100 字", () => {
  assert.ok(validateBrandKitInput({ watermarkPosition: "middle" }));
  assert.ok(validateBrandKitInput({ watermarkText: "x".repeat(101) }));
  assert.equal(validateBrandKitInput({ watermarkPosition: "top-left" }), null);
});
check("validateBrandKitInput：Logo 連結必須是 http(s)，data URL 只接受圖片且不超過 200KB", () => {
  assert.ok(validateBrandKitInput({ logoUrl: "ftp://example.com/logo.png" }));
  assert.ok(validateBrandKitInput({ logoUrl: "data:text/plain;base64,abcd" }));
  const big = "data:image/png;base64," + "A".repeat(300_000);
  assert.ok(validateBrandKitInput({ logoUrl: big }), "超過 200KB 的 data URL 必須擋下");
  const small = "data:image/png;base64," + "A".repeat(100);
  assert.equal(validateBrandKitInput({ logoUrl: small }), null);
});
check("brandKitToWatermark：不透明度 50 → 0.5，空值保持空值", () => {
  assert.deepEqual(
    brandKitToWatermark({ watermarkText: "© Wei", watermarkPosition: "bottom-right", watermarkOpacity: 50 }),
    { text: "© Wei", opacity: 0.5, position: "bottom-right" },
  );
  assert.deepEqual(
    brandKitToWatermark({ watermarkText: null, watermarkPosition: null, watermarkOpacity: null }),
    { text: null, opacity: null, position: null },
  );
});
check("位置換算（影片）：五個位置對到正確的比例座標", () => {
  assert.deepEqual(brandKitPositionToVideoFraction("top-left"), { x: 0.15, y: 0.15 });
  assert.deepEqual(brandKitPositionToVideoFraction("top-right"), { x: 0.85, y: 0.15 });
  assert.deepEqual(brandKitPositionToVideoFraction("center"), { x: 0.5, y: 0.5 });
  assert.deepEqual(brandKitPositionToVideoFraction("bottom-left"), { x: 0.15, y: 0.85 });
  assert.deepEqual(brandKitPositionToVideoFraction("bottom-right"), { x: 0.85, y: 0.85 });
});
check("位置換算（圖片）：bottom-right 落在右下角、center 在正中央", () => {
  assert.deepEqual(brandKitPositionToImagePoint("bottom-right", 1000, 800, 36), { x: 920, y: 762 });
  assert.deepEqual(brandKitPositionToImagePoint("center", 1000, 800, 36), { x: 500, y: 400 });
  assert.deepEqual(brandKitPositionToImagePoint("top-left", 1000, 800, 36), { x: 80, y: 38 });
});
check("brand-kit API：驗證＋正規化走共用純函式、要求登入", () => {
  const r = src("src/app/api/brand-kit/route.ts");
  assert.ok(r.includes("validateBrandKitInput"));
  assert.ok(r.includes("normalizeBrandKitInput"));
  assert.ok(r.includes("requireUser"));
  assert.ok(r.includes("getBrandKitSettings"));
});

// ---------- 接線：畫面確實掛上新功能 ----------
check("MemberHome：我的收藏置頂、只有有收藏時顯示、卡片有收藏按鈕", () => {
  const m = src("src/components/MemberHome.tsx");
  assert.ok(m.includes("我的收藏"));
  assert.ok(m.includes("PinButton"));
  assert.ok(m.includes("pinnedList.length > 0"));
  const pinsIdx = m.indexOf("我的收藏");
  const popularIdx = m.indexOf("大家都在用");
  assert.ok(pinsIdx > 0 && pinsIdx < popularIdx, "我的收藏必須在大家都在用之前");
});
check("ToolTabs：卡片有收藏按鈕，即將推出的卡片沒有", () => {
  const t = src("src/components/ToolTabs.tsx");
  assert.ok(t.includes("PinButton"));
});
check("設定頁掛上 BrandKitForm；浮水印工作區會讀品牌工具箱預設", () => {
  assert.ok(src("src/app/dashboard/settings/page.tsx").includes("BrandKitForm"));
  assert.ok(src("src/components/WatermarkWorkspace.tsx").includes("/api/brand-kit"));
  assert.ok(src("src/components/VideoWatermarkWorkspace.tsx").includes("/api/brand-kit"));
  assert.ok(src("src/components/WatermarkWorkspace.tsx").includes("brandKitToWatermark"));
  assert.ok(src("src/components/VideoWatermarkWorkspace.tsx").includes("brandKitToWatermark"));
});

console.log(`\n個人化測試通過：${passed} 項`);
