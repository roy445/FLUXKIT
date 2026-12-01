// Festival theme unit tests (node --loader tsx 執行）
// 執行：npm run test:festival
// 純函式測試不需要瀏覽器；CSS/接線檢查讀原始檔確認關鍵規則與元件存在。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  autoFestivalTheme,
  resolveFestivalTheme,
} from "../src/lib/festival";
import {
  CODE_SNIPPETS,
  FIRST_DELAY_MS,
  MAX_INTERVAL_MS,
  MAX_VISIBLE_MS,
  MIN_INTERVAL_MS,
  MIN_VISIBLE_MS,
  snippetsFor,
} from "../src/lib/festival-code";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

// ---------- 日期自動排程（與 WEIYUEN.DEV 相同） ----------
check("auto: 萬聖節 10/1–10/31", () => {
  assert.equal(autoFestivalTheme(new Date(2026, 9, 1)), "halloween");
  assert.equal(autoFestivalTheme(new Date(2026, 9, 31)), "halloween");
  assert.equal(autoFestivalTheme(new Date(2026, 8, 30)), "default");
});
check("auto: 聖誕節 12/1–12/26", () => {
  assert.equal(autoFestivalTheme(new Date(2026, 11, 1)), "christmas");
  assert.equal(autoFestivalTheme(new Date(2026, 11, 26)), "christmas");
  assert.equal(autoFestivalTheme(new Date(2026, 11, 27)), "default");
});
check("auto: 其他日期是預設主題", () => {
  assert.equal(autoFestivalTheme(new Date(2026, 5, 15)), "default");
  assert.equal(autoFestivalTheme(new Date(2027, 0, 1)), "default");
});

// ---------- 主題解析（管理員限定，無訪客選擇） ----------
// 解析順序：管理員設定的伺服器主題 → 日期自動排程 → 預設主題。
check("resolve: 管理員設定的伺服器主題優先", () => {
  assert.equal(resolveFestivalTheme("lunar_new_year", new Date(2026, 5, 1)), "lunar_new_year");
  assert.equal(resolveFestivalTheme("halloween", new Date(2026, 5, 1)), "halloween");
  assert.equal(resolveFestivalTheme("black_friday", new Date(2026, 5, 1)), "black_friday");
  assert.equal(resolveFestivalTheme("christmas", new Date(2026, 9, 15)), "christmas");
});
check("resolve: 伺服器是預設（或未回應）時退回日期排程", () => {
  assert.equal(resolveFestivalTheme("default", new Date(2026, 11, 10)), "christmas");
  assert.equal(resolveFestivalTheme(null, new Date(2026, 11, 10)), "christmas");
  assert.equal(resolveFestivalTheme("default", new Date(2026, 5, 1)), "default");
  assert.equal(resolveFestivalTheme(null, new Date(2026, 9, 20)), "halloween");
});

// ---------- 神秘代碼 ----------
check("code snippets 是全英文、非空、長度合理", () => {
  for (const [theme, lines] of Object.entries(CODE_SNIPPETS)) {
    assert.ok(lines.length >= 3, theme);
    for (const line of lines) {
      assert.ok(line.trim().length > 0, line);
      assert.ok(line.length <= 60, line);
      assert.ok(!/[^\x00-\x7F]/.test(line), `non-ASCII in: ${line}`);
    }
  }
});
check("snippetsFor 回傳對應主題的句子", () => {
  assert.deepEqual(snippetsFor("halloween"), CODE_SNIPPETS.halloween);
  assert.deepEqual(snippetsFor("christmas"), CODE_SNIPPETS.christmas);
  assert.deepEqual(snippetsFor("default"), CODE_SNIPPETS.christmas);
});
check("code timing 常數合理", () => {
  assert.equal(FIRST_DELAY_MS, 9000);
  assert.equal(MIN_INTERVAL_MS, 25000);
  assert.equal(MAX_INTERVAL_MS, 40000);
  assert.equal(MIN_VISIBLE_MS, 4000);
  assert.equal(MAX_VISIBLE_MS, 6000);
  assert.ok(MIN_INTERVAL_MS < MAX_INTERVAL_MS);
  assert.ok(MIN_VISIBLE_MS < MAX_VISIBLE_MS);
});

// ---------- CSS / 接線（原始檔檢查） ----------
const css = readFileSync("src/app/globals.css", "utf-8");
check("globals.css 有節慶 keyframes 與 class", () => {
  for (const token of [
    "@keyframes fest-snow-fall",
    "@keyframes fest-snow-sway",
    "@keyframes fest-twinkle",
    "@keyframes fest-bat-fly",
    "@keyframes fest-bat-flap",
    ".fest-snow",
    ".fest-bat",
    ".fest-code-layer",
    "@keyframes wiggle",
    ".animate-wiggle",
  ]) {
    assert.ok(css.includes(token), token);
  }
});
check("globals.css 有聖誕與萬聖調色板覆寫", () => {
  for (const token of [
    '[data-festival="christmas"]',
    '[data-festival="halloween"]',
    '[class~="bg-[#0284C7]"]',
    '[class~="text-[#0284C7]"]',
    "#1E7A4C",
    "#EA580C",
    "#D4AF37",
  ]) {
    assert.ok(css.includes(token), token);
  }
});
check("reduced-motion 隱藏節慶圖層", () => {
  assert.match(css, /prefers-reduced-motion[\s\S]*\.fest-decorations[\s\S]*display: none/);
  assert.match(css, /prefers-reduced-motion[\s\S]*\.fest-code-layer[\s\S]*display: none/);
});

