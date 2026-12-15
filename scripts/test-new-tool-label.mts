// 新功能標籤 2 週規則測試（2026-12-14 Wei：「新功能標籤持續2週」）
// 執行：npm run test:new-tool-label
// 邊界定義：上線日算第 0 天，上線後第 windowDays 天（含）仍顯示，
// 第 windowDays + 1 天起消失。預設 windowDays = 14（管理員可調）。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import { isNewTool } from "../src/lib/new-tool";
import {
  DEFAULT_NEW_TOOL_LABEL,
  FEATURE_NEW_TOOL_LABEL,
  FEATURE_SETTING_KEYS,
  FEATURE_DEFAULTS,
} from "../src/lib/feature-settings";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (f: string) => readFileSync(f, "utf-8");

// ---------- 邊界：13 天新、14 天新（含）、15 天不新 ----------
check("邊界：上線日與上線後 13／14 天是新功能，15 天起不是", () => {
  const t = { addedAt: "2026-12-01" };
  assert.equal(isNewTool(t, 14, "2026-12-01"), true, "launch day (age 0) is new");
  assert.equal(isNewTool(t, 14, "2026-12-14"), true, "age 13 is new");
  assert.equal(isNewTool(t, 14, "2026-12-15"), true, "age 14 is new (inclusive boundary)");
  assert.equal(isNewTool(t, 14, "2026-12-16"), false, "age 15 is no longer new");
  assert.equal(isNewTool(t, 14, "2027-01-01"), false, "long after launch is not new");
});

check("管理員天數生效：改 windowDays 就改到期日", () => {
  const t = { addedAt: "2026-12-01" };
  assert.equal(isNewTool(t, 7, "2026-12-08"), true, "window 7: age 7 new");
  assert.equal(isNewTool(t, 7, "2026-12-09"), false, "window 7: age 8 not new");
  assert.equal(isNewTool(t, 30, "2026-12-31"), true, "window 30: age 30 new");
  assert.equal(isNewTool(t, 30, "2027-01-01"), false, "window 30: age 31 not new");
  assert.equal(isNewTool(t, 0, "2026-12-01"), true, "window 0: launch day only");
  assert.equal(isNewTool(t, 0, "2026-12-02"), false, "window 0: next day gone");
});

check("沒有上線日期／假日期／未來日期一律不是新功能", () => {
  assert.equal(isNewTool({}, 14, "2026-12-14"), false, "no addedAt");
  assert.equal(isNewTool({ addedAt: undefined }, 14, "2026-12-14"), false, "undefined addedAt");
  assert.equal(isNewTool({ addedAt: "2026-13-01" }, 14, "2026-12-14"), false, "invalid month");
  assert.equal(isNewTool({ addedAt: "2026-02-30" }, 14, "2026-12-14"), false, "invalid day");
  assert.equal(isNewTool({ addedAt: "not-a-date" }, 14, "2026-12-14"), false, "garbage");
  assert.equal(isNewTool({ addedAt: "2026-12-20" }, 14, "2026-12-14"), false, "future launch date");
});

check("預設值：開啟、14 天（2 週）", () => {
  assert.deepEqual(DEFAULT_NEW_TOOL_LABEL, { enabled: true, windowDays: 14 });
  assert.ok(
    (FEATURE_SETTING_KEYS as readonly string[]).includes(FEATURE_NEW_TOOL_LABEL),
    "setting key must be registered",
  );
  assert.deepEqual(FEATURE_DEFAULTS[FEATURE_NEW_TOOL_LABEL], DEFAULT_NEW_TOOL_LABEL);
  // isNewTool 不帶天數時用同一個預設值。
  assert.equal(isNewTool({ addedAt: "2026-12-01" }, undefined, "2026-12-15"), true);
  assert.equal(isNewTool({ addedAt: "2026-12-01" }, undefined, "2026-12-16"), false);
});

