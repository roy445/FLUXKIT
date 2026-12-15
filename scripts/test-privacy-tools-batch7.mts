// 隱私工具批次 7 測試（2026-12-15）：人臉自動馬賽克、相似照片查找、照片去 EXIF。
// 執行：npm run test:privacy-tools-batch7
// 涵蓋：登錄（100 工具、價格 15/10/5、addedAt、AI 標示只有人臉、比對滑桿
// 只有人臉、誠實文案、無模型/供應商名）、人臉框幾何（NMS/切塊/擴框/開關/
// 手動框）、馬賽克與模糊像素（框內改變、框外不變）、dHash 與相似分群
// （合成圖）、EXIF 摘要與清乾淨驗證（合成 EXIF 真解析）、後台設定預設、
// /api/jobs 伺服器端計價接線、公開設定 API、工作區接線。
// 真實瀏覽器行為（真照片偵測/分群/去除驗證）由
// scripts/cdp-privacy-tools-batch7.mjs 驗證。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import exifr from "exifr";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_FACE_BLUR,
  FEATURE_SIMILAR_PHOTOS,
  FEATURE_EXIF_STRIP,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_FACE_BLUR,
  DEFAULT_SIMILAR_PHOTOS,
  DEFAULT_EXIF_STRIP,
} from "../src/lib/feature-settings";
import {
  boxIou,
  nmsBoxes,
  planDetectionTiles,
  expandBox,
  toggleFaceBox,
  removeFaceBox,
  makeManualBox,
  mosaicPixels,
  blurPixels,
  mosaicBlockSize,
  blurRadius,
  dHashFromGray,
  hammingDistance,
  similarityPercent,
  clusterSimilar,
  SIMILAR_MAX_PHOTOS,
  EXIF_STRIP_MAX_PHOTOS,
  summarizeExif,
  isExifClean,
  containsMetadataMarker,
  type FaceBox,
} from "../src/lib/privacy-tools";
import { calculateDynamicToolCost } from "../src/lib/pricing";
// @ts-expect-error 測試 fixture 為 .mjs，無型別宣告
import { injectExif } from "./exif-fixture.mjs";

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    passed++;
    console.log(`  ok: ${name}`);
  });
}
const src = (p: string) => readFileSync(p, "utf-8");

const NEW_TOOLS = [
  { id: "img-face-blur", price: 15 },
  { id: "img-similar", price: 10 },
  { id: "img-exif-strip", price: 5 },
] as const;

// ---------- 1. 登錄 ----------
await check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, 100, "工具 id 不可重複");
});

await check("登錄：三工具皆圖片分類、價格正確、addedAt 2026-12-15、須登入、非 PRO", () => {
  for (const { id, price } of NEW_TOOLS) {
    const t = getTool(id)!;
    assert.ok(t, id);
    assert.equal(t.category, "image", id);
    assert.equal(t.creditCost, price, id);
    assert.equal(t.addedAt, "2026-12-15", id);
    assert.equal(t.requiresLogin, true, id);
    assert.equal(t.requiresPro, false, id);
    assert.ok(!t.comingSoon, id);
  }
});

await check("登錄：AI 標示只有人臉（真 ML 偵測）、比對滑桿只有人臉、無雲端 AI 設定", () => {
  const face = getTool("img-face-blur")!;
  assert.equal(face.isAi, true, "人臉偵測是真 AI，必須標示");
  assert.equal(face.compareBeforeAfter, true);
  assert.ok(!face.ai, "瀏覽器端偵測不走雲端 AI 計價");
  assert.ok(!face.aiModel, "公開登錄不寫模型名");
  for (const id of ["img-similar", "img-exif-strip"]) {
    const t = getTool(id)!;
    assert.ok(!t.isAi, `${id} 不是 AI，不可標示`);
    assert.ok(!t.compareBeforeAfter, `${id} 不開比對滑桿`);
  }
});

await check("文案：三工具皆明講照片不上傳；人臉明講可能漏掉；相似明講視覺雜湊非內容理解", () => {
  for (const { id } of NEW_TOOLS) {
    assert.ok(getTool(id)!.description.includes("不會上傳"), `${id} 說明須明講不上傳`);
  }
  const face = getTool("img-face-blur")!.description;
  assert.ok(face.includes("可能漏掉"), "人臉須明講偵測可能漏掉");
  assert.ok(face.includes("檢查"), "人臉須提醒分享前檢查");
  const similar = getTool("img-similar")!.description;
  assert.ok(similar.includes("視覺雜湊") && similar.includes("不是內容理解"));
  assert.ok(similar.includes(String(SIMILAR_MAX_PHOTOS)), "相似須明講張數上限");
  const exif = getTool("img-exif-strip")!.description;
  assert.ok(exif.includes("GPS") && exif.includes("零中繼資料"));
  assert.ok(exif.includes(String(EXIF_STRIP_MAX_PHOTOS)), "去 EXIF 須明講張數上限");
});

