// 批次 9 測試（2026-12-15）：字幕檔翻譯、響度正規化。
// 執行：npm run test:subtitle-loudnorm-batch9
// 涵蓋：登錄（100 工具、價格 15/10、addedAt、AI 標示只有字幕檔翻譯、
// 無比對滑桿、誠實文案、無模型/供應商名）、SRT/VTT 嚴格解析（順序與
// 毫秒時間原樣保留、壞檔指出第幾條、NOTE 區塊跳過、cue 設定保留）、
// 分段（條數/字數上限、順序不變）、序列化（SRT↔VTT 時間精確）、
// 伺服器端輸入驗證與守衛、loudnorm 目標驗證/量測 JSON 解析/兩段式
// 濾鏡/線性判斷/串流探測、後台設定預設、計價接線（專屬路由與 /api/jobs）。
// 真實瀏覽器行為由 scripts/cdp-subtitle-loudnorm-batch9.mjs 驗證。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_SUBTITLE_FILE_TRANSLATE,
  FEATURE_AUDIO_LOUDNORM,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_SUBTITLE_FILE_TRANSLATE,
  DEFAULT_AUDIO_LOUDNORM,
} from "../src/lib/feature-settings";
import {
  parseSubtitleCuesStrict,
  serializeSubtitleCues,
  chunkCues,
  formatCueTime,
  validateSubtitleFileInput,
  subtitleFileTranslateGuard,
  SUBTITLE_TRANSLATE_MAX_CUES,
  SUBTITLE_TRANSLATE_CHUNK_CUES,
} from "../src/lib/subtitle-translate";
import {
  LOUDNORM_PRESETS,
  validateLoudnormTarget,
  parseLoudnormMeasured,
  loudnormMeasureFilter,
  loudnormApplyFilter,
  loudnormCanLinear,
  probeStreams,
} from "../src/lib/audio-tools";
import { calculateDynamicToolCost, calculateAiToolCost } from "../src/lib/pricing";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

// ---------- 1. 登錄 ----------
check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, 100, "工具 id 不可重複");
  assert.ok(!ids.includes("aud-tts"), "TTS 未驗證可行性前不得登錄");
});

check("登錄：字幕檔翻譯 video/依實際用量計價、響度正規化 audio/10 點、addedAt、須登入、非 PRO、無比對滑桿", () => {
  const sub = getTool("vid-subtitle-translate")!;
  const loud = getTool("aud-loudnorm")!;
  assert.equal(sub.category, "video");
  assert.equal(sub.tokenPricing, true);
  assert.equal(loud.category, "audio");
  assert.equal(loud.creditCost, 10);
  for (const t of [sub, loud]) {
    assert.equal(t.addedAt, "2026-12-15", t.id);
    assert.equal(t.requiresLogin, true, t.id);
    assert.equal(t.requiresPro, false, t.id);
    assert.ok(!t.compareBeforeAfter, `${t.id} 不應開啟比對滑桿`);
  }
  assert.deepEqual(sub.inputFormats, ["SRT", "VTT"]);
  assert.deepEqual(sub.outputFormats, ["SRT", "VTT"]);
  assert.ok(loud.outputFormats.includes("MP3") && loud.outputFormats.includes("MP4"));
  // 分類數量：video 23（22+1）、audio 10（9+1）
  assert.equal(TOOLS.filter((t) => t.category === "video").length, 23);
  assert.equal(TOOLS.filter((t) => t.category === "audio").length, 10);
});

check("AI 標示：字幕檔翻譯是 AI；響度正規化不是 AI 且明講不使用 AI", () => {
  const sub = getTool("vid-subtitle-translate")!;
  const loud = getTool("aud-loudnorm")!;
  assert.equal(sub.isAi, true);
  assert.ok(!loud.isAi, "aud-loudnorm 不應標 AI");
  assert.ok(loud.description.includes("不使用 AI"));
  assert.ok(sub.description.includes("AI"));
});

