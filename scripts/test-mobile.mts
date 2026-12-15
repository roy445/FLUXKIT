// 手機版量身訂做版面測試（node --loader tsx 執行）
// 執行：npm run test:mobile
// 來源級檢查：讀原始檔確認響應式斷點、44px 觸控目標、安全區、
// 底部彈出卡片、橫向捲動側邊導覽等關鍵規則存在；
// 真實溢出與觸控目標量測由 /tmp/qa-mobile 的 Playwright 稽核做。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync, readdirSync } from "node:fs";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

// ---------- 1. 自動偵測：只用響應式斷點，不用 UA 嗅探、不用手動切換 ----------
check("自動偵測：原始碼沒有 user-agent 嗅探或手動版面切換", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
    }
  };
  walk("src");
  for (const f of files) {
    const c = readFileSync(f, "utf-8");
    assert.ok(!c.includes("navigator.userAgent"), `${f} must not sniff userAgent`);
    assert.ok(!/切換到(桌機|手機)版/.test(c), `${f} must not offer a manual layout switch`);
  }
});

// ---------- 2. 頁首：手機版不擠爆 ----------
check("Header：登入/註冊/漢堡按鈕 ≥44px、文字不換行、安裝按鈕不在桌機頁首列", () => {
  const h = src("src/components/Header.tsx");
  assert.ok(h.includes("min-h-11"), "header controls must be min-h-11");
  assert.ok(h.includes("whitespace-nowrap"), "login/register must not wrap");
  assert.ok(h.split("<InstallButton />").length - 1 === 1, "Header must render InstallButton exactly once (hamburger menu only, not the desktop row)");
  assert.ok(h.includes("md:hidden"), "InstallButton must stay in the hamburger menu");
  assert.ok(h.includes("env(safe-area-inset-top"), "header must respect top safe area");
  assert.ok(h.includes("min-h-11"), "hamburger must be 44px");
  const f = src("src/components/Footer.tsx");
  assert.ok(f.includes("<InstallButton />"), "InstallButton must live in the footer on desktop");
});
check("Header 桌機導覽：≥xl 才顯示、連結不換行不壓縮、搜尋固定寬、點數精簡版回頁首列", () => {
  const h = src("src/components/Header.tsx");
  assert.ok(h.includes("hidden shrink-0 items-center gap-0.5"), "nav must be shrink-0");
  assert.ok(h.includes("xl:flex"), "desktop nav must show from xl (1280 container cannot fit it below xl)");
  assert.ok(h.includes("whitespace-nowrap rounded-xl px-1.5"), "nav links must not wrap and use px-1.5");
  assert.ok(h.includes("w-24 rounded-full"), "search must be fixed w-24");
  assert.ok(!h.includes("focus:w-56"), "search must not grow on focus (would push the row out of the container)");
  assert.ok(!h.includes("hover:scale-105"), "credits pill must not scale on hover");
  // 點數餘額必須在頁首列看得到（不可只藏下拉選單）：精簡版只有圖示＋數字，
  // sm+ 才顯示（手機 <sm 沒寬度，餘額維持在用戶下拉選單裡）。
  assert.ok(h.includes('href="/dashboard/credits"'), "points pill must link to the credits page");
  assert.ok(h.includes("{me.balance} 點"), "points pill must show the balance in the header row");
  assert.ok(h.includes("餘額 {me.balance} 點"), "balance must still show in the user dropdown too");
  assert.ok(!h.includes("max-w-24 truncate"), "user name must not sit in the header button");
  assert.ok(h.includes("withSubtext={false}"), "header logo must drop the subtext (it is 43px wider than the wordmark)");
  assert.ok(h.includes("xl:hidden"), "hamburger + mobile menu must cover below xl");
});
check("AI 標籤：所有列出工具的地方，AI 工具都要有 AI 標籤", () => {
  for (const f of ["src/components/ToolTabs.tsx", "src/components/ToolsExplorer.tsx"]) {
    assert.ok(src(f).includes("t.isAi && ("), `${f} must render the AI badge for isAi tools`);
  }
  const h = src("src/components/Header.tsx");
  const badgeCount = h.split("t.isAi && (").length - 1;
  assert.ok(badgeCount >= 3, `Header must render the AI badge in mega-menu lists, mega-menu cards and mobile menu rows (found ${badgeCount})`);
  assert.ok(src("src/app/tools/[category]/[toolId]/page.tsx").includes("tool.isAi && ("), "tool detail page must render the AI badge");
});

