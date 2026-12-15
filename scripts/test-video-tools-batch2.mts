// 影片工具批次 2 測試（2026-12-15）：影片畫面裁切、影片倒放、字幕燒錄、影片封面製作。
// 執行：npm run test:video-tools-batch2
// 涵蓋：登錄（90 工具、價格、addedAt、無 AI 標示、無比對滑桿）、裁切幾何、
// 倒放分段計畫與上限、SRT/VTT 解析（含格式錯誤不扣點的白話錯誤）、
// ASS 字幕顏色、後台設定預設、/api/jobs 伺服器端計價接線、公開設定 API、
// 工作區接線（客製化元件、render-before-charge、誠實文案、無模型名）。
// 真實瀏覽器行為由 scripts/cdp-video-tools-batch2.mjs 驗證。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_VIDEO_CROP,
  FEATURE_VIDEO_REVERSE,
  FEATURE_SUBTITLE_BURN,
  FEATURE_VIDEO_THUMBNAIL,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_VIDEO_CROP,
  DEFAULT_VIDEO_REVERSE,
  DEFAULT_SUBTITLE_BURN,
  DEFAULT_VIDEO_THUMBNAIL,
} from "../src/lib/feature-settings";
import {
  CROP_ASPECT_PRESETS,
  rectForAspect,
  clampCropRect,
  evenDown,
  REVERSE_MAX_SECONDS,
  reverseChunkSeconds,
  planReverseChunks,
  assertReverseAllowed,
  coverSourceRect,
  THUMBNAIL_WIDTH,
  THUMBNAIL_HEIGHT,
} from "../src/lib/video-tools";
import { parseSubtitleFile, stripSubtitleTags } from "../src/lib/subtitle-file";
import { hexToAssColour, toASS } from "../src/lib/subtitles";
import { calculateDynamicToolCost } from "../src/lib/pricing";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

const NEW_TOOLS = [
  { id: "vid-crop", price: 20 },
  { id: "vid-reverse", price: 20 },
  { id: "vid-subtitle-burn", price: 25 },
  { id: "vid-thumbnail", price: 10 },
] as const;

// ---------- 1. 登錄 ----------
check("總數：TOOLS 共 90 個工具（87 + AI 圖片批次 5 三個）", () => {
  assert.equal(TOOLS.length, 90);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "工具 id 不可重複");
});

check("登錄：四個新工具皆影片分類、價格正確、addedAt 2026-12-15、須登入、非 PRO、無 AI、無比對滑桿", () => {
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
  }
});

check("登錄：倒放明講 3 分鐘上限、字幕燒錄明講格式錯誤不扣點（誠實文案）", () => {
  assert.ok(getTool("vid-reverse")!.description.includes("3 分鐘"));
  assert.ok(getTool("vid-subtitle-burn")!.description.includes("不扣點"));
});

// ---------- 2. 裁切幾何 ----------
check("裁切：9:16 於 1920×1080 取最大置中框（608×1080，偶數）", () => {
  const r = rectForAspect(1920, 1080, 9 / 16);
  assert.equal(r.h, 1080);
  assert.equal(r.w, 608);
  assert.equal(r.x, Math.round((1920 - 608) / 2));
  assert.equal(r.y, 0);
});

check("裁切：1:1 / 4:5 / 16:9 / 直式來源皆在畫面內且偶數", () => {
  for (const p of CROP_ASPECT_PRESETS) {
    if (!p.ratio) continue;
    for (const [w, h] of [[1920, 1080], [1080, 1920], [640, 480], [854, 480]] as const) {
      const r = rectForAspect(w, h, p.ratio);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h, `${p.id} ${w}x${h}`);
      assert.equal(r.w % 2, 0);
      assert.equal(r.h % 2, 0);
      assert.ok(Math.abs(r.w / r.h - p.ratio) < 0.01, `${p.id} 比例`);
    }
  }
});

check("裁切：clampCropRect 夾回畫面內、取偶數、太小丟白話錯誤", () => {
  assert.deepEqual(clampCropRect({ x: -50, y: 900, w: 2001, h: 333 }, 1920, 1080), { x: 0, y: 748, w: 1920, h: 332 });
  assert.throws(() => clampCropRect({ x: 0, y: 0, w: 10, h: 10 }, 1920, 1080), /太小/);
  assert.equal(evenDown(607), 606);
  assert.equal(evenDown(606), 606);
});

// ---------- 3. 倒放計畫 ----------
check("倒放：分段計畫連續不重疊、覆蓋全長、最後一段可較短", () => {
  const chunks = planReverseChunks(12.5, 4);
  assert.deepEqual(chunks, [
    { start: 0, end: 4 },
    { start: 4, end: 8 },
    { start: 8, end: 12 },
    { start: 12, end: 12.5 },
  ]);
  assert.deepEqual(planReverseChunks(3, 4), [{ start: 0, end: 3 }]);
});

