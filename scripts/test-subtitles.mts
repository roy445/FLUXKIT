// 影片自動字幕單元測試 + FFmpeg 濾鏡鏈實測（node --loader tsx 執行）
// 執行：npm run test:subtitles
// 純函式測試不需要瀏覽器；FFmpeg 實測用系統 ffmpeg 驗證與程式碼相同的
// 濾鏡鏈（scale Lanczos + hqdn3d + unsharp + ass 燒錄）確實輸出帶字幕的影片。
// 注意：系統 ffmpeg ≠ wasm core；wasm core 含 libass 是以建置設定
// （--enable-libass）與濾鏡描述字串查證，見 scripts/test-subtitles.mjs 註解。
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  formatTimestampSRT,
  formatTimestampVTT,
  formatTimestampASS,
  toSRT,
  toVTT,
  toASS,
  escapeAssText,
  mergeSegments,
  validateSegments,
  buildEnhanceFilter,
  clampProgress,
  normalizeWorkerProgress,
  mapWorkerStageProgress,
  SUPPORTED_LANGUAGES,
  resolveWhisperLanguage,
  needsTraditionalConversion,
  convertSegmentsToTraditional,
  subtitleTrackLanguage,
  type SubtitleSegment,
} from "../src/lib/subtitles";
import { getTool } from "../src/lib/tools";
import { calculateDynamicToolCost } from "../src/lib/pricing";
import { loadCore } from "../src/lib/engine/ffmpeg-loader";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

// ---------- 時間戳 ----------
check("SRT 時間戳（含 >1 小時）", () => {
  assert.equal(formatTimestampSRT(3.5), "00:00:03,500");
  assert.equal(formatTimestampSRT(3661.234), "01:01:01,234");
  assert.equal(formatTimestampSRT(0), "00:00:00,000");
});
check("VTT 時間戳用小數點", () => {
  assert.equal(formatTimestampVTT(61.005), "00:01:01.005");
});
check("ASS 時間戳用百分秒", () => {
  assert.equal(formatTimestampASS(61.05), "0:01:01.05");
});

// ---------- SRT / VTT ----------
check("toSRT 編號與箭頭格式", () => {
  const segs: SubtitleSegment[] = [
    { start: 0, end: 1.5, text: "你好" },
    { start: 2, end: 3, text: "世界" },
  ];
  assert.equal(toSRT(segs), "1\n00:00:00,000 --> 00:00:01,500\n你好\n\n2\n00:00:02,000 --> 00:00:03,000\n世界\n");
  assert.equal(toSRT([]), "");
});
check("toVTT 標頭與 <>& 跳脫", () => {
  const vtt = toVTT([{ start: 0, end: 1, text: "a<b>&c" }]);
  assert.ok(vtt.startsWith("WEBVTT\n\n"));
  assert.ok(vtt.includes("a&lt;b&gt;&amp;c"));
});

// ---------- ASS ----------
check("escapeAssText 跳脫花括號與換行", () => {
  assert.equal(escapeAssText("a{b}c\nd"), "a\\{b\\}c\\Nd");
});
check("toASS 樣式標頭與對話行", () => {
  const ass = toASS([{ start: 0, end: 2, text: "測試" }], { fontSize: 28, position: "bottom" });
  assert.ok(ass.includes("PlayResY: 720"));
  assert.ok(ass.includes("Fontname, Fontsize"));
  assert.ok(ass.includes(",Noto Sans TC,28,"));
  assert.ok(ass.includes(",2,20,20,36,1")); // Alignment=2 底部置中
  assert.ok(ass.includes("Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,測試"));
  const top = toASS([{ start: 0, end: 2, text: "測試" }], { fontSize: 20, position: "top" });
  assert.ok(top.includes(",8,20,20,36,1")); // Alignment=8 頂部置中
});

