// 壓縮工具三件套 + vid-compress WebM 測試（tsx 執行）
// 執行：npm run test:compression-tools
// 涵蓋：aud-compress（5 種輸出格式、無無損輸出陷阱）、img-gif-compress、
// doc-media-compress（內嵌圖片降尺寸、非 ZIP 重壓）、vid-compress WebM/VP8 選項、
// 後台可調價（feature settings）、伺服器端強制、真實大小節省計算、工具總數 100。
// 真實編碼縮小（FFmpeg.wasm / Canvas）由 scripts/cdp-compression-tools.mjs 在瀏覽器驗證。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { TOOLS, getTool, toolsByCategory } from "../src/lib/tools";
import {
  FEATURE_AUDIO_COMPRESS,
  FEATURE_GIF_COMPRESS,
  FEATURE_DOC_MEDIA_COMPRESS,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_AUDIO_COMPRESS,
  DEFAULT_GIF_COMPRESS,
  DEFAULT_DOC_MEDIA_COMPRESS,
} from "../src/lib/feature-settings";
import { calculateDynamicToolCost } from "../src/lib/pricing";
import { sizeSavingPercent, formatBytes } from "../src/lib/format";
import { rewriteWorkerImports } from "../src/lib/engine/ffmpeg-loader";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

const src = (p: string) => readFileSync(p, "utf-8");
const paramKeys = (t: NonNullable<ReturnType<typeof getTool>>, pro: boolean) =>
  (pro ? t.proParams : t.basicParams).map((p) => p.key);

// ---------- 1. 工具總數與登錄 ----------

check("總數：TOOLS 共 100 個工具（三件套新工具皆在內）", () => {
  assert.equal(TOOLS.length, 100);
  for (const id of ["aud-compress", "img-gif-compress", "doc-media-compress"]) {
    assert.ok(getTool(id), `找不到 ${id}`);
  }
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "工具 id 不可重複");
});

check("登錄：aud-compress 是音訊工具，10 點、FFmpeg.wasm、非 AI、新功能", () => {
  const tool = getTool("aud-compress")!;
  assert.equal(tool.category, "audio");
  assert.equal(tool.creditCost, 10);
  assert.equal(tool.engine, "FFmpeg.wasm");
  assert.equal(tool.isAi, undefined);
  assert.equal(tool.requiresPro, false);
  assert.equal(tool.addedAt, "2026-12-14");
  assert.equal(tool.comingSoon, undefined);
  assert.equal(tool.multiFile, true);
  assert.equal(tool.accept, "audio/*");
  assert.equal(tool.showSizeSaving, true);
  assert.ok(toolsByCategory("audio").some((t) => t.id === "aud-compress"));
});

check("登錄：aud-compress 輸入六種格式、輸出五種格式，絕無 FLAC／WAV 輸出", () => {
  const tool = getTool("aud-compress")!;
  assert.deepEqual(tool.inputFormats, ["MP3", "WAV", "FLAC", "M4A", "AAC", "OGG"]);
  assert.deepEqual(tool.outputFormats, ["MP3", "AAC", "Opus", "M4A", "OGG"]);
  // FLAC/WAV 是無損／未壓縮：列為輸出等於讓使用者以為自己在壓縮，絕對不可出現。
  assert.ok(!tool.outputFormats.includes("FLAC"), "輸出不可有 FLAC（無損，不會變小）");
  assert.ok(!tool.outputFormats.includes("WAV"), "輸出不可有 WAV（未壓縮，不會變小）");
});