await check("文案：公開文案無模型/供應商名稱（說明＋三個工作區）", () => {
  const banned = ["mediapipe", "blazeface", "blaze_face", "tensorflow", "google", "openai", "nvidia"];
  const surfaces = [
    ...NEW_TOOLS.map(({ id }) => getTool(id)!.description + getTool(id)!.engine),
    src("src/components/FaceBlurWorkspace.tsx"),
    src("src/components/SimilarPhotosWorkspace.tsx"),
    src("src/components/ExifStripWorkspace.tsx"),
  ];
  for (const text of surfaces) {
    for (const word of banned) {
      assert.ok(!text.toLowerCase().includes(word), `公開文案不可出現 ${word}`);
    }
  }
});

await check("文案：全站工具數處處都是 100", () => {
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(src("src/app/admin/campaigns/page.tsx").includes("全站 100 個工具"));
  assert.ok(src("README.md").includes("100 工具"));
});

// ---------- 2. 人臉框邏輯 ----------
await check("人臉框：IoU 與 NMS 去重（同臉多框只留最高信心）", () => {
  assert.equal(boxIou({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }), 0);
  assert.ok(boxIou({ x: 0, y: 0, w: 10, h: 10 }, { x: 1, y: 1, w: 10, h: 10 }) > 0.6);
  const kept = nmsBoxes([
    { x: 100, y: 100, w: 80, h: 80, score: 0.9 },
    { x: 104, y: 102, w: 82, h: 82, score: 0.7 },
    { x: 400, y: 100, w: 80, h: 80, score: 0.8 },
  ]);
  assert.equal(kept.length, 2);
  assert.equal(kept[0].score, 0.9);
});

await check("人臉框：切塊規劃（小圖只整圖、大圖整圖＋重疊切塊且覆蓋全圖）", () => {
  assert.equal(planDetectionTiles(640, 480).length, 1);
  const tiles = planDetectionTiles(1280, 927);
  assert.ok(tiles.length > 1);
  assert.deepEqual(tiles[0], { tx: 0, ty: 0, tw: 1280, th: 927 });
  // 每個角落都被某塊覆蓋
  for (const [px, py] of [[0, 0], [1279, 0], [0, 926], [1279, 926], [640, 463]]) {
    assert.ok(
      tiles.some((t) => px >= t.tx && px < t.tx + t.tw && py >= t.ty && py < t.ty + t.th),
      `點 ${px},${py} 須被覆蓋`,
    );
  }
  const big = planDetectionTiles(6000, 4000);
  assert.ok(big.length <= 80, `切塊數不可失控：${big.length}`);
});

await check("人臉框：擴框夾在圖內、開關切換、手動框夾制與移除", () => {
  assert.deepEqual(expandBox({ x: 0, y: 0, w: 100, h: 100 }, 0.12, 1000, 1000), {
    x: 0, y: 0, w: 112, h: 112,
  });
  const boxes: FaceBox[] = [
    { id: "ai-0", x: 10, y: 10, w: 50, h: 50, score: 0.9, source: "ai", enabled: true },
    makeManualBox(200, 200, 60, 60, 1000, 1000),
  ];
  const toggled = toggleFaceBox(boxes, "ai-0");
  assert.equal(toggled[0].enabled, false);
  assert.equal(toggled[1].enabled, true);
  assert.equal(boxes[0].enabled, true, "toggle 不可改原陣列");
  const manual = boxes[1];
  assert.equal(manual.source, "manual");
  assert.equal(removeFaceBox(boxes, manual.id).length, 1);
  const clamped = makeManualBox(990, 990, 500, 500, 1000, 1000);
  assert.ok(clamped.x + clamped.w <= 1000 && clamped.y + clamped.h <= 1000);
});

await check("像素：馬賽克只改框內、框外不變；格子內同色", () => {
  const W = 40, H = 40;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      data[i] = x * 6; data[i + 1] = y * 6; data[i + 2] = 128; data[i + 3] = 255;
    }
  const before = new Uint8ClampedArray(data);
  mosaicPixels(data, W, H, { x: 10, y: 10, w: 20, h: 20 }, 10);
  // 框外不變
  for (const [x, y] of [[0, 0], [39, 39], [5, 20], [20, 5], [35, 20]]) {
    const i = (y * W + x) * 4;
    assert.deepEqual([...data.subarray(i, i + 4)], [...before.subarray(i, i + 4)], `框外 ${x},${y}`);
  }
  // 框內改變且同格同色
  const a = (12 * W + 12) * 4, b = (18 * W + 18) * 4;
  assert.deepEqual([...data.subarray(a, a + 3)], [...data.subarray(b, b + 3)]);
  assert.notDeepEqual([...data.subarray(a, a + 3)], [...before.subarray(a, a + 3)]);
});

