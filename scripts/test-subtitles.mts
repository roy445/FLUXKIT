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
  type SubtitleSegment,
} from "../src/lib/subtitles";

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

console.log(`\n純函式測試通過：${passed} 項\n`);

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
console.log("\n全部通過");