check("誠實文案：上限/限制寫在說明裡；公開文案無模型/供應商名", () => {
  const sub = getTool("vid-subtitle-translate")!;
  const loud = getTool("aud-loudnorm")!;
  assert.ok(sub.description.includes("1000 條"), "字幕：條數上限");
  assert.ok(sub.description.includes("時間軸"), "字幕：時間軸不變");
  assert.ok(sub.description.includes("失敗不扣點"));
  assert.ok(sub.description.includes("格式標籤"), "字幕：標籤移除明講");
  assert.ok(loud.description.includes("-14 LUFS") && loud.description.includes("-23 LUFS"));
  assert.ok(loud.description.includes("接近目標"), "響度：不宣稱分毫不差");
  assert.ok(loud.description.includes("保留畫面"));
  assert.ok(loud.description.includes("沒有音軌"));
  const banned = /nvidia|openai|gemini|claude|flux\.1|whisper|nemotron|magpie|riva/i;
  for (const t of [sub, loud]) {
    assert.ok(!banned.test(t.description), `${t.id} 說明不可出現模型/供應商名`);
    assert.ok(!banned.test(t.name), t.id);
  }
  for (const p of ["src/components/SubtitleTranslateWorkspace.tsx", "src/components/LoudnormWorkspace.tsx"]) {
    assert.ok(!banned.test(src(p)), `${p} 不可出現模型/供應商名`);
  }
});

check("文案：全站工具數處處都是 100", () => {
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(src("src/app/admin/campaigns/page.tsx").includes("全站 100 個工具"));
  assert.ok(src("README.md").includes("100 工具"));
});

// ---------- 2. 字幕嚴格解析 ----------
const SRT = `1
00:00:01,000 --> 00:00:03,500
Hello world.

2
00:00:04,250 --> 00:01:02,005
<i>Second</i> line
continues here.

3
01:02:03,999 --> 01:02:05,000
Third.
`;

check("SRT 解析：條數/順序/毫秒時間原樣保留，標籤移除、多行合併", () => {
  const { format, cues } = parseSubtitleCuesStrict(SRT, "a.srt");
  assert.equal(format, "srt");
  assert.equal(cues.length, 3);
  assert.deepEqual(cues.map((c) => [c.start, c.end]), [[1, 3.5], [4.25, 62.005], [3723.999, 3725]]);
  assert.equal(cues[0].text, "Hello world.");
  assert.equal(cues[1].text, "Second line continues here.");
});

const VTT = `WEBVTT

NOTE this is a comment
spanning two lines

00:01.000 --> 00:03.500 align:start position:0%
Hello VTT.

cue-id-2
00:04.000 --> 00:05.250
Second cue.
`;

check("VTT 解析：NOTE 跳過、cue 設定保留、無小時的時間格式可讀", () => {
  const { format, cues } = parseSubtitleCuesStrict(VTT, "a.vtt");
  assert.equal(format, "vtt");
  assert.equal(cues.length, 2);
  assert.equal(cues[0].settings, "align:start position:0%");
  assert.deepEqual([cues[1].start, cues[1].end], [4, 5.25]);
});

check("壞檔擋下：空檔/無時間軸/時間格式錯/結束早於開始/無文字，都指出問題且明講沒有扣點", () => {
  assert.throws(() => parseSubtitleCuesStrict("", "a.srt"), /空的.*沒有扣點/);
  assert.throws(() => parseSubtitleCuesStrict("just some text\nno timing", "a.srt"), /第 1 條.*沒有扣點/);
  assert.throws(
    () => parseSubtitleCuesStrict("1\n00:00:01,000 --> 00:00:02,000\nok\n\n2\nnot-a-time --> 00:00:05,000\nbad", "a.srt"),
    /第 2 條.*時間格式不對.*沒有扣點/,
  );
  assert.throws(
    () => parseSubtitleCuesStrict("1\n00:00:05,000 --> 00:00:02,000\nbackwards", "a.srt"),
    /結束時間沒有晚於開始時間/,
  );
  assert.throws(
    () => parseSubtitleCuesStrict("1\n00:00:01,000 --> 00:00:02,000\n<i></i>", "a.srt"),
    /沒有文字/,
  );
});