check("參數：aud-compress 基本參數有碼率預設、五種格式、單聲道、取樣率", () => {
  const tool = getTool("aud-compress")!;
  const basic = tool.basicParams;
  const bitrate = basic.find((p) => p.key === "bitrate")!;
  assert.equal(bitrate.type, "select");
  assert.deepEqual(bitrate.options!.map((o) => o.value), ["48", "64", "96", "128", "192"]);
  assert.equal(bitrate.default, "128");
  const format = basic.find((p) => p.key === "format")!;
  assert.deepEqual(format.options!.map((o) => o.value), ["mp3", "aac", "opus", "m4a", "ogg"]);
  assert.equal(format.default, "mp3");
  assert.equal(basic.find((p) => p.key === "mono")!.type, "boolean");
  const sr = basic.find((p) => p.key === "sampleRate")!;
  assert.deepEqual(sr.options!.map((o) => o.value), ["44100", "32000", "22050", "16000"]);
  // 進階：自訂碼率 16–320、聲道選擇、自訂取樣率
  assert.ok(paramKeys(tool, true).includes("bitrate"));
  assert.equal(tool.proParams.find((p) => p.key === "bitrate")!.min, 16);
  assert.equal(tool.proParams.find((p) => p.key === "bitrate")!.max, 320);
  assert.ok(paramKeys(tool, true).includes("channels"));
  assert.ok(paramKeys(tool, true).includes("sampleRate"));
});

check("登錄：img-gif-compress 是圖片工具，10 點、只吃 GIF、有減色／降影格參數", () => {
  const tool = getTool("img-gif-compress")!;
  assert.equal(tool.category, "image");
  assert.equal(tool.creditCost, 10);
  assert.equal(tool.engine, "FFmpeg.wasm");
  assert.equal(tool.isAi, undefined);
  assert.equal(tool.addedAt, "2026-12-14");
  assert.deepEqual(tool.inputFormats, ["GIF"]);
  assert.deepEqual(tool.outputFormats, ["GIF"]);
  assert.equal(tool.accept, "image/gif");
  assert.equal(tool.showSizeSaving, true);
  const colors = tool.basicParams.find((p) => p.key === "colors")!;
  assert.deepEqual(colors.options!.map((o) => o.value), ["256", "128", "64", "32"]);
  assert.equal(colors.default, "128");
  const fps = tool.basicParams.find((p) => p.key === "fps")!;
  assert.ok(fps.options!.some((o) => o.value === "keep"), "影格率須有「維持原影格率」選項");
  assert.ok(paramKeys(tool, true).includes("maxWidth"));
});

check("登錄：doc-media-compress 是文件工具，12 點、吃 docx／pptx／xlsx、有尺寸／品質參數", () => {
  const tool = getTool("doc-media-compress")!;
  assert.equal(tool.category, "document");
  assert.equal(tool.creditCost, 12);
  assert.equal(tool.isAi, undefined);
  assert.equal(tool.addedAt, "2026-12-14");
  assert.deepEqual(tool.inputFormats, ["DOCX", "PPTX", "XLSX"]);
  assert.deepEqual(tool.outputFormats, ["DOCX", "PPTX", "XLSX"]);
  assert.equal(tool.showSizeSaving, true);
  assert.ok(tool.accept.includes(".docx") && tool.accept.includes(".pptx") && tool.accept.includes(".xlsx"));
  assert.ok(paramKeys(tool, false).includes("maxWidth"));
  assert.ok(paramKeys(tool, false).includes("quality"));
  assert.equal(tool.basicParams.find((p) => p.key === "maxWidth")!.default, "1280");
});

// ---------- 2. vid-compress WebM/VP8 ----------

check("增強：vid-compress 可選 WebM（VP8）輸出，基本與進階參數都有", () => {
  const tool = getTool("vid-compress")!;
  assert.ok(tool.outputFormats.includes("WebM"));
  assert.ok(tool.outputFormats.includes("MP4"));
  assert.equal(tool.basicParams.find((p) => p.key === "format")!.default, "mp4");
  assert.deepEqual(
    tool.basicParams.find((p) => p.key === "format")!.options!.map((o) => o.value),
    ["mp4", "webm"],
  );
  assert.deepEqual(
    tool.proParams.find((p) => p.key === "format")!.options!.map((o) => o.value),
    ["mp4", "webm"],
  );
  assert.equal(tool.showSizeSaving, true);
});