// ---------- mergeSegments ----------
check("mergeSegments 合併小間隔、超過字數上限不合併", () => {
  const segs: SubtitleSegment[] = [
    { start: 0, end: 1, text: "你好" },
    { start: 1.2, end: 2, text: "世界" },
    { start: 2.1, end: 3, text: "這是一句非常非常非常非常非常非常非常非常非常非常長的句子超過上限真的很長真的很長" },
  ];
  const merged = mergeSegments(segs, { maxGap: 0.6, maxChars: 42 });
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, "你好 世界");
  assert.equal(merged[0].end, 2);
});
check("mergeSegments 丟棄空字串並排序", () => {
  const merged = mergeSegments([
    { start: 5, end: 6, text: "後" },
    { start: 0, end: 1, text: "  " },
    { start: 1, end: 2, text: "前" },
  ]);
  assert.deepEqual(merged.map((s) => s.text), ["前", "後"]);
});
check("mergeSegments 切分過長單句", () => {
  const long = "這是一個很長的句子，需要在中間切開，才不會一次顯示太多文字在畫面上，超過兩行上限，所以要把它切成兩句字幕，分別顯示在不同的時間點，這樣觀眾才看得清楚，不會被一大段文字擋住畫面。";
  const merged = mergeSegments([{ start: 0, end: 10, text: long }], { maxChars: 42, maxDuration: 8 });
  assert.ok(merged.length >= 2);
  assert.ok(merged.every((s) => s.end > s.start));
});

// ---------- validateSegments ----------
check("validateSegments 抓出重疊與空字幕", () => {
  assert.deepEqual(validateSegments([]), ["字幕是空的：請先辨識，或手動新增至少一句字幕"]);
  const errs = validateSegments([
    { start: 0, end: 2, text: "a" },
    { start: 1.5, end: 3, text: "b" },
    { start: 4, end: 4, text: "c" },
  ]);
  assert.ok(errs.some((e) => e.includes("重疊")));
  assert.ok(errs.some((e) => e.includes("結束時間必須大於開始時間")));
  assert.deepEqual(validateSegments([{ start: 0, end: 2, text: "ok" }]), []);
});

// ---------- buildEnhanceFilter ----------
check("buildEnhanceFilter 各解析度與開關", () => {
  assert.equal(
    buildEnhanceFilter({ resolution: "1080p", denoise: true, sharpen: 0.8 }),
    "scale=1920:-2:flags=lanczos,hqdn3d=1.5:1.5:6:6,unsharp=5:5:0.80:5:5:0.0"
  );
  assert.equal(buildEnhanceFilter({ resolution: "4k", denoise: false, sharpen: 0 }), "scale=3840:-2:flags=lanczos");
  assert.equal(buildEnhanceFilter({ resolution: "2k", denoise: true, sharpen: 0 }), "scale=2560:-2:flags=lanczos,hqdn3d=1.5:1.5:6:6");
  assert.equal(buildEnhanceFilter({ resolution: "original", denoise: false, sharpen: 0 }), "");
  assert.equal(buildEnhanceFilter({ resolution: "original", denoise: true, sharpen: 1.5 }), "hqdn3d=1.5:1.5:6:6,unsharp=5:5:1.50:5:5:0.0");
});

// ---------- 進度正規化：8575% 迴歸 ----------
// 截圖案例：Transformers.js 回報 progress = 85.75（0–100 百分比），
// 舊版又乘 100 得到 8575%。正規化後必須是 86，絕不是 8575。
check("normalizeWorkerProgress：百分比與小數兩種尺度都收斂到 0–100", () => {
  assert.equal(normalizeWorkerProgress(85.75), 86);
  assert.equal(normalizeWorkerProgress(0.85), 85);
  assert.equal(normalizeWorkerProgress(150), 100);
  assert.equal(normalizeWorkerProgress(-5), 0);
  assert.equal(normalizeWorkerProgress(100), 100);
  assert.equal(normalizeWorkerProgress(0), 0);
  assert.equal(normalizeWorkerProgress(NaN), 0);
});
check("clampProgress 永遠不出 0–100", () => {
  assert.equal(clampProgress(8575), 100);
  assert.equal(clampProgress(-20), 0);
  assert.equal(clampProgress(99.6), 100);
});
check("mapWorkerStageProgress：截圖案例完整鏈路不超過 100", () => {
  // 85.75（百分比）→ 正規化 86 → 下載階段 5–25% 區間
  const shown = mapWorkerStageProgress("loading-model", 85.75);
  assert.equal(shown, 22);
  assert.ok(shown <= 100 && shown >= 0);
  // 辨識階段用 0–1 小數 0.5 → 50 → 25–95% 區間
  assert.equal(mapWorkerStageProgress("transcribing", 0.5), 60);
  assert.equal(mapWorkerStageProgress("transcribing", 1), 95);
  assert.equal(mapWorkerStageProgress("loading-model", 100), 25);
});