check("倒放：段長依畫面大小縮短（4K 2 秒、1080p 3 秒、720p 以下 4 秒）", () => {
  assert.equal(reverseChunkSeconds(3840, 2160), 2);
  assert.equal(reverseChunkSeconds(1920, 1080), 3);
  assert.equal(reverseChunkSeconds(1280, 720), 4);
  assert.equal(reverseChunkSeconds(640, 360), 4);
});

check("倒放：超過 180 秒或長度無效丟白話錯誤並明講不扣點", () => {
  assert.equal(REVERSE_MAX_SECONDS, 180);
  assert.throws(() => assertReverseAllowed(181), /3 分鐘.*沒有扣點/);
  assert.throws(() => assertReverseAllowed(0), /讀不到/);
  assert.throws(() => assertReverseAllowed(NaN), /讀不到/);
  assertReverseAllowed(180); // 剛好上限可跑
});

// ---------- 4. 字幕檔解析 ----------
const SRT = `1
00:00:01,000 --> 00:00:03,500
你好，世界

2
00:00:04,000 --> 00:00:06,000
第二行字幕
跨兩行

3
00:01:00,250 --> 00:01:02,000
<i>斜體</i>與<font color="#ff0000">顏色</font>標籤要去掉
`;

check("字幕：SRT 解析（時間、跨行、去標籤）", () => {
  const parsed = parseSubtitleFile(SRT, "a.srt");
  assert.equal(parsed.format, "srt");
  assert.equal(parsed.segments.length, 3);
  assert.deepEqual(parsed.segments[0], { start: 1, end: 3.5, text: "你好，世界" });
  assert.equal(parsed.segments[1].text, "第二行字幕\n跨兩行");
  assert.equal(parsed.segments[2].start, 60.25);
  assert.equal(parsed.segments[2].text, "斜體與顏色標籤要去掉");
});

const VTT = `WEBVTT

00:01.000 --> 00:03.000 align:start position:0%
第一條

cue-2
00:00:04.500 --> 00:00:06.000
第二條
`;

check("字幕：VTT 解析（WEBVTT 頭、cue 設定、mm:ss 與 hh:mm:ss 兩種時間）", () => {
  const parsed = parseSubtitleFile(VTT, "a.vtt");
  assert.equal(parsed.format, "vtt");
  assert.equal(parsed.segments.length, 2);
  assert.deepEqual(parsed.segments[0], { start: 1, end: 3, text: "第一條" });
  assert.equal(parsed.segments[1].start, 4.5);
});

check("字幕：副檔名騙人也能解析（.srt 內容其實是 VTT）", () => {
  const parsed = parseSubtitleFile(VTT, "wrong.srt");
  assert.equal(parsed.segments.length, 2);
});

check("字幕：空檔/亂檔丟白話錯誤並明講不扣點；時間軸壞掉的條目跳過", () => {
  assert.throws(() => parseSubtitleFile("", "a.srt"), /空的.*沒有扣點/);
  assert.throws(() => parseSubtitleFile("這不是字幕檔\n隨便寫寫", "a.srt"), /讀不懂.*沒有扣點/);
  const mixed = parseSubtitleFile("1\n壞掉的時間 --> 也是壞的\n跳過我\n\n2\n00:00:01,000 --> 00:00:02,000\n留下來\n", "a.srt");
  assert.equal(mixed.segments.length, 1);
  assert.equal(stripSubtitleTags("{\\an8}頂部字幕"), "頂部字幕");
});

check("字幕：ASS 顏色轉換（#RRGGBB → &HAABBGGRR），toASS 帶入顏色", () => {
  assert.equal(hexToAssColour("#FFD400"), "&H0000D4FF");
  assert.equal(hexToAssColour("#FFFFFF"), "&H00FFFFFF");
  assert.equal(hexToAssColour("亂寫"), "&H00FFFFFF");
  assert.equal(hexToAssColour(undefined), "&H00FFFFFF");
  const ass = toASS([{ start: 1, end: 3, text: "你好" }], { fontSize: 42, position: "bottom", primaryColour: "#FFD400" });
  assert.ok(ass.includes("&H0000D4FF"), "ASS 樣式要帶黃色");
  assert.ok(ass.includes("你好"));
});

// ---------- 5. 封面幾何 ----------
check("封面：cover 裁切置中、不變形（橫式/直式來源 → 1280×720）", () => {
  assert.equal(THUMBNAIL_WIDTH, 1280);
  assert.equal(THUMBNAIL_HEIGHT, 720);
  assert.deepEqual(coverSourceRect(1920, 1080, 1280, 720), { x: 0, y: 0, w: 1920, h: 1080 });
  const portrait = coverSourceRect(1080, 1920, 1280, 720);
  assert.equal(portrait.w, 1080);
  assert.equal(portrait.h, 608);
  assert.equal(portrait.y, Math.round((1920 - 608) / 2));
});