check("引擎：video.ts 的 WebM 路徑強制 VP8 + Vorbis 音訊（H.264/AAC 裝不進 WebM）", () => {
  const engine = src("src/lib/engine/video.ts");
  assert.ok(engine.includes('fmt === "webm"'), "要有 WebM 分支");
  assert.ok(engine.includes('"libvpx"'), "WebM 視訊須為 VP8（libvpx）：此版本 libvpx-vp9 會觸發 wasm 記憶體越界，絕不能用");
  assert.ok(!engine.includes('"libvpx-vp9"'), "全站不可再有 VP9 編碼路徑（註解提及 VP9 不算）");
  assert.ok(engine.includes("libvorbis"), "WebM 音訊須為 Vorbis：此版本 libopus 立體聲會觸發 wasm 記憶體越界，絕不能用");
  assert.ok(!engine.includes('"libopus"'), "WebM 不可用 libopus（立體聲必 crash）");
  assert.ok(engine.includes('"-b:v", "0"'), "VP8 恆定品質須用 -b:v 0 + -crf");
  assert.ok(engine.includes('"-cpu-used", "5"'), "瀏覽器端 VP8 須用 cpu-used 5 才跑得完（cpu-used 2 實測 5 秒片 300 秒只跑 15%）");
  const tools = src("src/lib/tools.ts");
  assert.ok(!tools.includes("libvpx-vp9"), "vid-convert 的 VP9 編碼器選項也要拿掉（同一個 crash）");
  assert.ok(tools.includes("WebM／VP8"), "vid-compress 文案須寫 VP8，不是 VP9");
});

check("引擎：audio.ts 的 aud-compress 分支五種編碼器都對得上輸出格式", () => {
  const engine = src("src/lib/engine/audio.ts");
  assert.ok(engine.includes('toolId === "aud-compress"'));
  assert.ok(engine.includes("libmp3lame"), "MP3 用 libmp3lame");
  assert.ok(engine.includes("libopus"), "Opus 用 libopus");
  assert.ok(engine.includes("libvorbis"), "OGG 用 libvorbis");
  assert.ok(engine.includes('"-c:a", "aac"'), "AAC/M4A 用 aac");
  assert.ok(engine.includes("無損／未壓縮，不列為輸出格式") || engine.includes("FLAC/WAV"), "須註明為何不提供 FLAC/WAV 輸出");
  assert.ok(engine.includes("OPUS_RATES") && engine.includes("48000"), "Opus 只接受 8000/12000/16000/24000/48000 Hz，44.1kHz 會讓 libopus exit=1，須箝制取樣率");
  assert.ok(engine.includes('fmt === "opus" ? "1"'), "此版本 libopus 立體聲會觸發 wasm 記憶體越界，Opus 必須強制單聲道");
  const tools = src("src/lib/tools.ts");
  assert.ok(tools.includes("Opus（語音／低碼率最省，單聲道）"), "Opus 單聲道必須在選項文案上老實註明");
});

check("引擎：image.ts 的 GIF 分支用 palettegen/paletteuse 且會探測原影格率防補幀變大", () => {
  const engine = src("src/lib/engine/image.ts");
  assert.ok(engine.includes('toolId === "img-gif-compress"'));
  assert.ok(engine.includes("palettegen"), "GIF 須用調色盤兩階段法");
  assert.ok(engine.includes("paletteuse"));
  assert.ok(engine.includes("probeFps"), "須探測原影格率，避免 fps 濾鏡補幀放大");
});

check("引擎：document.ts 的文件圖片壓縮走內嵌圖片降尺寸，不是 ZIP 重壓", () => {
  const engine = src("src/lib/engine/document.ts");
  assert.ok(engine.includes('toolId === "doc-media-compress"'));
  assert.ok(engine.includes("word/media/") && engine.includes("ppt/media/") && engine.includes("xl/media/"));
  assert.ok(engine.includes("createImageBitmap"), "圖片須解碼重壓");
  assert.ok(engine.includes("已經夠小，壓縮後沒有變小"), "壓不小時要誠實失敗、不扣點");
  assert.ok(engine.includes("沒有可壓縮的內嵌圖片"), "無圖片時要誠實失敗");
});

