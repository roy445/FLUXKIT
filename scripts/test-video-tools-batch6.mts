// 影片工具批次 6 測試（2026-12-15）：影片綠幕去背、影片畫面穩定、影片抽幀打包。
// 執行：npm run test:video-tools-batch6
// 涵蓋：登錄（100 工具、價格、addedAt、無 AI 標示、無比對滑桿）、
// chromakey 參數組裝與預覽 alpha、deshake 強度預設、抽幀張數數學與
// 300 張上限阻擋、後台設定預設、/api/jobs 伺服器端計價接線、
// 公開設定 API、工作區接線（客製化元件、render-before-charge、誠實文案、無模型名）。
// 真實瀏覽器行為由 scripts/cdp-video-tools-batch6.mjs 驗證。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_VIDEO_CHROMAKEY,
  FEATURE_VIDEO_STABILIZE,
  FEATURE_VIDEO_FRAMES,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_VIDEO_CHROMAKEY,
  DEFAULT_VIDEO_STABILIZE,
  DEFAULT_VIDEO_FRAMES,
} from "../src/lib/feature-settings";
import {
  CHROMAKEY_PRESETS,
  buildChromakeyFilter,
  chromakeyColourSource,
  chromakeyPreviewAlpha,
  normalizeHexColour,
  hexToRgb,
  STABILIZE_PRESETS,
  stabilizePreset,
  buildDeshakeFilter,
  FRAMES_MAX_COUNT,
  FRAME_INTERVALS,
  planFrames,
  assertFramesAllowed,
  buildFrameSelectFilter,
} from "../src/lib/video-tools";
import { calculateDynamicToolCost } from "../src/lib/pricing";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

const NEW_TOOLS = [
  { id: "vid-chromakey", price: 25 },
  { id: "vid-stabilize", price: 25 },
  { id: "vid-frames", price: 15 },
] as const;

// ---------- 1. 登錄 ----------
check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "工具 id 不可重複");
});

check("登錄：三個新工具皆影片分類、價格正確、addedAt 2026-12-15、須登入、非 PRO、無 AI、無比對滑桿", () => {
  for (const { id, price } of NEW_TOOLS) {
    const tool = getTool(id)!;
    assert.ok(tool, `${id} 必須存在`);
    assert.equal(tool.category, "video", id);
    assert.equal(tool.creditCost, price, id);
    assert.equal(tool.addedAt, "2026-12-15", id);
    assert.equal(tool.requiresLogin, true, id);
    assert.equal(tool.requiresPro, false, id);
    assert.ok(!tool.isAi && !tool.ai, `${id} 不是 AI 工具，不可標 AI`);
    assert.ok(!tool.compareBeforeAfter, `${id} 不可有前後比對滑桿`);
    assert.ok(!/nvidia|whisper|flux|gpt|openai/i.test(tool.description), `${id} 公開文案不可有模型/供應商名`);
    assert.ok(tool.description.includes("不是 AI") || tool.description.includes("不使用 AI"), `${id} 要明講非 AI`);
  }
});

check("登錄：誠實文案（去背光線/色邊、穩定裁邊與大幅移動、抽幀 300 張上限不扣點）", () => {
  assert.ok(getTool("vid-chromakey")!.description.includes("光線越平"));
  assert.ok(getTool("vid-chromakey")!.description.includes("色邊"));
  assert.ok(getTool("vid-stabilize")!.description.includes("裁掉一圈邊緣"));
  assert.ok(getTool("vid-stabilize")!.description.includes("大幅移動"));
  assert.ok(getTool("vid-frames")!.description.includes("300 張"));
  assert.ok(getTool("vid-frames")!.description.includes("不扣點"));
});

// ---------- 2. 綠幕去背參數 ----------
check("去背：綠幕/藍幕預設色與顏色正規化", () => {
  assert.deepEqual(CHROMAKEY_PRESETS.map((p) => p.colour), ["#00B140", "#0047BB"]);
  assert.equal(normalizeHexColour("#00b140"), "#00B140");
  assert.equal(normalizeHexColour("0047bb"), "#0047BB");
  assert.equal(normalizeHexColour("綠色"), null);
  assert.deepEqual(hexToRgb("#00B140"), { r: 0, g: 177, b: 64 });
});

check("去背：純色背景 filter（chromakey 參數、偶數尺寸、overlay shortest）", () => {
  const f = buildChromakeyFilter({
    keyColour: "#00B140", similarity: 0.15, blend: 0.1,
    width: 641, height: 361, background: { type: "colour", colour: "#1D4ED8" },
  });
  assert.ok(f.includes("chromakey=color=0x00B140:similarity=0.150:blend=0.100"), f);
  assert.ok(f.includes("scale=640:360"), f);
  assert.ok(f.includes("[bg][fg]overlay=shortest=1,format=yuv420p[vout]"), f);
  assert.equal(chromakeyColourSource("#1d4ed8", 641, 361), "color=c=0x1D4ED8:s=640x360");
});