check("公開文案：工具描述／AI 說明不可提模型或供應商名稱", () => {
  const forbidden = ["NVIDIA", "FLUX.1", "FLUX.2", "Klein", "Super VL", "Super-VL", "Schnell", "Kontext", "Qwen", "Nemotron", "Tesseract", "Real-ESRGAN", "RMBG", "Stirling"];
  for (const f of ["src/lib/tools.ts", "src/components/ToolWorkspace.tsx", "src/components/RepairWorkspace.tsx", "src/lib/pricing.ts", "src/lib/ai/config.ts"]) {
    const lines = src(f).split("\n").filter((l) => !l.trim().startsWith("//") && !/aiModel|defaultModel|allowedModels/.test(l));
    for (const w of forbidden) {
      assert.ok(!lines.some((l) => l.includes(w)), `${f} must not mention ${w} in user-facing copy`);
    }
  }
  // 關鍵文案已改成通用寫法（AI 還是 AI、傳統演算法還是傳統演算法，只是不提名字）
  assert.ok(src("src/lib/tools.ts").includes("由 AI 生成圖片"), "img-generate description must say 由 AI 生成圖片");
  assert.ok(src("src/lib/tools.ts").includes("瀏覽器端傳統辨識"), "img-ocr description must say 瀏覽器端傳統辨識");
});

check("點按工具要有過渡回饋：選單隨換頁關閉、頂部進度條、工具頁載入骨架", () => {
  const h = src("src/components/Header.tsx");
  assert.ok(h.includes("setOpen(false)") && h.includes("setActiveMenu(null)"), "header menus must close on pathname change");
  assert.ok(src("src/app/layout.tsx").includes("<NavigationProgress />"), "layout must render the navigation progress bar");
  assert.ok(src("src/components/NavigationProgress.tsx").includes("nav-progress-bar"), "progress bar must exist");
  for (const f of ["src/app/tools/loading.tsx", "src/app/tools/[category]/loading.tsx", "src/app/tools/[category]/[toolId]/loading.tsx"]) {
    assert.ok(src(f).includes("載入中"), `${f} must show a loading skeleton`);
  }
});

check("Logo：手機版圖示與字標縮小、副標題只在 sm+ 顯示", () => {
  const l = src("src/components/Logo.tsx");
  assert.ok(l.includes("FILE &amp; MEDIA STUDIO"), "logo subtext must exist");
  const sub = l.split("FILE &amp; MEDIA STUDIO")[0].split("<span").pop() ?? "";
  assert.ok(sub.includes("hidden") && sub.includes("sm:block"), "logo subtext must hide below sm");
  assert.ok(/size === 36/.test(l), "logo must size down on mobile");
});
check("InstallButton：安裝按鈕與關閉 X ≥44px、標籤在手機版選單也要看得到", () => {
  const b = src("src/components/InstallButton.tsx");
  assert.ok(b.includes("min-h-11"), "install button / dismiss must be min-h-11");
  assert.ok(!b.includes("hidden sm:inline"), "install label must not be hidden on mobile (menu row has room)");
});