// ---------- 工具拆分：字幕與畫質提升是兩個工具 ----------
check("vid-subtitles 只有字幕參數，沒有畫質參數", () => {
  const tool = getTool("vid-subtitles")!;
  assert.equal(tool.creditCost, 30);
  assert.equal(tool.isAi, true);
  const keys = [...tool.basicParams, ...tool.proParams].map((p) => p.key);
  for (const banned of ["resolution", "denoise", "sharpen", "model"]) {
    assert.ok(!keys.includes(banned), `vid-subtitles 不應有 ${banned} 參數`);
  }
  for (const kept of ["language", "subtitleSize", "subtitlePosition", "burnIn"]) {
    assert.ok(keys.includes(kept), `vid-subtitles 應保留 ${kept} 參數`);
  }
  assert.equal(calculateDynamicToolCost(tool, {}, 1, true).totalCost, 30);
});
check("vid-enhance 獨立存在，只做畫質、沒有 AI 標籤", () => {
  const tool = getTool("vid-enhance")!;
  assert.equal(tool.category, "video");
  assert.equal(tool.requiresPro, true);
  assert.ok(!tool.isAi, "vid-enhance 不應有 AI 標籤");
  const keys = [...tool.basicParams, ...tool.proParams].map((p) => p.key);
  for (const kept of ["resolution", "denoise", "sharpen"]) {
    assert.ok(keys.includes(kept), `vid-enhance 應有 ${kept} 參數`);
  }
  assert.equal(calculateDynamicToolCost(tool, { resolution: "1080p" }, 1, true).totalCost, 40);
  assert.equal(calculateDynamicToolCost(tool, { resolution: "2k" }, 1, true).totalCost, 60);
  assert.equal(calculateDynamicToolCost(tool, { resolution: "4k" }, 1, true).totalCost, 90);
});

// ---------- 多語言：12 種語言、繁簡中文共用 zh、繁體辨識後轉換 ----------
check("SUPPORTED_LANGUAGES 為 12 種語言，預設繁體中文", () => {
  assert.equal(SUPPORTED_LANGUAGES.length, 12);
  assert.equal(SUPPORTED_LANGUAGES[0].value, "zh-TW");
  const values = SUPPORTED_LANGUAGES.map((l) => l.value);
  for (const v of ["zh-TW", "zh-CN", "en", "ja", "ko", "yue", "fr", "de", "es", "it", "pt", "ru"]) {
    assert.ok(values.includes(v), `缺少語言 ${v}`);
  }
});
check("vid-subtitles 語言參數為 12 種語言、預設 zh-TW", () => {
  const tool = getTool("vid-subtitles")!;
  const langParam = [...tool.basicParams, ...tool.proParams].find((p) => p.key === "language")!;
  assert.equal(langParam.default, "zh-TW");
  assert.equal(langParam.options!.length, 12);
  assert.ok(langParam.options!.some((o) => o.value === "zh-TW"));
  assert.ok(langParam.options!.some((o) => o.value === "zh-CN"));
});
check("resolveWhisperLanguage：繁簡中文共用 zh，其餘直通，未知拒絕", () => {
  assert.equal(resolveWhisperLanguage("zh-TW"), "zh");
  assert.equal(resolveWhisperLanguage("zh-CN"), "zh");
  for (const v of ["en", "ja", "ko", "yue", "fr", "de", "es", "it", "pt", "ru"]) {
    assert.equal(resolveWhisperLanguage(v), v);
  }
  assert.throws(() => resolveWhisperLanguage("xx"), /不支援/);
  assert.throws(() => resolveWhisperLanguage("auto"), /不支援/);
  assert.throws(() => resolveWhisperLanguage(""), /不支援/);
});
check("needsTraditionalConversion 只有繁體中文需要轉換", () => {
  assert.equal(needsTraditionalConversion("zh-TW"), true);
  assert.equal(needsTraditionalConversion("zh-CN"), false);
  assert.equal(needsTraditionalConversion("en"), false);
});
check("subtitleTrackLanguage 軟字幕軌語言代碼", () => {
  assert.equal(subtitleTrackLanguage("zh-TW"), "zho");
  assert.equal(subtitleTrackLanguage("zh-CN"), "zho");
  assert.equal(subtitleTrackLanguage("en"), "eng");
  assert.equal(subtitleTrackLanguage("ja"), "jpn");
  assert.equal(subtitleTrackLanguage("fr"), "fra");
  assert.equal(subtitleTrackLanguage("ru"), "rus");
});
check("convertSegmentsToTraditional 逐句轉換且保留時間", () => {
  const stub = (s: string) => s.replace(/学习/g, "學習");
  const out = convertSegmentsToTraditional([
    { start: 0, end: 1, text: "学习" },
    { start: 2, end: 3, text: "hello" },
  ], stub);
  assert.deepEqual(out.map((s) => s.text), ["學習", "hello"]);
  assert.equal(out[0].start, 0);
  assert.equal(out[0].end, 1);
});