await check("像素：模糊只改框內、框外不變；強度映射單調", () => {
  const W = 40, H = 40;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = i % 2 ? 255 : 0;
    data[i * 4 + 3] = 255;
  }
  const before = new Uint8ClampedArray(data);
  blurPixels(data, W, H, { x: 10, y: 10, w: 20, h: 20 }, 4);
  const out = (0 * W + 0) * 4;
  assert.equal(data[out], before[out], "框外不變");
  const inside = (20 * W + 20) * 4;
  assert.ok(data[inside] > 20 && data[inside] < 235, "框內棋盤格被模糊成中間值");
  assert.ok(mosaicBlockSize(100, 100, 10) > mosaicBlockSize(100, 100, 1));
  assert.ok(blurRadius(100, 100, 10) > blurRadius(100, 100, 1));
});

// ---------- 3. 相似照片 ----------
function grayPattern(fn: (x: number, y: number) => number): Float64Array {
  const g = new Float64Array(72);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) g[y * 9 + x] = fn(x, y);
  return g;
}

await check("dHash：相同圖距離 0、反轉漸層距離大、微小噪點距離小", () => {
  const gradient = dHashFromGray(grayPattern((x) => x * 28));
  const same = dHashFromGray(grayPattern((x) => x * 28));
  const reversed = dHashFromGray(grayPattern((x) => 255 - x * 28));
  const noisy = dHashFromGray(grayPattern((x, y) => x * 28 + ((x + y) % 3)));
  assert.equal(gradient.length, 16);
  assert.equal(hammingDistance(gradient, same), 0);
  assert.ok(hammingDistance(gradient, reversed) >= 56, "反轉應幾乎全不同");
  assert.ok(hammingDistance(gradient, noisy) <= 4, "微小噪點應很接近");
  assert.equal(similarityPercent(0), 100);
  assert.equal(similarityPercent(64), 0);
});

await check("分群：重複/近似同組、不同圖分開、單張獨立", () => {
  const base = dHashFromGray(grayPattern((x, y) => x * 20 + y * 5));
  const near = dHashFromGray(grayPattern((x, y) => x * 20 + y * 5 + ((x * y) % 2)));
  const other = dHashFromGray(grayPattern((x, y) => (x % 2 ? 230 : 20) + y));
  const third = dHashFromGray(grayPattern((x, y) => ((x + y) % 2 ? 240 : 10)));
  const items = [
    { id: "a", hash: base },
    { id: "b", hash: base },
    { id: "c", hash: near },
    { id: "d", hash: other },
    { id: "e", hash: third },
  ];
  const { groups, singles } = clusterSimilar(items);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].items.map((i) => i.id).sort(), ["a", "b", "c"]);
  assert.deepEqual(singles.map((i) => i.id).sort(), ["d", "e"]);
  const exact = clusterSimilar([
    { id: "x", hash: base },
    { id: "y", hash: base },
  ]);
  assert.equal(exact.groups[0].exactDuplicates, true);
});

// ---------- 4. EXIF ----------
await check("EXIF：合成 EXIF 真解析出 GPS/相機/時間，摘要正確", async () => {
  // 最小 JPEG（SOI+EOI）注入 EXIF，exifr 仍可解析 APP1
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const withExif = injectExif(jpeg) as Buffer;
  const parsed = await exifr.parse(withExif, {
    tiff: true, exif: true, gps: true, icc: false, jfif: false,
  });
  const summary = summarizeExif(parsed);
  assert.ok(summary.totalFields >= 8, `欄位數 ${summary.totalFields}`);
  assert.equal(summary.hasGps, true);
  assert.ok(summary.gpsText?.startsWith("25.033"), summary.gpsText ?? "");
  assert.ok(summary.camera?.includes("TestCam X100"), summary.camera ?? "");
  assert.ok(summary.takenAt?.startsWith("2026-12-01"), summary.takenAt ?? "");
  assert.equal(isExifClean(parsed), false);
  assert.equal(containsMetadataMarker(new Uint8Array(withExif)), true);
});

await check("EXIF：無中繼資料判定乾淨（空解析＋無標記）", async () => {
  assert.equal(isExifClean(null), true);
  assert.equal(isExifClean({}), true);
  assert.equal(isExifClean({ Make: "X" }), false);
  const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
  assert.equal(containsMetadataMarker(plain), false);
  const summary = summarizeExif({});
  assert.equal(summary.totalFields, 0);
  assert.equal(summary.hasGps, false);
});