// ---------- 3. 大小節省計算（真實數字邏輯） ----------

check("計算：sizeSavingPercent 算出正確的節省 %（含變大與零輸入）", () => {
  assert.equal(sizeSavingPercent(1_000_000, 250_000), 75);
  assert.equal(sizeSavingPercent(1_000_000, 1_000_000), 0);
  assert.equal(sizeSavingPercent(100_000, 120_000), -20);
  assert.equal(sizeSavingPercent(0, 0), 0);
  assert.equal(sizeSavingPercent(1_769_000, 163_000), 91);
  assert.equal(formatBytes(1_769_000), "1.69 MB");
});

check("顯示：ToolWorkspace 的壓縮面板用真實總大小與節省 %，變大時老實顯示", () => {
  const ws = src("src/components/ToolWorkspace.tsx");
  assert.ok(ws.includes("tool.showSizeSaving"), "面板須由 showSizeSaving 旗標控制");
  assert.ok(ws.includes("壓縮前："), "須顯示壓縮前大小");
  assert.ok(ws.includes("壓縮後："), "須顯示壓縮後大小");
  assert.ok(ws.includes("已節省"), "須顯示已節省 %");
  assert.ok(ws.includes("反而變大"), "變大時不可只報喜，要顯示變大");
  assert.ok(ws.includes("sizeSavingPercent"), "須用共用的節省 % 計算");
});

// ---------- 4. 後台可調價 + 伺服器端強制 ----------

check("設定：三個壓縮功能都在 FEATURE_SETTING_KEYS，預設開啟、單價 10／10／12", () => {
  for (const k of [FEATURE_AUDIO_COMPRESS, FEATURE_GIF_COMPRESS, FEATURE_DOC_MEDIA_COMPRESS]) {
    assert.ok((FEATURE_SETTING_KEYS as readonly string[]).includes(k), `${k} 不在 KEY 清單`);
    assert.ok(k in FEATURE_DEFAULTS, `${k} 不在 FEATURE_DEFAULTS`);
  }
  assert.deepEqual(DEFAULT_AUDIO_COMPRESS, { enabled: true, pricePoints: 10 });
  assert.deepEqual(DEFAULT_GIF_COMPRESS, { enabled: true, pricePoints: 10 });
  assert.deepEqual(DEFAULT_DOC_MEDIA_COMPRESS, { enabled: true, pricePoints: 12 });
});

check("計費：管理員單價覆寫登錄價（override 取代、非相加），未覆寫時用登錄價", () => {
  const tool = getTool("aud-compress")!;
  const withOverride = calculateDynamicToolCost(tool, {}, 1, false, { isFreeTrial: false, discountPercent: 0 }, 7);
  assert.equal(withOverride.baseCost, 7);
  assert.equal(withOverride.totalCost, 7);
  const noOverride = calculateDynamicToolCost(tool, {}, 1, false, { isFreeTrial: false, discountPercent: 0 });
  assert.equal(noOverride.baseCost, 10);
  const gif = calculateDynamicToolCost(getTool("img-gif-compress")!, {}, 2, false, { isFreeTrial: false, discountPercent: 0 }, 10);
  assert.equal(gif.totalCost, 20, "兩檔 × 10 點");
});

check("接線：/api/jobs 伺服器端強制三件套開關與單價", () => {
  const route = src("src/app/api/jobs/route.ts");
  for (const [id, getter] of [
    ["aud-compress", "getAudioCompressSettings"],
    ["img-gif-compress", "getGifCompressSettings"],
    ["doc-media-compress", "getDocMediaCompressSettings"],
  ] as const) {
    assert.ok(route.includes(`tool.id === "${id}"`), `jobs route 沒有 ${id} 的強制區塊`);
    assert.ok(route.includes(getter), `jobs route 沒有引用 ${getter}`);
  }
  assert.ok(route.includes("audioCompressPrice ?? gifCompressPrice ?? docMediaCompressPrice"));
});

