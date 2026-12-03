// Festival theme unit tests (node --loader tsx 執行）
// 執行：npm run test:festival
// 純函式測試不需要瀏覽器；CSS/接線檢查讀原始檔確認關鍵規則與元件存在。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import {
  autoFestivalTheme,
  resolveFestivalTheme,
} from "../src/lib/festival";
import {
  FEATURED_REDEEM_CODE_SETTING_KEY,
  isRedeemCodeUsable,
} from "../src/lib/redeem-rules";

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
check("auto: 2027 農曆新年 2/1–2/20（除夕 2/5、初一 2/6、元宵 2/20）", () => {
  assert.equal(autoFestivalTheme(new Date(2027, 1, 1)), "lunar_new_year");
  assert.equal(autoFestivalTheme(new Date(2027, 1, 5)), "lunar_new_year");
  assert.equal(autoFestivalTheme(new Date(2027, 1, 6)), "lunar_new_year");
  assert.equal(autoFestivalTheme(new Date(2027, 1, 20)), "lunar_new_year");
  assert.equal(autoFestivalTheme(new Date(2027, 1, 21)), "default");
  assert.equal(autoFestivalTheme(new Date(2027, 0, 31)), "default");
});
check("auto: 農曆新年窗口只認 2027（2026 年 2 月不是自動春節）", () => {
  assert.equal(autoFestivalTheme(new Date(2026, 1, 17)), "default");
  assert.equal(autoFestivalTheme(new Date(2028, 1, 6)), "default");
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

// ---------- 橫幅限時代碼（2026-12-01：裝飾用神秘代碼已移除，代碼只
// 出現在公告橫幅，且必須是真的能兌換的代碼） ----------
check("裝飾用神秘代碼已完全移除（不得再出現假代碼行）", () => {
  assert.ok(!existsSync("src/components/FestivalCodeLayer.tsx"), "FestivalCodeLayer.tsx must be deleted");
  assert.ok(!existsSync("src/lib/festival-code.ts"), "festival-code.ts must be deleted");
  const below = readFileSync("src/components/FestivalBelowHeader.tsx", "utf-8");
  assert.ok(!below.includes("FestivalCodeLayer"), "below-header wrapper must not render the chip");
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(!css.includes(".fest-code-layer"), "no .fest-code-layer CSS left");
  for (const fake of ["npm run believe", "npm run trick-or-treat", "const gift = await wrap(idea);", "const boo = true;"]) {
    assert.ok(!below.includes(fake) && !css.includes(fake), `fake code line must be gone: ${fake}`);
  }
});
check("isRedeemCodeUsable 與 /api/redeem 相同的可用性規則", () => {
  const base = { isActive: true, expiresAt: null, maxUses: 0, usedCount: 0 };
  const now = new Date("2026-12-01T12:00:00Z");
  assert.equal(isRedeemCodeUsable(base, now), true);
  assert.equal(isRedeemCodeUsable({ ...base, isActive: false }, now), false, "停用不可兌換");
  assert.equal(isRedeemCodeUsable({ ...base, expiresAt: new Date("2026-11-30T12:00:00Z") }, now), false, "過期不可兌換");
  assert.equal(isRedeemCodeUsable({ ...base, expiresAt: new Date("2026-12-02T12:00:00Z") }, now), true, "未過期可兌換");
  assert.equal(isRedeemCodeUsable({ ...base, maxUses: 10, usedCount: 10 }, now), false, "達上限不可兌換");
  assert.equal(isRedeemCodeUsable({ ...base, maxUses: 10, usedCount: 9 }, now), true, "未達上限可兌換");
  assert.equal(isRedeemCodeUsable({ ...base, maxUses: 0, usedCount: 999 }, now), true, "無上限不受 usedCount 影響");
});
check("限時代碼指定存在 systemSettings（不改 redeem_codes 表）", () => {
  assert.equal(FEATURED_REDEEM_CODE_SETTING_KEY, "featured_redeem_code_id");
  const api = readFileSync("src/app/api/campaigns/route.ts", "utf-8");
  assert.ok(api.includes("getFeaturedRedeemCode"), "campaigns API must expose the featured code");
  assert.ok(api.includes("featuredCode"), "campaigns API must return featuredCode");
  const lib = readFileSync("src/lib/redeem.ts", "utf-8");
  assert.ok(lib.includes("isRedeemCodeUsable"), "usability check shared with /api/redeem rules");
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
    "@keyframes wiggle",
    ".animate-wiggle",
  ]) {
    assert.ok(css.includes(token), token);
  }
});
check("globals.css 有聖誕、萬聖與新春調色板覆寫", () => {
  for (const token of [
    '[data-festival="christmas"]',
    '[data-festival="halloween"]',
    '[data-festival="lunar_new_year"]',
    '[class~="bg-[#0284C7]"]',
    '[class~="text-[#0284C7]"]',
    "#1E7A4C",
    "#EA580C",
    "#B91C1C",
    "#D4AF37",
    "#D97706",
  ]) {
    assert.ok(css.includes(token), token);
  }
});
check("reduced-motion 隱藏節慶圖層", () => {
  assert.match(css, /prefers-reduced-motion[\s\S]*\.fest-decorations[\s\S]*display: none/);
  assert.ok(!css.includes(".fest-code-layer"), "decorative code chip is gone, no rule for it");
});

