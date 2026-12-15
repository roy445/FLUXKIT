// Member home tests (node --loader tsx 執行）
// 執行：npm run test:member-home
// 登入版首頁（會員首頁）與訪客版首頁分流、推薦內容全部來自真實資料來源。
// 純函式／原始檔檢查，不需要瀏覽器；真實瀏覽器行為由 CDP 檢查覆蓋。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import { isNewTool } from "../src/lib/new-tool";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (f: string) => readFileSync(f, "utf-8");

// ---------- 新功能標籤：上線日期 + 2 週自動到期（2026-12-14 規則） ----------
check("新功能：只有 39 個最近上線的工具有上線日期，舊工具沒有", () => {
  const expected: Record<string, string> = {
    "img-watermark-remove": "2026-12-03",
    "vid-watermark-remove": "2026-12-03",
    "vid-watermark": "2026-12-03",
    "vid-subtitles": "2026-12-01",
    "vid-enhance": "2026-12-01",
    "img-template": "2026-12-07",
    "img-collage-monthly": "2026-12-09",
    "aud-compress": "2026-12-14",
    "img-gif-compress": "2026-12-14",
    "doc-media-compress": "2026-12-14",
    "img-outpaint": "2026-12-15",
    "img-id-photo": "2026-12-15",
    "img-qr": "2026-12-15",
    "img-palette": "2026-12-15",
    "img-text": "2026-12-15",
    "vid-crop": "2026-12-15",
    "vid-reverse": "2026-12-15",
    "vid-subtitle-burn": "2026-12-15",
    "vid-thumbnail": "2026-12-15",
    "aud-transcript": "2026-12-15",
    "aud-denoise": "2026-12-15",
    "aud-voice": "2026-12-15",
    "aud-waveform": "2026-12-15",
    "pdf-pagenum": "2026-12-15",
    "doc-markdown": "2026-12-15",
    "doc-ai-copy": "2026-12-15",
    "img-object-remove": "2026-12-15",
    "img-colorize": "2026-12-15",
    "img-style": "2026-12-15",
    "vid-chromakey": "2026-12-15",
    "vid-stabilize": "2026-12-15",
    "vid-frames": "2026-12-15",
    "img-face-blur": "2026-12-15",
    "img-similar": "2026-12-15",
    "img-exif-strip": "2026-12-15",
    "pdf-table": "2026-12-15",
    "pdf-searchable": "2026-12-15",
    "vid-subtitle-translate": "2026-12-15",
    "aud-loudnorm": "2026-12-15",
  };
  const flagged = TOOLS.filter((t) => t.addedAt).map((t) => t.id).sort();
  assert.deepEqual(flagged, Object.keys(expected).sort(), "addedAt must be exactly the 39 recent tools");
  for (const [id, date] of Object.entries(expected)) {
    const t = getTool(id);
    assert.ok(t, `${id} must exist in the registry`);
    assert.equal(t!.addedAt, date, `${id} launch date must be ${date}`);
    assert.ok(!t!.comingSoon, `${id} must be usable, not comingSoon`);
  }
  // 擴充過但不是新工具的 img-watermark 沒有上線日期，永遠不標新。
  assert.equal(getTool("img-watermark")!.addedAt, undefined, "img-watermark existed before, must not be marked new");
  // 2026-12-15 當天 39 個都在 2 週期限內；12/16 起 12/1 上線的兩個自動到期。
  const on = (today: string) => TOOLS.filter((t) => isNewTool(t, 14, today)).length;
  assert.equal(on("2026-12-15"), 39, "all 39 within the 2-week window on 2026-12-15");
  assert.equal(on("2026-12-16"), 37, "Dec 1 tools expire after 14 days");
});

// ---------- 首頁分流 ----------
check("首頁：問 /api/auth/me 分流，登入顯示會員首頁、未登入顯示訪客頁", () => {
  const page = src("src/app/page.tsx");
  assert.ok(page.includes('fetch("/api/auth/me")'), "home must ask /api/auth/me like Header does");
  assert.ok(page.includes("<MemberHome me={me} />"), "logged-in home must render MemberHome");
  assert.ok(page.includes("function GuestHome()"), "guest marketing page must stay as its own component");
  assert.ok(page.includes('aria-busy="true"'), "loading state must be a skeleton, not the guest hero");
  assert.ok(page.includes("animate-pulse"), "skeleton must use pulse placeholders");
  assert.ok(page.includes('"fluxkit:auth-updated"'), "home must refresh on auth change like Header");
});