check("上限：超過 1000 條擋下並明講上限", () => {
  const many = Array.from({ length: SUBTITLE_TRANSLATE_MAX_CUES + 1 }, (_, i) =>
    `${i + 1}\n00:00:01,000 --> 00:00:02,000\nline ${i}`).join("\n\n");
  assert.throws(() => parseSubtitleCuesStrict(many, "a.srt"), /最多翻譯 1000 條/);
});

check("序列化：SRT/VTT 時間毫秒精確、條數順序不變、VTT 設定保留", () => {
  const { cues } = parseSubtitleCuesStrict(VTT, "a.vtt");
  const translated = cues.map((c, i) => ({ ...c, text: `譯文${i + 1}` }));
  const vtt = serializeSubtitleCues(translated, "vtt");
  assert.ok(vtt.startsWith("WEBVTT\n\n"));
  assert.ok(vtt.includes("00:00:01.000 --> 00:00:03.500 align:start position:0%\n譯文1"));
  const srt = serializeSubtitleCues(translated, "srt");
  assert.ok(srt.includes("1\n00:00:01,000 --> 00:00:03,500\n譯文1"));
  assert.ok(srt.includes("2\n00:00:04,000 --> 00:00:05,250\n譯文2"));
  // 往返：序列化後再解析，時間與條數完全一致
  const round = parseSubtitleCuesStrict(srt, "b.srt");
  assert.deepEqual(round.cues.map((c) => [c.start, c.end, c.text]),
    translated.map((c) => [c.start, c.end, c.text]));
  assert.equal(formatCueTime(3723.999, "srt"), "01:02:03,999");
  assert.equal(formatCueTime(0, "vtt"), "00:00:00.000");
});

check("分段：每段 ≤100 條、順序不變、接回等於原清單；長句觸發字數分段", () => {
  const cues = Array.from({ length: 250 }, (_, i) => ({ start: i, end: i + 1, text: `line ${i}` }));
  const chunks = chunkCues(cues);
  assert.deepEqual(chunks.map((c) => c.length), [100, 100, 50]);
  assert.deepEqual(chunks.flat(), cues);
  assert.equal(SUBTITLE_TRANSLATE_CHUNK_CUES, 100);
  const longCues = Array.from({ length: 10 }, (_, i) => ({ start: i, end: i + 1, text: "x".repeat(2000) }));
  const longChunks = chunkCues(longCues);
  assert.ok(longChunks.every((c) => c.reduce((a, x) => a + x.text.length, 0) <= 6000));
  assert.deepEqual(longChunks.flat(), longCues);
});

check("伺服器驗證：語言/同語言/空清單/壞條目擋下；合法輸入通過", () => {
  const good = { cues: [{ start: 1, end: 2, text: "hi" }], sourceLanguage: "en", targetLanguage: "zh-TW" };
  assert.equal(validateSubtitleFileInput(good).ok, true);
  assert.equal(validateSubtitleFileInput({ ...good, targetLanguage: "en" }).ok, false);
  assert.equal(validateSubtitleFileInput({ ...good, targetLanguage: "xx" }).ok, false);
  assert.equal(validateSubtitleFileInput({ ...good, cues: [] }).ok, false);
  assert.equal(validateSubtitleFileInput({ ...good, cues: [{ start: 2, end: 1, text: "hi" }] }).ok, false);
  assert.equal(validateSubtitleFileInput({ ...good, cues: [{ start: 1, end: 2, text: " " }] }).ok, false);
  assert.equal(validateSubtitleFileInput(null).ok, false);
});