// ---------- 6. 後台設定與計價接線 ----------
check("設定：四個新 key 在 FEATURE_SETTING_KEYS / FEATURE_DEFAULTS，預設價格正確", () => {
  for (const key of [FEATURE_VIDEO_CROP, FEATURE_VIDEO_REVERSE, FEATURE_SUBTITLE_BURN, FEATURE_VIDEO_THUMBNAIL]) {
    assert.ok((FEATURE_SETTING_KEYS as readonly string[]).includes(key), key);
    assert.ok(key in FEATURE_DEFAULTS, key);
  }
  assert.deepEqual(DEFAULT_VIDEO_CROP, { enabled: true, pricePoints: 20 });
  assert.deepEqual(DEFAULT_VIDEO_REVERSE, { enabled: true, pricePoints: 20 });
  assert.deepEqual(DEFAULT_SUBTITLE_BURN, { enabled: true, pricePoints: 25 });
  assert.deepEqual(DEFAULT_VIDEO_THUMBNAIL, { enabled: true, pricePoints: 10 });
});

check("計價：管理員單價取代登錄價（override 非相加）", () => {
  const tool = getTool("vid-crop")!;
  const campaign = { isFreeTrial: false, discountPercent: 0 };
  const base = calculateDynamicToolCost(tool, {}, 1, true, campaign);
  const overridden = calculateDynamicToolCost(tool, {}, 1, true, campaign, 7);
  assert.equal(base.totalCost, 20);
  assert.equal(overridden.totalCost, 7);
});

check("接線：/api/jobs 四個工具皆伺服器端開關+單價、公開 API 暴露、後台 §23–26", () => {
  const jobs = src("src/app/api/jobs/route.ts");
  for (const id of ["vid-crop", "vid-reverse", "vid-subtitle-burn", "vid-thumbnail"]) {
    assert.ok(jobs.includes(`tool.id === "${id}"`), `jobs route 缺 ${id}`);
  }
  assert.ok(jobs.includes("videoCropPrice ?? videoReversePrice ?? subtitleBurnPrice ?? videoThumbnailPrice"));
  const pub = src("src/app/api/features/public/route.ts");
  for (const field of ["videoCrop", "videoReverse", "subtitleBurn", "videoThumbnail"]) {
    assert.ok(pub.includes(`${field}: { enabled:`), `public API 缺 ${field}`);
  }
  const admin = src("src/app/admin/features/page.tsx");
  for (const title of ["23. 影片畫面裁切", "24. 影片倒放", "25. 字幕燒錄", "26. 影片封面製作"]) {
    assert.ok(admin.includes(title), `後台缺 ${title}`);
  }
  const seed = src("src/lib/seed.ts");
  for (const key of ["feature_video_crop", "feature_video_reverse", "feature_subtitle_burn", "feature_video_thumbnail"]) {
    assert.ok(seed.includes(key), `seed 缺 ${key}`);
  }
});

// ---------- 7. 工作區接線 ----------
check("接線：工具頁與分類頁皆直連四個客製化工作區（不落通用模板）", () => {
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  const studio = src("src/components/CategoryStudio.tsx");
  for (const [id, comp] of [
    ["vid-crop", "VideoCropWorkspace"],
    ["vid-reverse", "VideoReverseWorkspace"],
    ["vid-subtitle-burn", "SubtitleBurnWorkspace"],
    ["vid-thumbnail", "VideoThumbnailWorkspace"],
  ] as const) {
    assert.ok(page.includes(`tool.id === "${id}" ? <${comp} />`), `工具頁缺 ${id}`);
    assert.ok(studio.includes(`tool.id === "${id}"`), `分類頁缺 ${id}`);
  }
});

check("接線：四個工作區皆 render-before-charge、無模型名、倒放明講上限、字幕先解析", () => {
  const files = [
    "src/components/VideoCropWorkspace.tsx",
    "src/components/VideoReverseWorkspace.tsx",
    "src/components/SubtitleBurnWorkspace.tsx",
    "src/components/VideoThumbnailWorkspace.tsx",
  ];
  for (const f of files) {
    const s = src(f);
    assert.ok(s.includes("useChargedRunner"), `${f} 必須用 render-before-charge 收費流程`);
    assert.ok(!/nvidia|whisper|flux\.|gpt|openai/i.test(s), `${f} 不可有模型/供應商名`);
  }
  assert.ok(src("src/components/VideoReverseWorkspace.tsx").includes("REVERSE_MAX_SECONDS"));
  assert.ok(src("src/components/SubtitleBurnWorkspace.tsx").includes("parseSubtitleFile"));
  assert.ok(src("src/lib/engine/video-tools.ts").includes("assertReverseAllowed"));
});

check("文案：全站工具數處處都是 90", () => {
  assert.ok(src("src/lib/festival.ts").includes("90 個真實檔案處理工具"));
  assert.ok(!src("src/lib/festival.ts").includes("80 個"));
});

console.log(`\nvideo-tools-batch2: ${passed} checks passed`);
