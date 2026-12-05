// Festival theme unit tests (node --loader tsx 執行）
// 執行：npm run test:festival
// 純函式測試不需要瀏覽器；CSS/接線檢查讀原始檔確認關鍵規則與元件存在。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import {
  FESTIVAL_SCHEDULE_OVERRIDES_KEY,
  autoFestivalTheme,
  defaultFestivalWindows,
  getFestivalCountdown,
  getFestivalSchedule,
  getNextScheduleEvent,
  parseScheduleOverrides,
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
check("CSS: 整頁背景跟隨主題（body + 點陣格 + 頁首；白色段落帶保持白色）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('html[data-festival="christmas"] body { background-color: #E7F3EC; }'));
  assert.ok(css.includes('html[data-festival="halloween"] body { background-color: #FBF0E4; }'));
  assert.ok(css.includes('html[data-festival="lunar_new_year"] body { background-color: #FCEEE4; }'));
  // 白色全寬段落帶刻意不改成頁面底色（2026-12-03 P3）：舊規則讓首頁
  // 每個段落都變成同一片薄荷綠、整頁沒有節奏；白帶與底色交替才有節奏。
  assert.ok(!css.includes('[class~="bg-white"]:not([class*="rounded-"])'), "bg-white bands must stay white");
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

// ---------- 主題排程管理（2026-12-03：後台可延長/縮短窗口，不用改程式） ----------
check("排程覆寫：延長聖誕節窗口到 12/31", () => {
  const ov = { christmas: { start: "2026-12-01", end: "2026-12-31" } };
  assert.equal(autoFestivalTheme(new Date(2026, 11, 27), ov), "christmas");
  assert.equal(autoFestivalTheme(new Date(2026, 11, 31), ov), "christmas");
  assert.equal(autoFestivalTheme(new Date(2027, 0, 1), ov), "default");
  // 覆寫只對該年份生效：2027 年聖誕節還是預設窗口。
  assert.equal(autoFestivalTheme(new Date(2027, 11, 30), ov), "default");
  assert.equal(resolveFestivalTheme("default", new Date(2026, 11, 27), ov), "christmas");
});
check("排程覆寫：縮短聖誕節窗口到 12/20", () => {
  const ov = { christmas: { start: "2026-12-01", end: "2026-12-20" } };
  assert.equal(autoFestivalTheme(new Date(2026, 11, 20), ov), "christmas");
  assert.equal(autoFestivalTheme(new Date(2026, 11, 21), ov), "default");
});
check("排程覆寫：解析只留有效窗口（未知主題/壞日期/開始晚於結束都丟棄）", () => {
  assert.deepEqual(parseScheduleOverrides(null), {});
  assert.deepEqual(parseScheduleOverrides("nope"), {});
  assert.deepEqual(
    parseScheduleOverrides({
      christmas: { start: "2026-12-01", end: "2026-12-31" },
      black_friday: { start: "2026-11-20", end: "2026-11-30" },
      halloween: { start: "2026-13-01", end: "2026-10-31" },
      lunar_new_year: { start: "2027-02-20", end: "2027-02-01" },
    }),
    { christmas: { start: "2026-12-01", end: "2026-12-31" } },
  );
  assert.equal(FESTIVAL_SCHEDULE_OVERRIDES_KEY, "festival_schedule_overrides");
});
check("排程表：預設窗口正確，覆寫標示正確", () => {
  const rows = getFestivalSchedule({}, new Date(2026, 11, 3));
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(byKey.halloween.start, "2026-10-01");
  assert.equal(byKey.halloween.end, "2026-10-31");
  assert.equal(byKey.christmas.start, "2026-12-01");
  assert.equal(byKey.christmas.end, "2026-12-26");
  assert.equal(byKey.christmas.isActive, true);
  assert.equal(byKey.christmas.isOverridden, false);
  assert.equal(byKey.lunar_new_year.start, "2027-02-01");
  assert.equal(byKey.lunar_new_year.end, "2027-02-20");
  const ovRows = getFestivalSchedule(
    { christmas: { start: "2026-12-01", end: "2026-12-31" } },
    new Date(2026, 11, 3),
  );
  const ovXmas = ovRows.find((r) => r.key === "christmas")!;
  assert.equal(ovXmas.end, "2026-12-31");
  assert.equal(ovXmas.isOverridden, true);
  // 預設窗口本身：2028 年沒有農曆新年窗口（要另外加或由管理員覆寫）。
  assert.equal(defaultFestivalWindows(2028).some((w) => w.key === "lunar_new_year"), false);
});
check("下一個排程事件：進行中取結束日，結束後取下一個開始日", () => {
  const e1 = getNextScheduleEvent(new Date(2026, 11, 20), {});
  assert.equal(e1?.key, "christmas");
  assert.equal(e1?.kind, "end");
  assert.equal(e1?.date, "2026-12-26");
  const e2 = getNextScheduleEvent(new Date(2026, 11, 27), {});
  assert.equal(e2?.key, "lunar_new_year");
  assert.equal(e2?.kind, "start");
  assert.equal(e2?.date, "2027-02-01");
});

// ---------- 節慶倒數（橫幅跟著排程窗口倒數） ----------
check("倒數：進行中算到窗口結束（還剩幾天；最後一天是 0）", () => {
  assert.deepEqual(getFestivalCountdown(new Date(2026, 11, 22), "christmas"), {
    state: "active",
    label: "聖誕節",
    daysLeft: 4,
    end: "2026-12-26",
  });
  assert.deepEqual(getFestivalCountdown(new Date(2026, 11, 26), "christmas"), {
    state: "active",
    label: "聖誕節",
    daysLeft: 0,
    end: "2026-12-26",
  });
  assert.deepEqual(getFestivalCountdown(new Date(2027, 1, 10), "lunar_new_year"), {
    state: "active",
    label: "農曆新年",
    daysLeft: 10,
    end: "2027-02-20",
  });
});
check("倒數：未開始算到下一個窗口開始；沒有窗口就不顯示", () => {
  assert.deepEqual(getFestivalCountdown(new Date(2026, 10, 20), "christmas"), {
    state: "upcoming",
    label: "聖誕節",
    daysUntilStart: 11,
    start: "2026-12-01",
  });
  assert.equal(getFestivalCountdown(new Date(2026, 11, 22), "default"), null);
  assert.equal(getFestivalCountdown(new Date(2026, 11, 22), "black_friday"), null);
  // 2027 農曆新年結束後、沒有 2028 窗口，就沒有倒數。
  assert.equal(getFestivalCountdown(new Date(2027, 1, 21), "lunar_new_year"), null);
  // 覆寫會跟著延長倒數。
  assert.deepEqual(
    getFestivalCountdown(new Date(2026, 11, 30), "christmas", {
      christmas: { start: "2026-12-01", end: "2026-12-31" },
    }),
    { state: "active", label: "聖誕節", daysLeft: 1, end: "2026-12-31" },
  );
});

// ---------- /api/festival 接線（排程＋倒數＋恢復自動排程） ----------
check("API：GET 回傳生效主題、排程、倒數、下一個事件（台北日期）", () => {
  const api = readFileSync("src/app/api/festival/route.ts", "utf-8");
  assert.ok(api.includes("effectiveTheme"), "GET must return the resolved effective theme");
  assert.ok(api.includes("getFestivalSchedule"), "GET must return the schedule table");
  assert.ok(api.includes("getFestivalCountdown"), "GET must return the banner countdown");
  assert.ok(api.includes("getNextScheduleEvent"), "GET must return the next schedule event");
  assert.ok(api.includes("taipeiISODate"), "schedule boundaries must use Taipei dates, not UTC");
  assert.ok(api.includes("FESTIVAL_SCHEDULE_OVERRIDES_KEY"), "overrides must live in systemSettings");
});
check("API：POST 支援排程覆寫與恢復自動排程", () => {
  const api = readFileSync("src/app/api/festival/route.ts", "utf-8");
  assert.ok(api.includes("scheduleOverrides"), "POST must accept schedule overrides");
  assert.ok(api.includes("clearOverride"), "POST must support clearing the manual override");
  assert.ok(api.includes("parseScheduleOverrides"), "POST must validate overrides before storing");
  assert.ok(api.includes("恢復自動排程"), "clear-override must confirm the return to auto-schedule");
  assert.ok(api.includes("update_festival_schedule"), "schedule changes must be audited");
});
check("provider：排程覆寫要傳進主題解析（否則後台改了排程，前台不跟）", () => {
  const p = readFileSync("src/components/FestivalThemeProvider.tsx", "utf-8");
  assert.ok(p.includes("scheduleOverrides"), "provider must read schedule overrides from /api/festival");
  // 排程管理（/admin/schedules）正在進行中的主題是第 4 個參數：手動指定
  // 贏它，它贏日期自動排程。舊版只有 3 個參數，排程主題接不進來。
  assert.ok(p.includes("resolveFestivalTheme(serverTheme, new Date(), scheduleOverrides, scheduledTheme)"), "provider must resolve with overrides + scheduled theme");
  assert.ok(p.includes("d?.scheduledTheme"), "provider must read the active scheduled theme from /api/festival");
});

// ---------- 後台排程管理 UI ----------
check("後台：排程管理區塊（目前生效、恢復自動排程、日期編輯、儲存）", () => {
  const admin = readFileSync("src/app/admin/campaigns/page.tsx", "utf-8");
  for (const token of [
    "主題排程管理",
    "目前生效：",
    "恢復自動排程",
    "儲存排程",
    "恢復預設",
    "已自訂",
    "下一個排程",
    'type="date"',
    "handleSaveSchedule",
    "handleRestoreRowDefault",
    "handleClearOverride",
  ]) {
    assert.ok(admin.includes(token), token);
  }
  assert.ok(admin.includes("手動指定"), "admin must show whether the effective theme is manual or auto");
  assert.ok(admin.includes("（手動指定）") && admin.includes("（自動排程）"), "admin must label the source of the effective theme");
});

// ---------- 橫幅節慶倒數 ----------
check("橫幅：倒數藥丸（桌機）＋跑馬燈倒數文字（手機），只在節慶特惠那張", () => {
  const banner = readFileSync("src/components/CampaignBanner.tsx", "utf-8");
  assert.ok(banner.includes("countdown"), "banner must read the countdown from /api/festival");
  assert.ok(banner.includes("還剩"), "banner must show days left while the festival is active");
  assert.ok(banner.includes("還有"), "banner must show days until the next festival window");
  assert.ok(banner.includes("今天是最後一天"), "banner must handle the last day of the window");
  assert.ok(banner.includes('current.id === "festival-promo"'), "countdown must only show on the festival-promo slide");
  assert.ok(banner.includes("Timer"), "countdown pill must use a Timer icon, not emoji");
  assert.ok(banner.includes("sm:inline-flex"), "countdown pill must be desktop-only (mobile uses the marquee text)");
  assert.ok(banner.includes("｜ ${countdownText}"), "mobile marquee must append the countdown text");
});

// ---------- 稽核 P3/P4/P5/P8：聖誕紅色重音＋節奏、乾淨橫幅色帶、雪在內容下層、主題指示＋跑馬燈代碼固定 ----------
check("P3：聖誕主題要有紅色重音＋白色段落帶（不再整頁同一片薄荷綠）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  // 白色全寬段落帶不再被改成頁面底色（舊規則讓首頁每個段落都變薄荷綠）。
  assert.ok(!css.includes('[class~="bg-white"]:not([class*="rounded-"])'), "bg-white bands must stay white so sections alternate with the tinted page");
  // 三個眉標籤在聖誕主題是正紅底白字。
  assert.ok(css.includes('[data-festival="christmas"] .home-eyebrow'), "Christmas must restyle the home eyebrow pills");
  assert.ok(css.includes("background-color: #DC2626; color: #FFFFFF"), "eyebrow pills must be red with white text");
  const home = readFileSync("src/app/page.tsx", "utf-8");
  assert.equal(home.split("home-eyebrow").length - 1, 3, "exactly the REWARDS / WHY / TOOL STUDIO pills get the red treatment");
});
check("P4：聖誕橫幅色帶乾淨（短混合帶，金色以節慶金呈現；文字陰影不變）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('[data-festival="christmas"] .banner-gradient-animated'), "Christmas banner must override the gradient with short blend zones");
  assert.ok(css.includes("#DC2626 27%, #D4AF37 39%"), "red-to-gold blend must be short (no long olive stretch)");
  assert.ok(css.includes("#D4AF37 61%, #166534 73%"), "gold-to-green blend must be short");
  assert.ok(css.includes("background-size: 300% 100%"), "the 300% sweep stays so the colour animation is still obvious");
  assert.ok(css.includes("text-shadow: 0 1px 4px rgba(0, 0, 0, 0.45)"), "banner text shadow must stay for readability over bright gold");
});
check("P5：飄雪在內容下層（-z-10），絕不飄到按鈕或文字上", () => {
  const d = readFileSync("src/components/FestivalDecorations.tsx", "utf-8");
  assert.ok(d.includes("fixed inset-0 -z-10"), "snow layer must sit behind page content");
  assert.ok(d.includes("LegacySnow"), "legacy snow must move to the behind-content layer too");
  assert.ok(d.includes('fixed inset-0 z-30'), "other decorations (moon/bats/pumpkins) stay above the page background");
  assert.ok(d.includes('themeKey === "christmas" ? null : themeKey === "halloween"'), "the z-30 layer must render nothing for Christmas (its only decor is snow, now behind content)");
});
check("P8a：頁尾主題指示（目前主題＋結束日，與橫幅倒數互補不重複）", () => {
  const ind = readFileSync("src/components/ThemeIndicator.tsx", "utf-8");
  assert.ok(ind.includes("目前主題："), "footer indicator must show the current theme");
  assert.ok(ind.includes("countdown.end"), "indicator must use the active window end date (至 12/26)");
  assert.ok(ind.includes("FESTIVAL_SHORT_NAMES"), "indicator must use the short theme name");
  assert.ok(ind.includes("/api/festival"), "indicator must read the same /api/festival source as the banner");
  const footer = readFileSync("src/components/Footer.tsx", "utf-8");
  assert.ok(footer.includes("<ThemeIndicator />"), "footer must render the indicator");
  assert.ok(!footer.includes("本地安全沙盒運算"), "footer badge must not claim all processing is local");
});
check("P8b：手機跑馬燈代碼固定、只捲後半句；兌換按鈕手機版縮短", () => {
  const banner = readFileSync("src/components/CampaignBanner.tsx", "utf-8");
  assert.ok(banner.includes("isFestivalCodeSlide"), "banner must split the festival-code slide for mobile");
  assert.ok(banner.includes("限時代碼：{featuredCode.code}"), "the code must render as a fixed span on mobile");
  assert.ok(banner.includes("，趕緊把握機會輸入來領取禮物"), "the marquee must scroll only the rest of the sentence");
  assert.ok(banner.includes('<span className="sm:hidden">兌換</span>'), "mobile redeem button must shorten to 兌換 so the fixed code and marquee have room");
  assert.ok(banner.includes("TOOLS.length"), "free-trial banner text must use the real tool total, not 50+");
});