// ---------- 3. 公告橫幅：手機版扁長細條（跑馬燈單行）、動態漸層、聖誕燈串 ----------
check("CampaignBanner：手機版是扁長細條（跑馬燈單行、徽章隱藏、按鈕 32px）、漸層流動、安全區頂距", () => {
  const b = src("src/components/CampaignBanner.tsx");
  assert.ok(b.includes("banner-marquee"), "banner must use a marquee on mobile");
  assert.ok(b.includes("animate-marquee"), "marquee must reuse the slow 28s animation");
  assert.ok(b.includes("banner-marquee-paused"), "marquee must pause on touch-hold");
  assert.ok(b.includes("banner-marquee-copy"), "marquee must duplicate the text for a seamless loop");
  assert.ok(b.includes('aria-hidden="true"'), "marquee duplicate copy must be aria-hidden");
  assert.ok(b.includes("hidden shrink-0 items-center rounded-full"), "badge must hide on mobile (text already starts with the same label)");
  assert.ok(b.includes("min-h-8"), "banner buttons must be compact 32px on mobile (slim strip)");
  assert.ok(b.includes("sm:min-h-11"), "banner buttons must be 44px from sm up");
  assert.ok(b.includes("lg:min-h-0 lg:py-1"), "banner action buttons must stay compact on desktop lg");
  assert.ok(!b.includes("line-clamp-2"), "mobile banner text must scroll (marquee), not clamp");
  assert.ok(b.includes("banner-gradient-animated"), "banner gradient must animate");
  assert.ok(b.includes("banner-lights"), "Christmas lights strip must exist");
  assert.ok(b.includes('festival.key === "christmas"'), "lights must only show on the Christmas theme");
  assert.ok(b.includes("pointer-events-none absolute inset-x-0 top-0"), "lights must sit on the top edge, background-only, never covering text/buttons");
  assert.ok(b.includes("env(safe-area-inset-top)"), "banner must pad top safe area");
  assert.ok(b.includes("env(safe-area-inset-bottom)"), "dismissed-state button must respect bottom safe area");
});
check("globals.css：橫幅漸層動畫 + 跑馬燈減弱動態退回換行", () => {
  const css = src("src/app/globals.css");
  assert.ok(css.includes("@keyframes banner-gradient-shift"), "gradient shift keyframes must exist");
  assert.ok(css.includes(".banner-gradient-animated"), "animated gradient class must exist");
  assert.ok(css.includes(".banner-marquee-paused"), "marquee pause class must exist");
  assert.ok(css.includes(".banner-marquee-copy { display: none"), "reduced-motion must hide the marquee duplicate copy");
  assert.ok(css.includes(".banner-marquee-text { white-space: normal"), "reduced-motion must let the marquee text wrap");
  // 2026-12-03：漸層必須「明顯可見」——舊版 16 秒、200% 寬、綠→綠幾乎
  // 看不出變化；新版 8 秒循環、300% 寬、50% 中段來回掃，色相變化一眼可見。
  assert.ok(css.includes("background-size: 300% 100%"), "banner gradient must be 300% wide so the sweep visibly changes colour");
  assert.ok(css.includes("banner-gradient-shift 8s"), "banner gradient must cycle in 8s (was 16s, too subtle to notice)");
  assert.ok(!css.includes("banner-gradient-shift 16s"), "old 16s banner cycle must be gone");
  assert.ok(css.includes("50% { background-position: 100% 0; }"), "gradient keyframes must sweep to the far end at 50%");
  assert.ok(css.includes("text-shadow: 0 1px 4px rgba(0, 0, 0, 0.45)"), "banner text must keep a dark shadow so it stays readable over the bright gold band");
});
check("聖誕主題：聖誕樹已整組移除（只留飄雪＋燈串＋花圈），聖誕漸層金色佔比提高", () => {
  const d = src("src/components/FestivalDecorations.tsx");
  assert.ok(!d.includes("ChristmasTree"), "no ChristmasTree component or usage may remain");
  assert.ok(!d.includes("polygon points=\"60,4"), "no tree SVG polygons may remain");
  assert.ok(d.includes("fest-snow"), "Christmas snow must stay");
  assert.ok(d.includes("ChristmasLights"), "Christmas string lights / garland must stay");
  const f = src("src/lib/festival.ts");
  assert.ok(f.includes('via-[#D4AF37]'), "Christmas banner gradient must run through bright gold #D4AF37");
  assert.ok(!f.includes('via-[#16A34A]'), "old green-mid Christmas gradient must be gone");
});
check("Header 選單捲動：桌機 mega menu 有高度上限＋內部捲軸；手機展開清單不用 height:auto 量測", () => {
  const h = src("src/components/Header.tsx");
  assert.ok(h.includes("max-h-[calc(100dvh-9rem)] overflow-y-auto"), "desktop mega menu must cap height and scroll internally (image panel is 708px tall, overflows a 768px viewport)");
  assert.ok(h.includes("overscroll-contain"), "mega menu scroll must not leak to the page behind it");
  assert.ok(h.includes("[grid-template-rows:1fr]"), "mobile expanded tool list must expand via grid-template-rows 1fr (intrinsic height, no framer measurement)");
  assert.ok(h.includes("[grid-template-rows:0fr]"), "mobile tool list must collapse to grid-template-rows 0fr");
  assert.ok(!h.includes('className="overflow-hidden pl-4"'), "old accordion (framer height:auto, measured 79px and clipped a 3136px list) must be gone");
  assert.ok(h.includes("max-h-[70vh] overflow-y-auto"), "mobile menu outer container must stay the scroll boundary");
});