// ---------- 登錄檔：真實上線日期，靜態 isNew 已移除 ----------
const EXPECTED_ADDED_AT: Record<string, string> = {
  "vid-subtitles": "2026-12-01",
  "vid-enhance": "2026-12-01",
  "img-watermark-remove": "2026-12-03",
  "vid-watermark": "2026-12-03",
  "vid-watermark-remove": "2026-12-03",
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

check("登錄檔：只有 39 個工具有上線日期，日期與真實上線日一致", () => {
  const withDate = TOOLS.filter((t) => t.addedAt);
  assert.equal(withDate.length, 39, "exactly 39 tools carry addedAt");
  for (const [id, date] of Object.entries(EXPECTED_ADDED_AT)) {
    assert.equal(getTool(id)?.addedAt, date, `${id} addedAt must be ${date}`);
    assert.ok(!getTool(id)?.comingSoon, `${id} must be usable, not comingSoon`);
  }
  // 擴充過但不是新工具的 img-watermark 沒有上線日期，永遠不標新。
  assert.equal(getTool("img-watermark")?.addedAt, undefined);
});

check("登錄檔：靜態 isNew 旗標已完全移除（單一真相來源）", () => {
  for (const t of TOOLS) {
    assert.ok(!("isNew" in t), `${t.id} must not carry the old static isNew flag`);
  }
  const toolsSrc = src("src/lib/tools.ts");
  assert.ok(!toolsSrc.includes("isNew: true"), "tools.ts must not set isNew");
  assert.ok(!toolsSrc.includes("isNew?:"), "ToolDef must not declare isNew");
});

// ---------- 會員首頁「新功能」區：只顯示期限內的工具 ----------
check("新功能區（2026-12-15）：39 個都在期限內，全部顯示", () => {
  const list = TOOLS.filter((t) => isNewTool(t, 14, "2026-12-15") && !t.comingSoon);
  assert.deepEqual(
    list.map((t) => t.id).sort(),
    Object.keys(EXPECTED_ADDED_AT).sort(),
  );
});

check("新功能區隨時間自動縮小：過期工具自己消失", () => {
  const idsOn = (today: string) =>
    TOOLS.filter((t) => isNewTool(t, 14, today) && !t.comingSoon).map((t) => t.id);
  // 12/16：12/1 上線的字幕與畫質提升到期（15 天），剩 37 個。
  const dec16 = idsOn("2026-12-16");
  assert.equal(dec16.length, 37);
  assert.ok(!dec16.includes("vid-subtitles") && !dec16.includes("vid-enhance"));
  // 12/18：12/3 上線的浮水印三件套到期，剩 34 個。
  const dec18 = idsOn("2026-12-18");
  assert.equal(dec18.length, 34);
  assert.ok(!dec18.includes("img-watermark-remove"));
  // 12/29：12/14 上線的壓縮三件套到期，只剩 12/15 上線的批次 1–9 二十九個（第 14 天）。
  assert.equal(idsOn("2026-12-29").length, 29);
  // 12/30：12/15 上線的二十九個也到期，整區清空（區會自動隱藏）。
  assert.equal(idsOn("2026-12-30").length, 0);
});

// ---------- 顯示面：全部走同一個 isNewTool 判斷 ----------
check("會員首頁用 isNewTool 計算，不再讀靜態旗標；天數讀公開設定", () => {
  const m = src("src/components/MemberHome.tsx");
  assert.ok(m.includes("isNewTool(t, newLabel.windowDays)"), "new section must use isNewTool with the admin window");
  assert.ok(!m.includes(".isNew"), "MemberHome must not read the old static flag");
  assert.ok(m.includes('fetch("/api/features/public")'), "window days must come from the public settings API");
  assert.ok(m.includes("DEFAULT_NEW_TOOL_LABEL"), "must fall back to the code default (14 days)");
});

check("公開設定 API 回傳標籤天數；後台有第 18 區可調整", () => {
  const route = src("src/app/api/features/public/route.ts");
  assert.ok(route.includes("getNewToolLabelSettings"), "public API must read the admin setting");
  assert.ok(route.includes("newToolLabel"), "public API must expose newToolLabel");
  const admin = src("src/app/admin/features/page.tsx");
  assert.ok(admin.includes('title="18. 新功能標籤"'), "admin must have the label section");
  assert.ok(admin.includes("FEATURE_NEW_TOOL_LABEL"), "admin must save the label setting key");
  assert.ok(admin.includes("windowDays"), "admin must edit windowDays");
});

console.log(`\n${passed} new-tool-label checks passed.`);