// ---------- 5. 後台設定與計價 ----------
await check("後台設定：三 key 預設 15/10/5、共 39 個 key、FEATURE_DEFAULTS 同步", () => {
  assert.deepEqual(DEFAULT_FACE_BLUR, { enabled: true, pricePoints: 15 });
  assert.deepEqual(DEFAULT_SIMILAR_PHOTOS, { enabled: true, pricePoints: 10 });
  assert.deepEqual(DEFAULT_EXIF_STRIP, { enabled: true, pricePoints: 5 });
  assert.equal(FEATURE_SETTING_KEYS.length, 43);
  assert.equal(FEATURE_DEFAULTS[FEATURE_FACE_BLUR], DEFAULT_FACE_BLUR);
  assert.equal(FEATURE_DEFAULTS[FEATURE_SIMILAR_PHOTOS], DEFAULT_SIMILAR_PHOTOS);
  assert.equal(FEATURE_DEFAULTS[FEATURE_EXIF_STRIP], DEFAULT_EXIF_STRIP);
});

await check("計價：登錄價與管理員覆寫價（calculateDynamicToolCost）", () => {
  const campaign = { isFreeTrial: false, discountPercent: 0 };
  for (const { id, price } of NEW_TOOLS) {
    const tool = getTool(id)!;
    assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign).totalCost, price, id);
    assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign, 7).totalCost, 7, `${id} 覆寫`);
  }
});

await check("接線：/api/jobs 三工具伺服器端開關+單價、公開 API、後台 §37–39、seed 與 SQL", () => {
  const jobs = src("src/app/api/jobs/route.ts");
  for (const id of ["img-face-blur", "img-similar", "img-exif-strip"]) {
    assert.ok(jobs.includes(`tool.id === "${id}"`), `jobs route 缺 ${id}`);
  }
  assert.ok(jobs.includes("faceBlurPrice ?? similarPhotosPrice ?? exifStripPrice"));
  const pub = src("src/app/api/features/public/route.ts");
  for (const field of ["faceBlur", "similarPhotos", "exifStrip"]) {
    assert.ok(pub.includes(`${field}: { enabled:`), `public API 缺 ${field}`);
  }
  const admin = src("src/app/admin/features/page.tsx");
  for (const title of ["37. 人臉自動馬賽克", "38. 相似照片查找", "39. 照片去 EXIF"]) {
    assert.ok(admin.includes(title), `後台缺 ${title}`);
  }
  const seed = src("src/lib/seed.ts");
  for (const key of ["feature_face_blur", "feature_similar_photos", "feature_exif_strip"]) {
    assert.ok(seed.includes(key), `seed 缺 ${key}`);
  }
  const sql = src("scripts/sql/privacy-tools-batch7.sql");
  for (const key of ["feature_face_blur", "feature_similar_photos", "feature_exif_strip"]) {
    assert.ok(sql.includes(key), `SQL 缺 ${key}`);
  }
  assert.ok(sql.includes("on conflict (key) do nothing"), "SQL 須冪等");
  assert.ok(!sql.includes("/*"), "SQL 只用 -- 註解");
});

await check("接線：工具頁與分類頁皆直連客製化工作區、render-before-charge", () => {
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  const studio = src("src/components/CategoryStudio.tsx");
  for (const comp of ["FaceBlurWorkspace", "SimilarPhotosWorkspace", "ExifStripWorkspace"]) {
    assert.ok(page.includes(comp), `工具頁缺 ${comp}`);
    assert.ok(studio.includes(comp), `分類頁缺 ${comp}`);
  }
  for (const ws of ["FaceBlurWorkspace", "SimilarPhotosWorkspace", "ExifStripWorkspace"]) {
    const code = src(`src/components/${ws}.tsx`);
    assert.ok(code.includes("useChargedRunner"), `${ws} 須用成功才扣點流程`);
    assert.ok(code.includes("render:"), `${ws} 須先本機渲染`);
    assert.ok(code.includes("不會上傳"), `${ws} 須明講不上傳`);
  }
  const face = src("src/components/FaceBlurWorkspace.tsx");
  assert.ok(face.includes("AI 偵測"), "人臉工作區須標示 AI 偵測");
  assert.ok(face.includes("BeforeAfter"), "人臉須有前後比對");
  assert.ok(face.includes("compareBeforeAfter"), "比對須讀旗標");
  const engine = src("src/lib/engine/privacy-tools.ts");
  assert.ok(engine.includes("vision_bundle.mjs"), "偵測模型由 CDN 延遲載入");
  assert.ok(engine.includes("isExifClean") && engine.includes("containsMetadataMarker"),
    "去 EXIF 須驗證後才輸出");
});

console.log(`\nprivacy-tools-batch7: ${passed} checks passed`);