// ---------- 4. 彈窗：手機版底部彈出卡片 ----------
check("RedeemModal：手機版是底部彈出卡片（貼底、上圓角、92dvh、安全區底距）", () => {
  const m = src("src/components/RedeemModal.tsx");
  assert.ok(m.includes("items-end") && m.includes("sm:items-center"), "modal must dock to bottom on mobile");
  assert.ok(m.includes("rounded-t-3xl") && m.includes("sm:rounded-3xl"), "modal must be a bottom sheet on mobile");
  assert.ok(m.includes("max-h-[92dvh]"), "modal must fit the viewport height");
  assert.ok(m.includes("env(safe-area-inset-bottom)"), "modal must pad bottom safe area");
  assert.ok(m.includes("min-h-11"), "close / clear buttons must be min-h-11");
});

// ---------- 5. 頁尾：連結 ≥44px、底部安全區 ----------
check("Footer：連結列 ≥44px 直到平板寬度（max-lg）、底部吃安全區", () => {
  const f = src("src/components/Footer.tsx");
  assert.ok(f.includes("max-lg:min-h-11"), "footer links must be 44px rows below lg");
  assert.ok(!f.includes("max-md:"), "footer must not mix max-md/max-lg breakpoints (inline-flex would drop out)");
  assert.ok(f.includes("env(safe-area-inset-bottom)"), "footer bottom bar must respect safe area");
});

// ---------- 6. 側邊導覽：手機版改橫向捲動膠囊列 ----------
for (const layout of ["src/app/dashboard/layout.tsx", "src/app/admin/layout.tsx"]) {
  check(`${layout}：手機版導覽是橫向捲動膠囊列、連結 ≥44px、捲動只在列內`, () => {
    const l = src(layout);
    assert.ok(l.includes("overflow-x-auto"), "nav must scroll horizontally on mobile");
    assert.ok(l.includes("lg:flex-col"), "nav must be a vertical sidebar on desktop");
    assert.ok(l.includes("shrink-0"), "nav links must not shrink");
    assert.ok(l.includes("whitespace-nowrap"), "nav links must not wrap");
    assert.ok(l.includes("max-lg:min-h-11"), "nav links must be 44px below lg");
  });
}

// ---------- 7. 工具工作區：主要控制 ≥44px ----------
check("ToolWorkspace：選擇檔案、清除、切換、預設、下載、下拉選單、滑桿列 ≥44px", () => {
  const w = src("src/components/ToolWorkspace.tsx");
  assert.ok(w.includes("min-h-11"), "workspace controls must be min-h-11");
  assert.ok(w.includes("px-6 py-3 min-h-11"), "select-file button must be 44px");
  assert.ok(w.includes("flex min-h-11 items-center px-2"), "clear-all must be 44px");
  assert.ok(w.includes("px-3 py-2.5 min-h-11"), "select params must be 44px");
});
check("首頁 CTA 卡片：立即領取/簽到/邀請/兌換按鈕 ≥44px", () => {
  const p = src("src/app/page.tsx");
  assert.ok(p.includes("inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl"), "home CTA links must be 44px");
});
check("RepairWorkspace / SubtitleWorkspace：切換與下載按鈕 ≥44px", () => {
  for (const f of ["src/components/RepairWorkspace.tsx", "src/components/SubtitleWorkspace.tsx"]) {
    assert.ok(src(f).includes("min-h-11"), `${f} controls must be min-h-11`);
  }
});
check("CategoryStudio / ToolTabs：膠囊與分頁 ≥44px", () => {
  assert.ok(src("src/components/CategoryStudio.tsx").includes("min-h-11"), "category chips must be 44px");
  assert.ok(src("src/components/ToolTabs.tsx").includes("min-h-11"), "tool tabs must be 44px");
});
check("BeforeAfter / RegionSelector：比對手把與區域編輯控制 ≥44px", () => {
  assert.ok(src("src/components/BeforeAfter.tsx").includes("h-11 w-11"), "compare handle must be 44px");
  assert.ok(src("src/components/RegionSelector.tsx").includes("min-h-11"), "region controls must be 44px");
});

// ---------- 8. 視口與安全區：viewportFit cover + iOS 文字不膨脹 ----------
check("layout：viewportFit cover（安全區 insets 才會生效）", () => {
  const l = src("src/app/layout.tsx");
  assert.ok(l.includes('viewportFit: "cover"'), "viewport must use viewportFit cover");
  assert.ok(l.includes('width: "device-width"'), "viewport must set device-width");
});
check("globals.css：iOS 不自動放大文字；overflow-x hidden 只是安全網", () => {
  const css = src("src/app/globals.css");
  assert.ok(css.includes("-webkit-text-size-adjust: 100%"), "html must disable iOS text inflation");
  assert.ok(css.includes("overflow-x: hidden"), "body safety net must stay");
});

