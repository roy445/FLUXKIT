// 探索功能測試：Ctrl+K 快速搜尋比對、通知標已讀解析、功能開關預設值與接線。
// 純邏輯為主，不需資料庫；資料庫相關只驗設定常數與原始碼接線。
//   npx tsx scripts/test-discovery.mts
import { strict as assert } from "node:assert";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { searchTools, searchToolsScored, matchTokenScore } from "../src/lib/quick-search";
import { TOOLS } from "../src/lib/tools";
import { parseMarkReadBody } from "../src/lib/notifications";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${(e as Error).message}`);
  }
}

const src = (p: string) => readFileSync(p, "utf-8");
const ids = (tools: { id: string }[]) => tools.map((t) => t.id);

console.log("== 快速搜尋：工具總數 ==");
check("TOOLS 共 100 個工具", () => {
  assert.equal(TOOLS.length, 100);
  assert.equal(searchTools("").length, 100);
});

console.log("== 快速搜尋：精確／前綴／子字串 ==");
check("精確比對：完整工具名第一名就是該工具", () => {
  assert.equal(searchTools("圖片壓縮")[0].id, "img-compress");
  assert.equal(searchToolsScored("圖片壓縮")[0].score, 100);
});
check("前綴比對：「圖片」回傳圖片工具＋名稱含圖片的工具", () => {
  const r = searchTools("圖片");
  assert.ok(r.length > 0);
  assert.ok(
    r.every((t) => t.category === "image" || t.name.includes("圖片")),
    "every result must be an image tool or have 圖片 in its name",
  );
  assert.equal(r[0].category, "image");
});
check("子字串比對：「壓縮」找到七種壓縮工具（含檔案壓縮與三件套新工具）", () => {
  const r = ids(searchTools("壓縮"));
  assert.deepEqual(
    new Set(r),
    new Set(["img-compress", "vid-compress", "pdf-compress", "file-zip", "aud-compress", "img-gif-compress", "doc-media-compress"]),
  );
  assert.equal(searchTools("壓縮")[0].id, "img-compress");
});
check("中文子字串：「字幕」前三名是字幕燒錄、字幕檔翻譯與影片自動字幕", () => {
  assert.deepEqual(searchTools("字幕").slice(0, 3).map((t) => t.id), ["vid-subtitle-burn", "vid-subtitle-translate", "vid-subtitles"]);
});
check("分類比對：「PDF」前 17 名是 PDF 工具，其餘是 id 含 pdf 的工具", () => {
  const r = searchTools("PDF");
  assert.equal(r.length, 20);
  assert.ok(r.slice(0, 17).every((t) => t.category === "pdf"));
  assert.ok(r.every((t) => t.category === "pdf" || t.id.includes("pdf")));
});
check("大小寫不敏感：pdf 與 PDF 結果相同", () => {
  assert.deepEqual(ids(searchTools("pdf")), ids(searchTools("PDF")));
});

console.log("== 快速搜尋：模糊子序列 ==");
check("子序列：「圖壓」對上三個圖片壓縮工具，「圖壓」連字者（GIF 動圖壓縮）排首", () => {
  const r = searchTools("圖壓");
  assert.equal(r.length, 3);
  assert.equal(r[0].id, "img-gif-compress");
  assert.deepEqual(
    new Set(r.map((t) => t.id)),
    new Set(["img-compress", "img-gif-compress", "doc-media-compress"]),
  );
});
check("子序列（英文 id）：「upscle」對上 img-upscale", () => {
  const r = searchTools("upscle");
  assert.ok(r.some((t) => t.id === "img-upscale"));
  assert.equal(r[0].id, "img-upscale");
});
check("英文 id 子字串：「upscale」找到圖片插值升頻", () => {
  assert.equal(searchTools("upscale")[0].id, "img-upscale");
});
check("多 token：全部 token 都要命中，「圖片 壓縮」剩三個圖片壓縮工具", () => {
  const r = searchTools("圖片 壓縮");
  assert.equal(r.length, 3);
  assert.equal(r[0].id, "img-compress");
  assert.deepEqual(
    new Set(r.map((t) => t.id)),
    new Set(["img-compress", "img-gif-compress", "doc-media-compress"]),
  );
});

console.log("== 快速搜尋：不該命中的 ==");
check("查無結果回傳空陣列", () => {
  assert.equal(searchTools("不存在的工具xyz").length, 0);
});
check("不支援拼音：「yasu」「tupian」都查不到東西", () => {
  assert.equal(searchTools("yasu").length, 0);
  assert.equal(searchTools("tupian").length, 0);
});
check("matchTokenScore：空 token／空文字為 0", () => {
  assert.equal(matchTokenScore("", "圖片壓縮"), 0);
  assert.equal(matchTokenScore("壓縮", ""), 0);
});

console.log("== 通知標已讀：請求解析 ==");
check("{ markAll: true } 通過", () => {
  assert.deepEqual(parseMarkReadBody({ markAll: true }), {
    ok: true,
    value: { markAll: true },
  });
});
check("{ id } 通過", () => {
  assert.deepEqual(parseMarkReadBody({ id: "abc-123" }), {
    ok: true,
    value: { id: "abc-123" },
  });
});
check("空物件、null、陣列、數字 id、空字串 id 都不通過", () => {
  for (const bad of [{}, null, [], { id: 123 }, { id: "" }, { markAll: false }]) {
    assert.equal(parseMarkReadBody(bad).ok, false);
  }
});
check("markAll 為 true 時優先於 id", () => {
  const r = parseMarkReadBody({ id: "x", markAll: true });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.value.markAll, true);
});

console.log("== 功能開關：預設值與 getter ==");
// feature-settings 經由 seed 讀 DB；匯入時需要 DATABASE_URL（只建 Pool，
// 不連線）。測預設常數，不打資料庫。
process.env.DATABASE_URL ??=
  "postgresql://fluxkit:fluxkit@localhost:5432/fluxkit";
const featureSettings = await import("../src/lib/feature-settings");
const featureSettingsServer = await import("../src/lib/feature-settings-server");
check("三個功能的程式預設值都是 enabled: true", () => {
  assert.equal(featureSettings.DEFAULT_QUICK_SEARCH.enabled, true);
  assert.equal(featureSettings.DEFAULT_MOBILE_POINTS_CHIP.enabled, true);
  assert.equal(featureSettings.DEFAULT_JOB_NOTIFICATIONS.enabled, true);
});
check("FEATURE_DEFAULTS 有三個 key，getter 都是函式", () => {
  for (const key of [
    "feature_quick_search",
    "feature_mobile_points_chip",
    "feature_job_notifications",
  ]) {
    assert.ok(key in featureSettings.FEATURE_DEFAULTS, `${key} must have a default`);
  }
  assert.equal(typeof featureSettingsServer.getQuickSearchSettings, "function");
  assert.equal(typeof featureSettingsServer.getMobilePointsChipSettings, "function");
  assert.equal(typeof featureSettingsServer.getJobNotificationsSettings, "function");
});

console.log("== 接線：layout／頁首／選單／鈴鐺 ==");
check("layout 只掛載 CommandPalette，不多做別的事", () => {
  const l = src("src/app/layout.tsx");
  assert.ok(l.includes("<CommandPalette />"), "layout must mount CommandPalette");
  assert.ok(l.includes('from "@/components/CommandPalette"'));
});
check("CommandPalette：開關關閉時不掛載，Cmd/Ctrl+K、上下鍵、Enter、Esc 齊全", () => {
  const c = src("src/components/CommandPalette.tsx");
  assert.ok(c.includes("settings.quickSearchEnabled"), "must read the quick-search setting");
  assert.ok(c.includes("if (!enabled) return null"), "must render nothing when disabled");
  assert.ok(c.includes("e.metaKey") && c.includes("e.ctrlKey"), "must listen for Cmd/Ctrl+K");
  assert.ok(c.includes("fluxkit:open-command-palette"), "must open from the header button event");
  assert.ok(c.includes("ArrowDown") && c.includes("ArrowUp"), "must support arrow navigation");
  assert.ok(c.includes("router.push(`/tools/${tool.category}/${tool.id}`)"), "Enter must go to /tools/[category]/[toolId]");
  assert.ok(c.includes('"Escape"'), "Esc must close");
  assert.ok(c.includes("找不到"), "must show an empty state");
});
check("Header：手機搜尋按鈕發開啟事件，點數 chip 只在 <sm 顯示數字", () => {
  const h = src("src/components/Header.tsx");
  assert.ok(
    h.includes('window.dispatchEvent(new Event("fluxkit:open-command-palette"))'),
    "mobile search button must dispatch the open event",
  );
  assert.ok(h.includes("discovery.quickSearchEnabled"), "search button must respect the setting");
  assert.ok(h.includes("discovery.mobilePointsChipEnabled"), "chip must respect the setting");
  assert.ok(h.includes("sm:hidden"), "mobile chip must only show below sm");
  assert.ok(h.includes("{me.balance} 點"), "desktop pill must keep showing the balance");
  assert.ok(!h.includes("unreadCount"), "old inbox polling must be gone (moved to NotificationBell)");
  assert.ok(!h.includes('aria-label="站內信箱"'), "old bell link must be replaced by NotificationBell");
  assert.ok(h.includes("<NotificationBell enabled="), "header must render NotificationBell");
});
check("NotificationBell：空狀態文案、標已讀、查看全部", () => {
  const b = src("src/components/NotificationBell.tsx");
  assert.ok(b.includes("目前沒有通知"), "empty state must say 目前沒有通知");
  assert.ok(b.includes("全部標為已讀"), "must offer mark-all-read");
  assert.ok(b.includes("markAll: true"), "mark-all must PATCH markAll");
  assert.ok(b.includes("JSON.stringify({ id })"), "mark-one must PATCH its id");
  assert.ok(b.includes('href="/dashboard/notifications"'), "view-all must link to the inbox page");
  assert.ok(b.includes("查看全部"), "must show a view-all link");
  assert.ok(b.includes("if (!enabled) return null"), "must render nothing when disabled");
  assert.ok(b.includes("99+"), "badge must cap at 99+");
});
check("站內信箱頁沒有被改動", () => {
  const status = execSync("git status --porcelain", { encoding: "utf-8" });
  assert.ok(
    !status.includes("src/app/dashboard/notifications/page.tsx"),
    "the inbox page must not be edited",
  );
});

console.log("== 接線：API ==");
check("discovery-settings API：三個 getter＋預設值備援", () => {
  const r = src("src/app/api/discovery-settings/route.ts");
  assert.ok(r.includes("getQuickSearchSettings()"));
  assert.ok(r.includes("getMobilePointsChipSettings()"));
  assert.ok(r.includes("getJobNotificationsSettings()"));
  assert.ok(r.includes("quickSearchEnabled"));
  assert.ok(r.includes("mobilePointsChipEnabled"));
  assert.ok(r.includes("jobNotificationsEnabled"));
  assert.ok(r.includes("DEFAULT_QUICK_SEARCH"), "must fall back to code defaults on DB error");
});
check("notifications API：登入必填、單則標已讀限本人、400／401 齊全", () => {
  const r = src("src/app/api/notifications/route.ts");
  assert.ok(r.includes("requireUser"), "must require login");
  assert.ok(r.includes("parseMarkReadBody"), "PATCH must validate the body");
  assert.ok(r.includes("status: 400"), "bad body must be 400");
  assert.ok(r.includes("status: 401"), "logged-out must be 401");
  assert.ok(r.includes("desc(notifications.createdAt)"), "GET must order newest first");
  assert.ok(r.includes("limit(50)"), "GET must cap the list");
  assert.ok(
    r.includes("and(eq(notifications.id, parsed.value.id), eq(notifications.userId, user.id))"),
    "mark-one-read must be scoped to the owner's userId",
  );
  assert.ok(
    r.includes("eq(notifications.userId, user.id)"),
    "queries must be scoped to the current user",
  );
});

console.log("== 公開文案：新元件沒有模型／供應商名稱、沒有假資料 ==");
check("新公開文案不提模型或供應商名稱", () => {
  const forbidden = ["NVIDIA", "FLUX.1", "FLUX.2", "Klein", "Super VL", "Super-VL", "Schnell", "Kontext", "Qwen", "Nemotron", "Tesseract"];
  for (const f of [
    "src/components/CommandPalette.tsx",
    "src/components/NotificationBell.tsx",
    "src/lib/quick-search.ts",
    "src/lib/notifications.ts",
  ]) {
    for (const w of forbidden) {
      assert.ok(!src(f).includes(w), `${f} must not mention ${w}`);
    }
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