const layout = readFileSync("src/app/layout.tsx", "utf-8");
check("layout 接上 provider、裝飾、代碼層", () => {
  for (const token of ["FestivalThemeProvider", "FestivalDecorations", "FestivalBelowHeader", "CampaignBanner"]) {
    assert.ok(layout.includes(token), token);
  }
  // 裝飾用神秘代碼已移除：layout 裡沒有 FestivalCodeLayer。
  assert.ok(!layout.includes("FestivalCodeLayer"), "decorative code chip is gone from the layout");
});
check("layout：橫幅上方沒有會蓋住橫幅文字的裝飾，代碼只在橫幅內", () => {
  // 彩燈掛在 Header 下方（FestivalBelowHeader），橫幅本身是
  // relative z-40 不透明漸層，z-30 裝飾層畫不到它上面。
  const below = readFileSync("src/components/FestivalBelowHeader.tsx", "utf-8");
  assert.ok(below.includes('className="relative z-40 h-0"'), "below-header wrapper must be zero-height, z-40");
  assert.ok(below.includes("<ChristmasLights />"), "garland hangs below the header");
  assert.ok(!below.includes("FestivalCodeLayer"), "no decorative code chip any more");
  const lights = readFileSync("src/components/FestivalDecorations.tsx", "utf-8");
  assert.ok(!lights.includes("fixed inset-x-0 top-0 z-[60]"), "garland must not be fixed over the viewport top (it draped across the banner)");
  assert.ok(lights.includes("absolute inset-x-0 top-0"), "garland is in-flow below the header");
  // 真的限時代碼只出現在公告橫幅內（CampaignBanner），格式固定。
  const banner = readFileSync("src/components/CampaignBanner.tsx", "utf-8");
  assert.ok(banner.includes("限時代碼：${featured.code}，趕緊把握機會輸入來領取禮物"), "banner shows the real featured code in the exact format");
  assert.ok(banner.includes("featuredCode"), "banner reads the featured code from /api/campaigns");
  assert.ok(banner.includes('initialCode={featuredCode?.code ?? ""}'), "redeem modal prefills the featured code");
  assert.ok(banner.includes('key={featuredCode?.code ?? ""}'), "modal remounts when the featured code loads, so the prefill actually applies");
  const modal = readFileSync("src/components/RedeemModal.tsx", "utf-8");
  assert.ok(!modal.includes("setCode(initialCode)"), "modal must not sync initialCode in an effect (react-hooks/set-state-in-effect)");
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
  assert.ok(css.includes('[data-festival="lunar_new_year"] .text-shimmer { background-image: linear-gradient('));
  assert.ok(!css.includes('[data-festival="christmas"] .text-shimmer { background:'), "background 簡寫會把 background-clip 重置回 border-box，標題變成實色色塊");
  assert.ok(!css.includes('[data-festival="halloween"] .text-shimmer { background:'), "background 簡寫會把 background-clip 重置回 border-box，標題變成實色色塊");
  assert.ok(!css.includes('[data-festival="lunar_new_year"] .text-shimmer { background:'), "background 簡寫會把 background-clip 重置回 border-box，標題變成實色色塊");
});
check("CSS: 整頁背景跟隨主題（body + 白色區塊 + 點陣格 + 頁首）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('html[data-festival="christmas"] body { background-color: #E7F3EC; }'));
  assert.ok(css.includes('html[data-festival="halloween"] body { background-color: #FBF0E4; }'));
  assert.ok(css.includes('html[data-festival="lunar_new_year"] body { background-color: #FCEEE4; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="bg-white"]:not([class*="rounded-"])'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="bg-white"]:not([class*="rounded-"])'));
  assert.ok(css.includes('[data-festival="christmas"] .bg-grid { background-image: radial-gradient(#B7D9C2'));
  assert.ok(css.includes('[data-festival="halloween"] .bg-grid { background-image: radial-gradient(#F0C391'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] .bg-grid { background-image: radial-gradient(#EFC08F'));
  assert.ok(css.includes('[data-festival="christmas"] header[class~="bg-white/95"]'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] header[class~="bg-white/95"]'));
});
check("CSS: ULTIMATE 深藍/青色識別跟隨主題（聖誕常綠＋金、萬聖橘＋琥珀、新春紅＋金）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('[data-festival="christmas"] [class~="from-slate-900"] { --tw-gradient-from: #14532D; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="bg-cyan-400"] { background-color: #D4AF37; }'));
  assert.ok(css.includes('[data-festival="halloween"] [class~="from-slate-900"] { --tw-gradient-from: #7C2D12; }'));
  assert.ok(css.includes('[data-festival="halloween"] [class~="bg-cyan-400"] { background-color: #F59E0B; }'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="from-slate-900"] { --tw-gradient-from: #7F1D1D; }'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="bg-cyan-400"] { background-color: #D97706; }'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="text-cyan-300"] { color: #FDE68A; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="to-[#7C3AED]"] { --tw-gradient-to: #D4AF37; }'), "活動橫幅浮動按鈕的紫色端點也要跟主題");
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="to-[#7C3AED]"] { --tw-gradient-to: #D97706; }'), "活動橫幅浮動按鈕的紫色端點也要跟主題");
});

const decorations = readFileSync("src/components/FestivalDecorations.tsx", "utf-8");
check("decorations 在預設主題時什麼都不渲染", () => {
  assert.ok(decorations.includes('if (themeKey === "default") return null;'));
});
check("decorations 用 SVG 南瓜/蝙蝠/蜘蛛網，不用 emoji 做聖誕萬聖；聖誕樹已移除", () => {
  // 2026-12-03：聖誕樹整組移除（Wei：聖誕樹不好看）。聖誕節只留飄雪＋
  // 燈串＋花圈；萬聖節的南瓜/蝙蝠/蜘蛛網不受影響。
  for (const token of ["Pumpkin", "Bat", "Cobweb", "ChristmasLights"]) {
    assert.ok(decorations.includes(token), token);
  }
  assert.ok(!decorations.includes("ChristmasTree"), "ChristmasTree must be gone (removed 2026-12-03)");
  assert.ok(!decorations.includes('polygon points="60,4'), "no tree SVG polygons may remain");
  assert.ok(!decorations.includes("🎄"), "christmas emoji must be gone");
  assert.ok(!decorations.includes("🎃"), "halloween emoji must be gone");
  assert.ok(!decorations.includes("🦇"), "bat emoji must be gone");
  assert.ok(!decorations.includes("👻"), "ghost emoji must be gone");
});

// ---------- 主題全站覆蓋（2026-12-02：登入/註冊頁也要一起換） ----------
// 琥珀/金色系（#F59E0B 按鈕、#FDE68A 邊框、#FFF8E1 輸入底、#B45309
// 連結）是登入、註冊、忘記密碼、儀表板、管理後台、回饋表單、FAQ、
// 禮物頁共用的第二主色，之前完全沒有節慶覆寫——那些頁面在任何主題
// 下都是同一個琥珀色，看起來只有半個網站換了主題。
check("CSS: 琥珀/金色系跟隨主題（登入/註冊/儀表板/管理後台/回饋/禮物）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  const expected: Array<[string, string, string]> = [
    // [theme, token, value]
    ["christmas", 'bg-[#F59E0B]', "#1E7A4C"],
    ["halloween", 'bg-[#F59E0B]', "#EA580C"],
    ["lunar_new_year", 'bg-[#F59E0B]', "#B91C1C"],
    ["christmas", 'border-[#FDE68A]', "#BBF7D0"],
    ["halloween", 'border-[#FDE68A]', "#FED7AA"],
    ["lunar_new_year", 'border-[#FDE68A]', "#FECACA"],
    ["christmas", 'bg-[#FFF8E1]', "#F0FDF4"],
    ["halloween", 'bg-[#FFF8E1]', "#FFF7ED"],
    ["lunar_new_year", 'bg-[#FFF8E1]', "#FEF2F2"],
    ["christmas", 'text-[#B45309]', "#166534"],
    ["halloween", 'text-[#B45309]', "#9A3412"],
    ["lunar_new_year", 'text-[#B45309]', "#7F1D1D"],
    ["christmas", 'accent-[#F59E0B]', "#1E7A4C"],
    ["halloween", 'accent-[#F59E0B]', "#EA580C"],
    ["lunar_new_year", 'accent-[#F59E0B]', "#B91C1C"],
    ["christmas", 'focus:border-[#F59E0B]', "#1E7A4C"],
    ["halloween", 'focus:border-[#F59E0B]', "#EA580C"],
    ["lunar_new_year", 'focus:border-[#F59E0B]', "#B91C1C"],
  ];
  for (const [theme, token, value] of expected) {
    assert.ok(
      css.includes(`[data-festival="${theme}"] [class~="${token}"]`),
      `${theme} ${token} must be remapped`,
    );
    assert.ok(css.includes(value), `${theme} ${token} must use ${value}`);
  }
  // 按鈕 hover（深色）與淺色面板也要跟著換。
  assert.ok(css.includes('[data-festival="christmas"] [class~="hover:bg-[#D97706]"]:hover { background-color: #166534; }'));
  assert.ok(css.includes('[data-festival="halloween"] [class~="bg-[#D97706]"] { background-color: #9A3412; }'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="text-[#D97706]"] { color: #7F1D1D; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="bg-[#FFFBEB]"] { background-color: #F0FDF4; }'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="bg-[#FFF3CD]"] { background-color: #FEE2E2; }'));
  assert.ok(css.includes('[data-festival="halloween"] [class~="text-[#92400E]"] { color: #7C2D12; }'));
});
check("CSS: 全幅淺色區塊與 layout 底色跟隨主題（首頁/價目表/管理後台）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('[data-festival="christmas"] [class~="bg-[#F8FAFC]"] { background-color: #E7F3EC; }'));
  assert.ok(css.includes('[data-festival="halloween"] [class~="bg-[#F8FAFC]"] { background-color: #FBF0E4; }'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="bg-[#F8FAFC]"] { background-color: #FCEEE4; }'));
  assert.ok(css.includes('[data-festival="christmas"] [class~="hover:bg-[#F1F5F9]"]:hover { background-color: #DCFCE7; }'));
  assert.ok(css.includes('[data-festival="lunar_new_year"] [class~="hover:bg-[#F1F5F9]"]:hover { background-color: #FEE2E2; }'));
});
check("auth 頁在 root layout 的 provider 內（沒有自己的 layout 繞過主題）", () => {
  assert.throws(() => readFileSync("src/app/login/layout.tsx", "utf-8"));
  assert.throws(() => readFileSync("src/app/register/layout.tsx", "utf-8"));
  assert.throws(() => readFileSync("src/app/forgot-password/layout.tsx", "utf-8"));
  for (const p of ["login", "register", "forgot-password"]) {
    const src = readFileSync(`src/app/${p}/page.tsx`, "utf-8");
    assert.ok(src.includes('bg-[#F59E0B]'), `${p} submit button uses the remapped amber token`);
    assert.ok(src.includes('border-[#FDE68A]'), `${p} card/input uses the remapped amber border token`);
  }
});
check("forgot-password 提示用深色文字（淺紅/淺綠字在淺底上看不清）", () => {
  const src = readFileSync("src/app/forgot-password/page.tsx", "utf-8");
  assert.ok(!src.includes("text-red-200"), "light red text on a light red background is unreadable");
  assert.ok(!src.includes("text-emerald-200"), "light green text on a light green background is unreadable");
  assert.ok(src.includes("text-red-700"), "error must use the dark red text like login/register");
  assert.ok(src.includes("text-emerald-700"), "success must use the dark green text like login/register");
});
check("自訂 404 頁存在且用主題主色按鈕", () => {
  const src = readFileSync("src/app/not-found.tsx", "utf-8");
  assert.ok(src.includes('bg-[#0284C7]'), "404 button uses the remapped sky-blue token");
  assert.ok(src.includes('href="/"'), "404 links back home");
});

console.log(`\nAll ${passed} festival checks passed.`);