check("去背：圖片背景 cover 裁滿不變形；參數夾在合法範圍；壞顏色丟白話錯誤", () => {
  const f = buildChromakeyFilter({
    keyColour: "#0047BB", similarity: 9, blend: -1,
    width: 640, height: 360, background: { type: "image" },
  });
  assert.ok(f.includes("scale=640:360:force_original_aspect_ratio=increase,crop=640:360"), f);
  assert.ok(f.includes("similarity=0.600:blend=0.000"), f);
  assert.throws(
    () => buildChromakeyFilter({ keyColour: "x", similarity: 0.15, blend: 0.1, width: 640, height: 360, background: { type: "image" } }),
    /沒有扣點/,
  );
});

check("去背：預覽 alpha（去背色全透明、主體色全不透明、中間過渡）", () => {
  const key = { r: 0, g: 177, b: 64 };
  assert.equal(chromakeyPreviewAlpha(0, 177, 64, key, 0.15, 0.1), 0);
  assert.equal(chromakeyPreviewAlpha(255, 0, 0, key, 0.15, 0.1), 1);
  const mid = chromakeyPreviewAlpha(0, 140, 64, key, 0.15, 0.1);
  assert.ok(mid > 0 && mid < 1, `mid=${mid}`);
});

// ---------- 3. 畫面穩定預設 ----------
check("穩定：三段強度 rx/ry 與裁邊比例（輕微 8/98%、標準 16/96%、強力 32/94%）", () => {
  assert.deepEqual(
    STABILIZE_PRESETS.map((p) => [p.id, p.rx, p.ry, p.cropRatio]),
    [["light", 8, 8, 0.98], ["standard", 16, 16, 0.96], ["strong", 32, 32, 0.94]],
  );
  assert.equal(stabilizePreset("亂寫").id, "standard");
});

check("穩定：deshake filter（edge=mirror、裁邊後放大回偶數原尺寸）", () => {
  const f = buildDeshakeFilter("standard", 641, 361);
  assert.ok(f.startsWith("deshake=rx=16:ry=16:edge=mirror,"), f);
  assert.ok(f.includes("crop=w='trunc(iw*0.96/2)*2'"), f);
  assert.ok(f.endsWith("scale=640:360,setsar=1,format=yuv420p"), f);
  assert.ok(buildDeshakeFilter("strong", 640, 360).includes("rx=32:ry=32"));
  assert.throws(() => buildDeshakeFilter("standard", 0, 0), /沒有扣點/);
});

// ---------- 4. 抽幀數學與上限 ----------
check("抽幀：間隔模式張數（3 秒片每 1 秒 3 張、每 0.5 秒 6 張，與實測一致）", () => {
  assert.deepEqual([...FRAME_INTERVALS], [0.5, 1, 2, 5]);
  assert.equal(planFrames(3, "interval", 1).count, 3);
  assert.equal(planFrames(3, "interval", 0.5).count, 6);
  assert.equal(planFrames(6, "interval", 1).count, 6);
  assert.equal(planFrames(6.03, "interval", 1).count, 7);
  assert.equal(planFrames(10, "interval", 5).count, 2);
  assert.equal(planFrames(0.4, "interval", 5).count, 1);
});

check("抽幀：總數模式均勻 N 張、間隔 = 時長/N", () => {
  const plan = planFrames(10, "count", 20);
  assert.equal(plan.count, 20);
  assert.equal(plan.intervalSeconds, 0.5);
  assert.equal(planFrames(7, "count", 1).count, 1);
});

check("抽幀：超過 300 張擋下並明講不扣點；剛好 300 張可跑；壞時長丟白話錯誤", () => {
  assert.equal(FRAMES_MAX_COUNT, 300);
  assert.throws(() => assertFramesAllowed(planFrames(200, "interval", 0.5)), /400 張.*300 張.*沒有扣點/);
  assert.throws(() => assertFramesAllowed(planFrames(60, "count", 301)), /301 張.*沒有扣點/);
  assertFramesAllowed(planFrames(60, "count", 300));
  assertFramesAllowed(planFrames(149.5, "interval", 0.5));
  assert.throws(() => planFrames(0, "interval", 1), /讀不到/);
  assert.throws(() => planFrames(Infinity, "count", 10), /讀不到/);
  assert.throws(() => planFrames(10, "count", 0), /至少要 1 張/);
});

check("抽幀：select filter 字串（第一張 + 每間隔一張）", () => {
  assert.equal(
    buildFrameSelectFilter(1),
    "select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,1.000000)'",
  );
  assert.throws(() => buildFrameSelectFilter(0), /沒有扣點/);
});