console.log(`\n純函式測試通過：${passed} 項\n`);

// ---------- FFmpeg 載入器：ff.load 必須帶 blob: classWorkerURL ----------
// 行為檢查（Node 下用假 ff 物件與假 fetch）：舊版不傳 classWorkerURL 時，
// FFmpeg 會用 CDN 跨域的 worker.js 而被瀏覽器阻擋（正式站實測錯誤）。
{
  const origFetch = globalThis.fetch;
  const fetched: string[] = [];
  let captured: Record<string, unknown> | null = null;
  const fakeFf = {
    load: async (args: Record<string, unknown>) => {
      captured = args;
    },
  };
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      fetched.push(String(url));
      return { ok: true, blob: async () => new Blob(["fake"]), text: async () => 'import "./const.js"; import "./errors.js";' } as unknown as Response;
    }) as typeof fetch;
    await loadCore(fakeFf as never);
    assert.ok(captured, "ff.load 應被呼叫");
    assert.ok(String((captured as Record<string, unknown>).classWorkerURL).startsWith("blob:"), "classWorkerURL 必須是 blob: URL");
    assert.ok(String((captured as Record<string, unknown>).coreURL).startsWith("blob:"), "coreURL 必須是 blob: URL");
    assert.ok(String((captured as Record<string, unknown>).wasmURL).startsWith("blob:"), "wasmURL 必須是 blob: URL");
    assert.ok(fetched.some((u) => u.endsWith("/worker.js")), "應下載 worker.js 並轉成 blob");
    console.log("  ok: loadCore 傳入 blob: classWorkerURL（跨域 worker 修正）");

    // 備援：第一個 CDN 的 worker.js 取不到時，改用第二個 CDN 整組重試
    fetched.length = 0;
    captured = null;
    globalThis.fetch = (async (url: string | URL | Request) => {
      fetched.push(String(url));
      if (String(url).includes("unpkg.com")) throw new Error("unpkg down");
      return { ok: true, blob: async () => new Blob(["fake"]), text: async () => 'import "./const.js"; import "./errors.js";' } as unknown as Response;
    }) as typeof fetch;
    await loadCore(fakeFf as never);
    assert.ok(captured, "備援時 ff.load 應被呼叫");
    assert.ok(String((captured as Record<string, unknown>).classWorkerURL).startsWith("blob:"), "備援 classWorkerURL 必須是 blob: URL");
    assert.ok(fetched.some((u) => u.includes("cdn.jsdelivr.net") && u.endsWith("/worker.js")), "備援應改抓 jsDelivr 的 worker.js");
    console.log("  ok: loadCore worker 抓不到時換 CDN 備援");
    passed += 2;
  } finally {
    globalThis.fetch = origFetch;
  }
}