// ---------- 視覺打磨（2026-12-03）：Hero 節慶氛圍＋萬聖/春節追平聖誕 ----------
// Hero 本來是通用白底，只有橫幅/燈串帶節慶感；現在 Hero 本身也要有節慶
// 氛圍（徽章＋光暈＋聖誕 Hero 內飄雪），萬聖與春節也要有聖誕同級的
// 實色眉標籤、乾淨橫幅色帶、燈串與可見裝飾。
check("Hero 節慶氛圍：徽章＋光暈＋Hero 內飄雪（聖誕），不帶回聖誕樹", () => {
  const hero = readFileSync("src/components/HeroFestival.tsx", "utf-8");
  assert.ok(hero.includes("HeroFestivalBadge"), "hero badge must exist");
  assert.ok(hero.includes("HeroFestivalSnow"), "hero snow must exist");
  assert.ok(hero.includes("HeroFestivalGlow"), "hero glow wash must exist");
  assert.ok(hero.includes("config.tag"), "badge must use the theme tag text");
  assert.ok(hero.includes("config.accentColor"), "badge must use the theme accent colour");
  assert.ok(hero.includes("config.hasSnow"), "hero snow must render only for themes with snow");
  assert.ok(hero.includes("fest-decorations pointer-events-none absolute inset-0 overflow-hidden"), "hero snow must be absolute inside the hero (background only, never over content)");
  assert.ok(hero.includes("fest-snow"), "hero snow must reuse the shared snow keyframes");
  assert.ok(!hero.includes("ChristmasTree"), "no Christmas trees in the hero (removed 2026-12-03, Wei finds them ugly)");
  // 注意：徽章小圖示的 🎄 是文字標籤的一部分（"🎄 聖誕限定"），不是聖誕樹
  // 裝飾——「不帶回聖誕樹」指的是樹形 SVG / ChristmasTree 元件。
  assert.ok(hero.includes('christmas: "🎄"'), "badge icon per theme must exist (christmas 🎄 is a pill label, not a tree decoration)");
  const page = readFileSync("src/app/page.tsx", "utf-8");
  assert.ok(page.includes("<HeroFestivalGlow />"), "page must render the hero glow");
  assert.ok(page.includes("<HeroFestivalSnow />"), "page must render the hero snow");
  assert.ok(page.includes("<HeroFestivalBadge />"), "page must render the hero badge next to the ALL-IN-ONE pill");
  // 聖誕樹已移除，Hero 左右信任列/數據列的 md:ml-40 避讓只留給底角有裝飾
  // 的萬聖/春節；聖誕不再留空。
  assert.ok(page.includes('hasCornerDecor = themeKey === "halloween" || themeKey === "lunar_new_year"'), "the corner offset must apply only to halloween / lunar_new_year");
  assert.ok(page.includes("hasCornerDecor ? \" md:ml-40\" : \"\""), "trust/stats rows must indent only when corner decorations exist");
  // Hero 飄雪容器帶 .fest-decorations，reduced-motion 下整層隱藏。
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"), "reduced-motion block must exist");
  assert.ok(css.includes(".fest-decorations { display: none !important; }"), "hero snow must hide under prefers-reduced-motion");
});
check("P3 延伸：萬聖/春節眉標籤也要實色底白字（追平聖誕）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('[data-festival="halloween"] .home-eyebrow'), "Halloween must restyle the home eyebrow pills");
  assert.ok(css.includes('[data-festival="lunar_new_year"] .home-eyebrow'), "Lunar New Year must restyle the home eyebrow pills");
  assert.ok(css.includes("background-color: #EA580C; color: #FFFFFF"), "halloween eyebrow pills must be warm orange with white text");
  assert.ok(css.includes("background-color: #B91C1C; color: #FFFFFF"), "lunar_new_year eyebrow pills must be deep red with white text");
});
check("P4 延伸：萬聖/春節橫幅色帶也要乾淨（短混合帶，追平聖誕）", () => {
  const css = readFileSync("src/app/globals.css", "utf-8");
  assert.ok(css.includes('[data-festival="halloween"] .banner-gradient-animated'), "Halloween banner must override the gradient with short blend zones");
  assert.ok(css.includes("#EA580C 27%, #7C3AED 39%"), "orange-to-purple blend must be short (no long muddy stretch)");
  assert.ok(css.includes("#7C3AED 61%, #1E1B4B 73%"), "purple-to-navy blend must be short");
  assert.ok(css.includes('[data-festival="lunar_new_year"] .banner-gradient-animated'), "Lunar New Year banner must override the gradient with short blend zones");
  assert.ok(css.includes("#B91C1C 27%, #D97706 39%"), "red-to-gold blend must be short");
  assert.ok(css.includes("#D97706 61%, #7F1D1D 73%"), "gold-to-deep-red blend must be short");
});
check("橫幅燈串：三個排程節慶各有配色，雪花圖示只在聖誕", () => {
  const banner = readFileSync("src/components/CampaignBanner.tsx", "utf-8");
  assert.ok(banner.includes("LIGHT_COLORS: Record<string, string[]>"), "banner lights must be per-theme colours");
  assert.ok(banner.includes('christmas: ["#FCA5A5", "#FCD34D", "#86EFAC"]'), "christmas lights stay red / gold / green");
  assert.ok(banner.includes('halloween: ["#FB923C", "#C084FC", "#FCD34D"]'), "halloween lights are orange / purple / amber");
  assert.ok(banner.includes('lunar_new_year: ["#FCA5A5", "#FCD34D", "#FB923C"]'), "lunar_new_year lights are red / gold / orange");
  assert.ok(banner.includes("LIGHT_COLORS[festival.key] && ("), "lights must render for any of the three scheduled festivals");
  assert.ok(banner.includes('festival.key === "christmas" && ('), "snowflake icons stay Christmas-only");
  assert.ok(banner.includes('className="banner-lights'), "the banner-lights class must stay for the mobile checks");
});
check("頂部裝飾必須在橫幅＋header 下方（top-36 起），否則會被完全遮住", () => {
  const d = readFileSync("src/components/FestivalDecorations.tsx", "utf-8");
  // 春節燈籠之前是 top-14（56px），整個藏在不透明橫幅後面看不見。
  assert.ok(!d.includes("top-14"), "no top decoration may sit at top-14 (behind the banner)");
  assert.ok(!d.includes("top-8 "), "no top decoration may sit at top-8 (behind the banner)");
  assert.ok(!d.includes("top-16"), "no top decoration may sit at top-16 (behind the banner)");
  assert.ok(!d.includes("top-20"), "no top decoration may sit at top-20 (behind the banner)");
  assert.ok(d.includes("left-4 top-36"), "lanterns must hang below the header (top-36)");
  assert.ok(d.includes("left-8 top-40"), "fireworks must sit below the header (top-40)");
  assert.ok(d.includes("left-1/4 top-36"), "fireworks must sit below the header (top-36)");
  // 萬聖月亮本來就在 top-28 / sm:top-32（header 下方），保持不動。
  assert.ok(d.includes("top-28"), "halloween moon stays below the header");
});

console.log(`\nAll ${passed} festival checks passed.`);