// ---------- 9. 表格：捲動只在表格容器內 ----------
check("表格：所有 admin/dashboard 表格都有 overflow-x-auto 包裝", () => {
  const tables = [
    "src/app/admin/ai-usage/page.tsx",
    "src/app/admin/audit-logs/page.tsx",
    "src/app/admin/campaigns/page.tsx",
    "src/app/admin/credits/page.tsx",
    "src/app/admin/jobs/page.tsx",
    "src/app/admin/users/page.tsx",
    "src/app/admin/gift/page.tsx",
    "src/app/dashboard/credits/page.tsx",
  ];
  for (const t of tables) {
    assert.ok(existsSync(t), `${t} must exist`);
    assert.ok(src(t).includes("overflow-x-auto"), `${t} table must scroll inside its container`);
  }
});

// ---------- 5. 稽核 P1/P2/P6/P7：工具數量、誠實文案、即將推出、登入門檻留白 ----------
check("P1：/tools 副標題的工具數量要綁定真實總數（不是空字串）", () => {
  const p = src("src/app/tools/page.tsx");
  assert.ok(p.includes("TOOLS.length"), "tools subtitle must bind the real tool total");
  assert.ok(!p.includes('共 {""}'), "the empty-string count must be gone");
  assert.ok(src("src/components/ToolsExplorer.tsx").includes("全部分類 ({TOOLS.length})"), "explorer filter must use the same total");
});
check("P2：首頁數字與本地運算文案要誠實（100 個工具；AI 雲端工具會傳送檔案、人臉偵測不上傳）", () => {
  const home = src("src/app/page.tsx");
  assert.ok(!home.includes("50+"), "homepage must not say 50+ anywhere (registry has 100 tools)");
  assert.ok(!home.includes("52"), "homepage must not say 52 anywhere");
  assert.ok(!home.includes("，全在瀏覽器端安全運算"), "hero must not claim all processing is browser-side (the honest wording scopes it: 本地工具全在瀏覽器端安全運算)");
  assert.ok(!home.includes("私人檔案絕不上傳第三方"), "hero must not claim files never leave the device");
  assert.ok(!home.includes("私人檔案 100% 本地隔離處理"), "WHY card must not claim 100% local processing");
  assert.ok(home.includes("TOOLS.length"), "homepage counts must bind the registry total so they cannot go stale");
  assert.ok(home.includes("AI 雲端工具會將檔案傳送至 AI 服務處理"), "hero and WHY card must qualify that cloud AI tools send files to the AI service");
  assert.ok(home.includes("人臉自動馬賽克的 AI 偵測在瀏覽器端執行，照片不上傳"), "homepage must state face detection runs in-browser without upload");
  assert.ok(home.includes("本地工具 100% 瀏覽器端隔離處理"), "WHY card title must scope the 100% claim to local tools");
  for (const f of ["src/components/CampaignBanner.tsx", "src/lib/seed.ts", "src/lib/festival.ts"]) {
    assert.ok(!src(f).includes("50+"), `${f} must not say 50+ either`);
  }
});
check("P6：即將推出的工具卡片不可點、顯示「即將推出」；公開文案不提供應商名", () => {
  for (const f of ["src/components/ToolTabs.tsx", "src/components/ToolsExplorer.tsx"]) {
    const c = src(f);
    assert.ok(c.includes("t.comingSoon"), `${f} must handle comingSoon tools`);
    assert.ok(c.includes("即將推出"), `${f} must show 即將推出 for comingSoon tools`);
    assert.ok(c.includes("<div className={cardCls}>{cardBody}</div>") || c.includes("<div key={t.id} className={cardCls}>"), `${f} must render comingSoon cards as a plain div, not a link`);
  }
  assert.ok(!src("src/lib/tools.ts").includes("Stirling"), "tool descriptions must not name the PDF provider");
  assert.ok(!src("src/components/ToolWorkspace.tsx").includes("Stirling-PDF 服務"), "workspace copy must not name the PDF provider");
});
check("P7：登入門檻卡片收緊、相關工具貼近（未登入工具頁不留大段空白）", () => {
  const g = src("src/components/ToolLoginGate.tsx");
  assert.ok(g.includes("sm:p-8"), "gate card padding must be tightened (was sm:p-10)");
  assert.ok(!g.includes("sm:p-10"), "old loose gate padding must be gone");
  const tool = src("src/app/tools/[category]/[toolId]/page.tsx");
  assert.ok(tool.includes('<div className="mt-8">'), "related tools must sit close under the gate (was mt-14)");
});

console.log(`\n${passed} mobile checks passed.`);