check("接線：/admin/features 有 15／16／17 區（開關＋單價）", () => {
  const page = src("src/app/admin/features/page.tsx");
  for (const [title, key] of [
    ["15. 音檔壓縮", "FEATURE_AUDIO_COMPRESS"],
    ["16. GIF 動圖壓縮", "FEATURE_GIF_COMPRESS"],
    ["17. 文件圖片壓縮", "FEATURE_DOC_MEDIA_COMPRESS"],
  ] as const) {
    assert.ok(page.includes(title), `管理頁沒有「${title}」區`);
    assert.ok(page.includes(key), `管理頁沒有 ${key}`);
  }
  assert.ok(page.includes("22 項功能"), "管理頁標題須為 22 項功能");
});

check("接線：seed 與 SQL 都有三個壓縮功能設定（SQL 冪等、無 // 註解）", () => {
  const seed = src("src/lib/seed.ts");
  for (const k of ["feature_audio_compress", "feature_gif_compress", "feature_doc_media_compress"]) {
    assert.ok(seed.includes(k), `seed 沒有 ${k}`);
  }
  const sql = src("scripts/sql/compression-tools.sql");
  assert.ok(existsSync("scripts/sql/compression-tools.sql"));
  for (const k of ["feature_audio_compress", "feature_gif_compress", "feature_doc_media_compress"]) {
    assert.ok(sql.includes(k), `SQL 沒有 ${k}`);
  }
  assert.ok(sql.includes("on conflict (key) do nothing"), "SQL 必須冪等");
  assert.ok(!sql.includes("//"), "SQL 不可用 // 註解（PostgreSQL 會報 42601）");
  assert.ok(sql.includes("自我檢查"));
});

// ---------- 5. 誠實性：沒做的假功能不存在 ----------

check("誠實：沒有假的文件重壓縮工具，也沒有 AVIF 輸出", () => {
  assert.equal(getTool("doc-compress"), undefined, "docx 重壓是 no-op，不可有此工具");
  assert.equal(getTool("docx-compress"), undefined);
  const imgCompress = getTool("img-compress")!;
  assert.ok(!imgCompress.outputFormats.includes("AVIF"), "AVIF 已知 Chromium 會默默回傳 PNG，不可加");
  assert.equal(imgCompress.showSizeSaving, true, "既有圖片壓縮也顯示真實節省 %");
  assert.equal(getTool("vid-compress")!.showSizeSaving, true);
  assert.equal(getTool("pdf-compress")!.showSizeSaving, true);
});

check("文案：全站工具數處處都是 100，沒有殘留的 68 個工具", () => {
  assert.ok(!src("src/lib/festival.ts").includes("68 個"));
  assert.ok(!src("src/app/admin/campaigns/page.tsx").includes("68 個"));
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(!src("src/lib/tools.ts").includes("68 個"));
});

check("FFmpeg 載入器：worker blob 的相對匯入改寫成 blob URL（否則 ff.load() 永遠卡 5%）", () => {
  const workerSrc = [
    `import { CORE_URL, FFMessageType } from "./const.js";`,
    `import { ERROR_NOT_LOADED } from './errors.js';`,
    `const x = 1;`,
  ].join("\n");
  const fixed = rewriteWorkerImports(workerSrc, "blob:http://x/const", "blob:http://x/errors");
  assert.ok(fixed.includes(`"blob:http://x/const"`), "雙引號 const 匯入改寫");
  assert.ok(fixed.includes(`'blob:http://x/errors'`), "單引號 errors 匯入改寫");
  assert.ok(!fixed.includes("./const.js") && !fixed.includes("./errors.js"), "不可殘留相對匯入");
  assert.ok(fixed.includes("const x = 1;"), "其餘程式碼不動");
  assert.throws(() => rewriteWorkerImports(`import {} from "./const.js";`, "b:c", "b:e"), /匯入路徑已變更/, "上游改了匯入路徑要大聲失敗，不要靜默用壞掉的 worker");
  assert.ok(src("src/lib/engine/ffmpeg-loader.ts").includes("buildWorkerURL"), "loadCore 用改寫後的 worker blob");
});

console.log(`\ncompression-tools: ${passed} checks passed`);