const layout = readFileSync("src/app/layout.tsx", "utf-8");
check("layout 接上 provider、裝飾、代碼層", () => {
  for (const token of ["FestivalThemeProvider", "FestivalDecorations", "FestivalCodeLayer", "CampaignBanner"]) {
    assert.ok(layout.includes(token), token);
  }
});

const header = readFileSync("src/components/Header.tsx", "utf-8");
check("header 沒有任何節慶主題控制（管理員限定）", () => {
  assert.ok(!header.includes("FestivalPicker"), "desktop picker must be gone");
  assert.ok(!header.includes("FESTIVAL_PICKER_OPTIONS"), "mobile picker options must be gone");
  assert.ok(!header.includes("節慶主題"), "mobile picker section must be gone");
  assert.ok(!header.includes("useFestivalTheme"), "header must not read the theme context");
});
check("選擇器元件已刪除，provider 清除舊 localStorage 選擇", () => {
  assert.throws(() => readFileSync("src/components/FestivalPicker.tsx", "utf-8"));
  const provider = readFileSync("src/components/FestivalThemeProvider.tsx", "utf-8");
  assert.ok(provider.includes("removeItem(FESTIVAL_CHOICE_STORAGE_KEY)"));
  assert.ok(!provider.includes("setChoice"), "provider must not expose a choice setter");
});

// ---------- 主題 CSS 回歸（2026-12-01 實機驗出：background 簡寫會重置 background-clip: text） ----------
check("CSS: text-shimmer 節慶覆寫必須用 background-image（不得用 background 簡寫）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('[data-festival="christmas"] .text-shimmer { background-image: linear-gradient('));
  assert.ok(css.includes('[data-festival="halloween"] .text-shimmer { background-image: linear-gradient('));
  assert.ok(!css.includes('[data-festival="christmas"] .text-shimmer { background:'), "background 簡寫會把 background-clip 重置回 border-box，標題變成實色色塊");
  assert.ok(!css.includes('[data-festival="halloween"] .text-shimmer { background:'), "background 簡寫會把 background-clip 重置回 border-box，標題變成實色色塊");
});
check("CSS: 整頁背景跟隨主題（body + 白色區塊 + 點陣格 + 頁首）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('html[data-festival="christmas"] body { background-color: #E7F3EC; }'));
  assert.ok(css.includes('html[data-festival="halloween"] body { background-color: #FBF0E4; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="bg-white"]:not([class*="rounded-"])'));
  assert.ok(css.includes('[data-festival="christmas"] .bg-grid { background-image: radial-gradient(#B7D9C2'));
  assert.ok(css.includes('[data-festival="halloween"] .bg-grid { background-image: radial-gradient(#F0C391'));
  assert.ok(css.includes('[data-festival="christmas"] header[class~="bg-white/95"]'));
});
check("CSS: ULTIMATE 深藍/青色識別跟隨主題（聖誕常綠＋金、萬聖橘＋琥珀）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('[data-festival="christmas"] [class~="from-slate-900"] { --tw-gradient-from: #14532D; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="bg-cyan-400"] { background-color: #D4AF37; }'));
  assert.ok(css.includes('[data-festival="halloween"] [class~="from-slate-900"] { --tw-gradient-from: #7C2D12; }'));
  assert.ok(css.includes('[data-festival="halloween"] [class~="bg-cyan-400"] { background-color: #F59E0B; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="to-[#7C3AED]"] { --tw-gradient-to: #D4AF37; }'), "活動橫幅浮動按鈕的紫色端點也要跟主題");
});

const decorations = readFileSync("src/components/FestivalDecorations.tsx", "utf-8");
check("decorations 在預設主題時什麼都不渲染", () => {
  assert.ok(decorations.includes('if (themeKey === "default") return null;'));
});
check("decorations 用 SVG 樹/南瓜/蝙蝠/蜘蛛網，不用 emoji 做聖誕萬聖", () => {
  for (const token of ["ChristmasTree", "Pumpkin", "Bat", "Cobweb", "ChristmasLights"]) {
    assert.ok(decorations.includes(token), token);
  }
  assert.ok(!decorations.includes("🎄"), "christmas emoji must be gone");
  assert.ok(!decorations.includes("🎃"), "halloween emoji must be gone");
  assert.ok(!decorations.includes("🦇"), "bat emoji must be gone");
  assert.ok(!decorations.includes("👻"), "ghost emoji must be gone");
});

console.log(`\nAll ${passed} festival checks passed.`);