// ---------- 訪客版不動 ----------
check("訪客版：介紹內容原封不動，沒有影片佔位", () => {
  const page = src("src/app/page.tsx");
  for (const text of [
    "免費註冊領 50 點",
    "立即開啟您的全能媒體工作室",
    "豐富好康活動",
    "強大、安全、透明",
    "探索工具中心",
    "常見問答",
  ]) {
    assert.ok(page.includes(text), `guest home must keep: ${text}`);
  }
  assert.ok(!page.toLowerCase().includes("intro-video"), "no intro video placeholder (Wei sends the real video later)");
  assert.ok(!page.toLowerCase().includes("coming soon video"), "no video placeholder copy");
});

// ---------- 熱門 API ----------
check("熱門 API：只統計已完成任務、依 toolId 分組、只回傳安全欄位", () => {
  const route = src("src/app/api/tools/popular/route.ts");
  assert.ok(route.includes('eq(processingJobs.status, "completed")'), "popularity must count completed jobs only");
  assert.ok(route.includes("groupBy(processingJobs.toolId)"), "must group by toolId");
  assert.ok(route.includes("orderBy(sql`count(*) desc`)"), "must order by count desc");
  assert.ok(route.includes(".limit(8)"), "must cap the list");
  assert.ok(route.includes("if (!t || t.comingSoon) return null"), "comingSoon tools must not appear as popular");
  assert.ok(!route.includes("userId"), "popular API must not touch user data");
  assert.ok(route.includes("Cache-Control"), "popular API must not be cached");
});

// ---------- 會員首頁推薦區 ----------
check("會員首頁：四個推薦區 + 歡迎列 + 全部工具，標籤與資料來源一致", () => {
  const m = src("src/components/MemberHome.tsx");
  assert.ok(m.includes('fetch("/api/tools/popular")'), "member home must read the popular API");
  assert.ok(m.includes('fetch("/api/jobs")'), "member home must read the user's own job history");
  assert.ok(m.includes("大家都在用"), "must have the popular section");
  assert.ok(m.includes("全站已完成任務數最多的工具"), "popular label must say it is site-wide counts");
  assert.ok(m.includes("你最近用過"), "must have the recent section");
  assert.ok(m.includes("isNewTool(t, newLabel.windowDays)"), "new section must compute newness from launch dates (2-week rule)");
  assert.ok(m.includes("TOOLS.filter((t) => t.isAi"), "AI section must come from the isAi registry flag");
  assert.ok(m.includes("歡迎回來"), "must greet the logged-in user by name");
  assert.ok(m.includes("剩餘 {me.balance} 點"), "must show the real points balance from /api/auth/me");
  assert.ok(m.includes("每日簽到"), "must link to daily check-in");
  assert.ok(m.includes("輸入兌換代碼"), "must link to redeem codes");
  assert.ok(m.includes("會員總覽"), "must link to the dashboard");
  assert.ok(m.includes("<ToolTabs />"), "must keep the full tool browser");
  assert.ok(m.includes("<GiftHomeBanner />"), "must keep the gift banner for logged-in users");
  // 最近用過沒有工作紀錄時隱藏，不顯示空區或假清單。
  assert.ok(m.includes("recent.length > 0"), "recent section must hide when the user has no jobs");
  assert.ok(m.includes("popularTools.length > 0"), "popular section must hide when there are no completed jobs");
  // 全部推薦卡片都連到真的工具頁。
  assert.ok(m.includes("`/tools/${tool.category}/${tool.id}`"), "recommendation cards must link to the tool page");
});

// ---------- 公開文案不提模型／廠商名 ----------
const BANNED = ["FLUX.1", "FLUX.2", "Klein", "Super VL", "Super-VL", "NVIDIA", "Whisper", "Tesseract", "Qwen", "Nemotron", "Schnell", "Kontext", "Stirling"];
check("會員首頁公開文案不提模型／廠商名", () => {
  const m = src("src/components/MemberHome.tsx");
  for (const w of BANNED) {
    assert.ok(!m.includes(w), `MemberHome must not name ${w}`);
  }
  const route = src("src/app/api/tools/popular/route.ts");
  for (const w of BANNED) {
    assert.ok(!route.includes(w), `popular route must not name ${w}`);
  }
});

check("相關檔案都存在", () => {
  for (const f of [
    "src/components/MemberHome.tsx",
    "src/app/api/tools/popular/route.ts",
    "src/app/page.tsx",
  ]) {
    assert.ok(existsSync(f), `${f} must exist`);
  }
});

console.log(`\n${passed} member-home checks passed.`);