// ---------- FFmpeg 濾鏡鏈實測（系統 ffmpeg） ----------
const work = join(tmpdir(), "fluxkit-subtest");
mkdirSync(join(work, "fonts"), { recursive: true });
const testVideo = "/home/hatch/workspace/fluxkit-font-test/test2s.mp4";
if (existsSync(testVideo)) {
  const fontUrl = "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-tc@0.4.4/400Regular/NotoSansTC_400Regular.ttf";
  const fontPath = join(work, "fonts", "NotoSansTC.ttf");
  if (!existsSync(fontPath) || readFileSync(fontPath).length < 1_000_000) {
    console.log("下載 Noto Sans TC 字體（與程式碼使用的 CDN 相同）…");
    execFileSync("curl", ["-sL", "-o", fontPath, fontUrl], { stdio: "inherit" });
  }
  const ass = toASS([{ start: 0, end: 2, text: "測試字幕 TEST" }], { fontSize: 28, position: "bottom" });
  const assPath = join(work, "subs.ass");
  writeFileSync(assPath, ass);
  const vf = `${buildEnhanceFilter({ resolution: "1080p", denoise: true, sharpen: 0.8 })},ass=${assPath}:fontsdir=${join(work, "fonts")}`;
  console.log("實測濾鏡鏈：", vf);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", testVideo, "-vf", vf, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac", join(work, "subtitled.mp4")], { stdio: "inherit" });
  const out = readFileSync(join(work, "subtitled.mp4"));
  assert.ok(out.length > 1000, "燒錄輸出檔案過小");
  // 對照：同一濾鏡鏈但不燒字幕；兩張影格不同才證明字幕真的畫進去了
  const plainVf = buildEnhanceFilter({ resolution: "1080p", denoise: true, sharpen: 0.8 });
  execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", "1", "-i", join(work, "subtitled.mp4"), "-frames:v", "1", join(work, "frame_sub.png")], { stdio: "inherit" });
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", testVideo, "-vf", plainVf, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-ss", "1", "-frames:v", "1", join(work, "frame_plain.png")], { stdio: "inherit" });
  const sub = readFileSync(join(work, "frame_sub.png"));
  const plain = readFileSync(join(work, "frame_plain.png"));
  assert.ok(sub.length > 0 && plain.length > 0);
  assert.ok(!sub.equals(plain), "燒錄影格與無字幕影格完全相同，字幕可能沒有畫進去");
  console.log(`FFmpeg 實測通過：燒錄輸出 ${out.length} bytes，影格含字幕（與無字幕影格不同，${sub.length} vs ${plain.length} bytes）`);
  console.log(`產物位於 ${work}/（subtitled.mp4、frame_sub.png）`);
} else {
  console.log(`跳過 FFmpeg 實測：找不到 ${testVideo}`);
}

// ---------- 真實 OpenCC 繁體轉換（opencc-js@1.4.2 ESM，與程式碼使用的 CDN 相同） ----------
// 程式碼載入的是 CDN 的 ESM 模組；這裡下載同一檔案後以檔案匯入，驗證真實
// Converter API 與轉換結果（学习→學習、头发→頭髮、简体中文→簡體中文、已是繁體不變）。
{
  const openccPath = join(work, "opencc-full.mjs");
  if (!existsSync(openccPath) || readFileSync(openccPath).length < 100_000) {
    console.log("下載 OpenCC（與程式碼使用的 CDN 相同）…");
    let ok = false;
    try {
      execFileSync("curl", ["-sL", "-o", openccPath, "https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/esm/full.js"], { stdio: "inherit" });
      ok = existsSync(openccPath) && readFileSync(openccPath).length > 100_000;
    } catch { /* 換 unpkg */ }
    if (!ok) {
      execFileSync("curl", ["-sL", "-o", openccPath, "https://unpkg.com/opencc-js@1.4.2/dist/esm/full.js"], { stdio: "inherit" });
    }
  }
  const mod = await import(pathToFileURL(openccPath).href);
  const OpenCC = mod.default ?? mod;
  assert.equal(typeof OpenCC.Converter, "function", "OpenCC 預設匯出應含 Converter");
  const convert = OpenCC.Converter({ from: "cn", to: "tw" });
  assert.equal(convert("学习"), "學習");
  assert.equal(convert("头发"), "頭髮");
  assert.equal(convert("简体中文"), "簡體中文");
  assert.equal(convert("學習"), "學習");
  assert.equal(convert("我爱学习简体中文"), "我愛學習簡體中文");
  console.log("  ok: 真實 OpenCC 繁體轉換（学习→學習、头发→頭髮、简体中文→簡體中文、已是繁體不變）");
}
console.log("\n全部通過");