check("守衛：未開放/模型留空回 503；正常回 null", () => {
  assert.equal(subtitleFileTranslateGuard({ enabled: false, model: "x" })?.status, 503);
  assert.equal(subtitleFileTranslateGuard({ enabled: true, model: " " })?.status, 503);
  assert.equal(subtitleFileTranslateGuard({ enabled: true, model: "x" }), null);
});

// ---------- 3. 響度正規化純函式 ----------
check("預設：YouTube/Podcast -14、廣播 -23、自訂無固定值", () => {
  assert.equal(LOUDNORM_PRESETS.find((p) => p.value === "youtube")?.target, -14);
  assert.equal(LOUDNORM_PRESETS.find((p) => p.value === "broadcast")?.target, -23);
  assert.equal(LOUDNORM_PRESETS.find((p) => p.value === "custom")?.target, null);
});

check("目標驗證：-30..-8 內通過（含小數），超出/非數字擋下", () => {
  assert.equal(validateLoudnormTarget(-14), -14);
  assert.equal(validateLoudnormTarget(-30), -30);
  assert.equal(validateLoudnormTarget(-8), -8);
  assert.equal(validateLoudnormTarget(-16.24), -16.2);
  assert.throws(() => validateLoudnormTarget(-7), /沒有扣點/);
  assert.throws(() => validateLoudnormTarget(-31), /沒有扣點/);
  assert.throws(() => validateLoudnormTarget(Number.NaN), /沒有扣點/);
});

const MEASURE_LOG = `[Parsed_loudnorm_0 @ 0x123]
{
	"input_i" : "-30.25",
	"input_tp" : "-18.10",
	"input_lra" : "5.40",
	"input_thresh" : "-40.55",
	"output_i" : "-14.02",
	"output_tp" : "-1.50",
	"output_lra" : "5.40",
	"output_thresh" : "-24.32",
	"normalization_type" : "linear",
	"target_offset" : "0.02"
}`;

check("量測解析：從 log 取出 measured 值；無 JSON/全靜音（-inf）回 null", () => {
  const m = parseLoudnormMeasured(MEASURE_LOG)!;
  assert.equal(m.inputI, -30.25);
  assert.equal(m.inputTp, -18.1);
  assert.equal(m.targetOffset, 0.02);
  assert.equal(parseLoudnormMeasured("no json here"), null);
  assert.equal(parseLoudnormMeasured('{ "input_i" : "-inf", "input_tp" : "-inf", "input_lra" : "0.00", "input_thresh" : "-inf", "target_offset" : "inf" }'), null);
});

check("兩段式濾鏡：量測帶 print_format=json；套用帶 measured_* 與 linear 判斷", () => {
  assert.equal(loudnormMeasureFilter(-14), "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json");
  const quiet = { inputI: -30.25, inputTp: -18.1, inputLra: 5.4, inputThresh: -40.55, targetOffset: 0.02 };
  assert.equal(loudnormCanLinear(-14, quiet), true, "放大後真峰值 -1.85 ≤ -1.5 可線性");
  const apply = loudnormApplyFilter(-14, quiet);
  assert.ok(apply.includes("measured_I=-30.25") && apply.includes("measured_TP=-18.1"));
  assert.ok(apply.includes("offset=0.02") && apply.includes("linear=true"));
  const peaky = { inputI: -20, inputTp: -0.5, inputLra: 8, inputThresh: -30, targetOffset: 0 };
  assert.equal(loudnormCanLinear(-14, peaky), false, "放大會爆真峰值，須動態");
  assert.ok(loudnormApplyFilter(-14, peaky).includes("linear=false"));
});

check("串流探測：音檔/影片/無音軌判斷正確", () => {
  assert.deepEqual(probeStreams("Stream #0:0: Audio: mp3, 44100 Hz"), { hasAudio: true, hasVideo: false });
  assert.deepEqual(
    probeStreams("Stream #0:0[0x1]: Video: h264\nStream #0:1[0x2]: Audio: aac"),
    { hasAudio: true, hasVideo: true },
  );
  assert.deepEqual(probeStreams("Stream #0:0: Video: h264"), { hasAudio: false, hasVideo: true });
});