// ---------- 5. 後台設定與計價接線 ----------
check("設定：三個新 key 在 FEATURE_SETTING_KEYS / FEATURE_DEFAULTS，預設價格正確", () => {
  for (const key of [FEATURE_VIDEO_CHROMAKEY, FEATURE_VIDEO_STABILIZE, FEATURE_VIDEO_FRAMES]) {
    assert.ok((FEATURE_SETTING_KEYS as readonly string[]).includes(key), key);
    assert.ok(key in FEATURE_DEFAULTS, key);
  }
  assert.equal(FEATURE_SETTING_KEYS.length, 44);
  assert.deepEqual(DEFAULT_VIDEO_CHROMAKEY, { enabled: true, pricePoints: 25 });
  assert.deepEqual(DEFAULT_VIDEO_STABILIZE, { enabled: true, pricePoints: 25 });
  assert.deepEqual(DEFAULT_VIDEO_FRAMES, { enabled: true, pricePoints: 15 });
});

check("計價：管理員單價取代登錄價（override 非相加）", () => {
  const tool = getTool("vid-chromakey")!;
  const campaign = { isFreeTrial: false, discountPercent: 0 };
  assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign).totalCost, 25);
  assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign, 7).totalCost, 7);
  assert.equal(calculateDynamicToolCost(getTool("vid-frames")!, {}, 1, true, campaign).totalCost, 15);
});

check("接線：/api/jobs 三個工具皆伺服器端開關+單價、公開 API 暴露、後台 §34–36、seed 與 SQL", () => {
  const jobs = src("src/app/api/jobs/route.ts");
  for (const id of ["vid-chromakey", "vid-stabilize", "vid-frames"]) {
    assert.ok(jobs.includes(`tool.id === "${id}"`), `jobs route 缺 ${id}`);
  }
  assert.ok(jobs.includes("videoChromakeyPrice ?? videoStabilizePrice ?? videoFramesPrice"));
  const pub = src("src/app/api/features/public/route.ts");
  for (const field of ["videoChromakey", "videoStabilize", "videoFrames"]) {
    assert.ok(pub.includes(`${field}: { enabled:`), `public API 缺 ${field}`);
  }
  const admin = src("src/app/admin/features/page.tsx");
  for (const title of ["34. 影片綠幕去背", "35. 影片畫面穩定", "36. 影片抽幀打包"]) {
    assert.ok(admin.includes(title), `後台缺 ${title}`);
  }
  const seed = src("src/lib/seed.ts");
  for (const key of ["feature_video_chromakey", "feature_video_stabilize", "feature_video_frames"]) {
    assert.ok(seed.includes(key), `seed 缺 ${key}`);
  }
  const sql = src("scripts/sql/video-tools-batch6.sql");
  for (const key of ["feature_video_chromakey", "feature_video_stabilize", "feature_video_frames"]) {
    assert.ok(sql.includes(key), `SQL 缺 ${key}`);
  }
  assert.ok(sql.includes("on conflict (key) do nothing"), "SQL 必須冪等");
});

// ---------- 6. 工作區接線 ----------
check("接線：工具頁與分類頁皆直連三個客製化工作區（不落通用模板）", () => {
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  const studio = src("src/components/CategoryStudio.tsx");
  for (const [id, comp] of [
    ["vid-chromakey", "ChromaKeyWorkspace"],
    ["vid-stabilize", "StabilizeWorkspace"],
    ["vid-frames", "FramesWorkspace"],
  ] as const) {
    assert.ok(page.includes(`tool.id === "${id}" ? <${comp} />`), `工具頁缺 ${id}`);
    assert.ok(studio.includes(`tool.id === "${id}"`), `分類頁缺 ${id}`);
  }
});

check("接線：三個工作區皆 render-before-charge、無模型名；預覽標示僅供參考；抽幀先算張數擋上限", () => {
  const files = [
    "src/components/ChromaKeyWorkspace.tsx",
    "src/components/StabilizeWorkspace.tsx",
    "src/components/FramesWorkspace.tsx",
  ];
  for (const f of files) {
    const s = src(f);
    assert.ok(s.includes("useChargedRunner"), `${f} 必須用 render-before-charge 收費流程`);
    assert.ok(!/nvidia|whisper|flux\.|gpt|openai/i.test(s), `${f} 不可有模型/供應商名`);
  }
  assert.ok(src("src/components/ChromaKeyWorkspace.tsx").includes("僅供參考"));
  assert.ok(src("src/components/ChromaKeyWorkspace.tsx").includes("pickColour"), "去背要能點畫面取色");
  assert.ok(src("src/components/FramesWorkspace.tsx").includes("FRAMES_MAX_COUNT"));
  assert.ok(src("src/components/FramesWorkspace.tsx").includes("overCap"), "抽幀要在執行前擋上限");
  const engine = src("src/lib/engine/video-tools.ts");
  assert.ok(engine.includes("assertFramesAllowed"), "引擎要再擋一次 300 張上限");
  assert.ok(engine.includes('"0:a?"'), "去背/穩定要保留音訊");
});

check("文案：全站工具數處處都是 100", () => {
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(!src("src/lib/festival.ts").includes("90 個"));
  assert.ok(src("src/app/admin/campaigns/page.tsx").includes("全站 100 個工具"));
});

console.log(`\nvideo-tools-batch6: ${passed} checks passed`);