// ---------- 4. 設定與計價接線 ----------
check("後台設定：兩 key 在清單與預設中，字幕檔翻譯依用量計價、響度 10 點，模型為已驗證文字模型", () => {
  assert.ok(FEATURE_SETTING_KEYS.includes(FEATURE_SUBTITLE_FILE_TRANSLATE));
  assert.ok(FEATURE_SETTING_KEYS.includes(FEATURE_AUDIO_LOUDNORM));
  assert.equal(FEATURE_SETTING_KEYS.length, 44);
  assert.deepEqual(FEATURE_DEFAULTS[FEATURE_SUBTITLE_FILE_TRANSLATE], DEFAULT_SUBTITLE_FILE_TRANSLATE);
  assert.deepEqual(FEATURE_DEFAULTS[FEATURE_AUDIO_LOUDNORM], DEFAULT_AUDIO_LOUDNORM);
  assert.ok(!("pricePoints" in DEFAULT_SUBTITLE_FILE_TRANSLATE));
  assert.equal(DEFAULT_AUDIO_LOUDNORM.pricePoints, 10);
  assert.equal(DEFAULT_SUBTITLE_FILE_TRANSLATE.model, "nvidia/nemotron-3.5-bolt-e4b");
});

check("計價：AI 路由價與 /api/jobs 覆寫價都算得對（活動折扣照常）", () => {
  const sub = getTool("vid-subtitle-translate")!;
  const loud = getTool("aud-loudnorm")!;
  assert.equal(calculateAiToolCost(sub, 15, false).totalCost, 15);
  assert.equal(calculateAiToolCost(sub, 15, false, { isFreeTrial: true, discountPercent: 0 }).totalCost, 0);
  const dyn = calculateDynamicToolCost(loud, {}, 1, false, { isFreeTrial: false, discountPercent: 0 }, 10);
  assert.equal(dyn.totalCost, 10);
});

check("接線：工作區/路由/公開價格/admin 區段/SQL 都在", () => {
  assert.ok(src("src/app/tools/[category]/[toolId]/page.tsx").includes("SubtitleTranslateWorkspace"));
  assert.ok(src("src/app/tools/[category]/[toolId]/page.tsx").includes("LoudnormWorkspace"));
  assert.ok(src("src/components/CategoryStudio.tsx").includes("vid-subtitle-translate"));
  assert.ok(src("src/components/CategoryStudio.tsx").includes("aud-loudnorm"));
  assert.ok(src("src/app/api/features/public/route.ts").includes("subtitleFileTranslate"));
  assert.ok(src("src/app/api/features/public/route.ts").includes("audioLoudnorm"));
  assert.ok(src("src/app/api/jobs/route.ts").includes("getAudioLoudnormSettings"));
  const route = src("src/app/api/subtitles/translate-file/route.ts");
  assert.ok(route.includes("chunkCues") && route.includes("failTokenCharge") && route.includes("settleTokenCharge"));
  assert.ok(route.includes("getSubtitleFileTranslateSettings"));
  const admin = src("src/app/admin/features/page.tsx");
  assert.ok(admin.includes("42. 字幕檔翻譯") && admin.includes("43. 響度正規化"));
  const sql = src("scripts/sql/subtitle-loudnorm-batch9.sql");
  assert.ok(sql.includes("feature_subtitle_file_translate") && sql.includes("feature_audio_loudnorm"));
  assert.ok(sql.includes("on conflict (key) do nothing"));
  assert.ok(!sql.includes("/*"), "SQL 只用 -- 註解");
});

console.log(`\ntest:subtitle-loudnorm-batch9 全部通過（${passed} 項）`);
