// 音訊工具批次 3 測試（2026-12-15）：音檔轉逐字稿、音訊降噪、變聲、波形圖產生。
// 執行：npm run test:audio-tools-batch3
// 涵蓋：登錄（100 工具、價格、addedAt、AI 標示只有逐字稿、無比對滑桿）、
// 逐字稿格式化（時間戳/SRT/TXT、編輯套回、30 分鐘上限）、降噪強度對應、
// 變聲音高數學（半音→倍率、長度保留、0 半音擋下、機器人濾鏡鏈）、
// 波形峰值（已知正弦/靜音輸入）、後台設定預設、/api/jobs 伺服器端計價接線、
// 公開設定 API、工作區接線（客製化元件、render-before-charge、誠實文案、無模型名）。
// 真實瀏覽器行為由 scripts/cdp-audio-tools-batch3.mjs 驗證。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_AUDIO_TRANSCRIPT,
  FEATURE_AUDIO_DENOISE,
  FEATURE_VOICE_CHANGE,
  FEATURE_AUDIO_WAVEFORM,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_AUDIO_TRANSCRIPT,
  DEFAULT_AUDIO_DENOISE,
  DEFAULT_VOICE_CHANGE,
  DEFAULT_AUDIO_WAVEFORM,
} from "../src/lib/feature-settings";
import {
  TRANSCRIPT_MAX_SECONDS,
  assertTranscriptAllowed,
  formatTranscript,
  formatTranscriptTimestamp,
  applyEditedTranscript,
  DENOISE_NF,
  denoiseFilter,
  semitoneToRate,
  pitchFilterChain,
  robotFilterChain,
  voiceFilterChain,
  VOICE_PRESET_SEMITONES,
  WAVEFORM_SIZES,
  computeWaveformPeaks,
} from "../src/lib/audio-tools";
import { toSRT, SUPPORTED_LANGUAGES } from "../src/lib/subtitles";
import { calculateDynamicToolCost } from "../src/lib/pricing";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

const NEW_TOOLS = [
  { id: "aud-transcript", price: 30, isAi: true },
  { id: "aud-denoise", price: 15, isAi: false },
  { id: "aud-voice", price: 10, isAi: false },
  { id: "aud-waveform", price: 8, isAi: false },
] as const;

// ---------- 1. 登錄 ----------
check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "工具 id 不可重複");
});

check("登錄：四個新工具皆音訊分類、價格正確、addedAt 2026-12-15、須登入、非 PRO、無比對滑桿", () => {
  for (const { id, price } of NEW_TOOLS) {
    const tool = getTool(id)!;
    assert.ok(tool, `${id} 必須存在`);
    assert.equal(tool.category, "audio", id);
    assert.equal(tool.creditCost, price, id);
    assert.equal(tool.addedAt, "2026-12-15", id);
    assert.equal(tool.requiresLogin, true, id);
    assert.equal(tool.requiresPro, false, id);
    assert.ok(!tool.compareBeforeAfter, `${id} 不可有前後比對滑桿`);
    assert.ok(!/nvidia|whisper|flux\.|gpt|openai/i.test(tool.description), `${id} 公開文案不可有模型/供應商名`);
  }
});

check("登錄：AI 標示只有逐字稿（降噪明講傳統演算法不是 AI）", () => {
  for (const { id, isAi } of NEW_TOOLS) {
    const tool = getTool(id)!;
    assert.equal(Boolean(tool.isAi), isAi, `${id} isAi 應為 ${isAi}`);
    assert.ok(!tool.ai, `${id} 不可有雲端 AI 模式設定`);
  }
  const denoise = getTool("aud-denoise")!.description;
  assert.ok(denoise.includes("傳統演算法降噪，不是 AI"), "降噪必須明講傳統演算法、不是 AI");
  assert.ok(getTool("aud-voice")!.description.includes("不使用 AI"));
  assert.ok(getTool("aud-waveform")!.description.includes("不使用 AI"));
});

check("登錄：逐字稿誠實文案（AI 辨識、準確度視音質、檢查修正、30 分鐘、瀏覽器端、12 語言無 auto）", () => {
  const d = getTool("aud-transcript")!.description;
  for (const s of ["由 AI 辨識", "準確度視音質而定", "使用前請檢查修正", "30 分鐘", "瀏覽器端處理", "12 種語言"]) {
    assert.ok(d.includes(s), `逐字稿文案缺「${s}」`);
  }
  const tool = getTool("aud-transcript")!;
  const langParam = tool.basicParams.find((p) => p.key === "language")!;
  assert.equal(langParam.options!.length, 12);
  assert.equal(langParam.default, "zh-TW");
  assert.ok(!langParam.options!.some((o) => o.value === "auto"), "不可有自動偵測語言");
  assert.deepEqual(
    langParam.options!.map((o) => o.value),
    SUPPORTED_LANGUAGES.map((l) => l.value),
    "語言清單與字幕工具共用同一套 12 種",
  );
  assert.deepEqual(tool.inputFormats, ["MP3", "WAV", "M4A", "OGG", "FLAC"]);
  assert.deepEqual(tool.outputFormats, ["TXT", "SRT"]);
});

// ---------- 2. 逐字稿格式化 ----------
const SEGS = [
  { start: 65.2, end: 68, text: "第二句" },
  { start: 0, end: 2.5, text: "第一句" },
  { start: 3661, end: 3663, text: "一小時後" },
  { start: 10, end: 11, text: "   " },
];

check("逐字稿：TXT 無時間戳（排序、丟空句、每句一行）", () => {
  assert.equal(formatTranscript(SEGS, { timestamps: false }), "第一句\n第二句\n一小時後");
});

check("逐字稿：TXT 有時間戳（[mm:ss]，超過一小時 [h:mm:ss]）", () => {
  assert.equal(
    formatTranscript(SEGS, { timestamps: true }),
    "[00:00] 第一句\n[01:05] 第二句\n[1:01:01] 一小時後",
  );
  assert.equal(formatTranscriptTimestamp(5), "[00:05]");
  assert.equal(formatTranscriptTimestamp(3599), "[59:59]");
  assert.equal(formatTranscript([], { timestamps: false }), "");
});

check("逐字稿：SRT 匯出沿用字幕格式（時間軸正確）", () => {
  const srt = toSRT(SEGS.filter((s) => s.text.trim()));
  assert.ok(srt.includes("00:00:00,000 --> 00:00:02,500\n第一句"));
  assert.ok(srt.includes("00:01:05,200 --> 00:01:08,000\n第二句"));
});

check("逐字稿：編輯文字逐行套回 SRT（時間軸不變、去時間戳前綴）；行數不符不亂套", () => {
  const segs = [
    { start: 0, end: 2, text: "原句一" },
    { start: 3, end: 5, text: "原句二" },
  ];
  const edited = applyEditedTranscript(segs, "[00:00] 改過的一\n[00:03] 改過的二");
  assert.deepEqual(edited, [
    { start: 0, end: 2, text: "改過的一" },
    { start: 3, end: 5, text: "改過的二" },
  ]);
  assert.equal(applyEditedTranscript(segs, "只有一行"), segs, "行數不符回傳原片段");
});

check("逐字稿：30 分鐘上限（超過/無效丟白話錯誤並明講不扣點，剛好上限可跑）", () => {
  assert.equal(TRANSCRIPT_MAX_SECONDS, 1800);
  assert.throws(() => assertTranscriptAllowed(1801), /30 分鐘.*沒有扣點/);
  assert.throws(() => assertTranscriptAllowed(0), /讀不到/);
  assert.throws(() => assertTranscriptAllowed(NaN), /讀不到/);
  assertTranscriptAllowed(1800);
});

// ---------- 3. 降噪對應 ----------
check("降噪：強度→nf 對應（輕 -40 / 中 -30 / 強 -22，皆在 afftdn 合法範圍 -80..-20 且單調）", () => {
  assert.deepEqual(DENOISE_NF, { light: -40, medium: -30, strong: -22 });
  for (const nf of Object.values(DENOISE_NF)) {
    assert.ok(nf >= -80 && nf <= -20, `nf=${nf} 超出 afftdn 範圍`);
  }
  assert.ok(DENOISE_NF.light < DENOISE_NF.medium && DENOISE_NF.medium < DENOISE_NF.strong);
  assert.equal(denoiseFilter("medium"), "afftdn=nf=-30");
  assert.throws(() => denoiseFilter("turbo" as never), /強度無效/);
});

// ---------- 4. 變聲音高數學 ----------
check("變聲：半音→頻率倍率（+12=2 倍、-12=0.5 倍、+7≈1.498、-5≈0.749、夾限 ±12）", () => {
  assert.equal(semitoneToRate(12), 2);
  assert.equal(semitoneToRate(-12), 0.5);
  assert.ok(Math.abs(semitoneToRate(7) - 1.498307) < 1e-5);
  assert.ok(Math.abs(semitoneToRate(-5) - 0.749154) < 1e-5);
  assert.equal(semitoneToRate(99), 2, "超過上限夾到 +12");
  assert.equal(semitoneToRate(-99), 0.5, "低於下限夾到 -12");
  assert.equal(VOICE_PRESET_SEMITONES.chipmunk, 7);
  assert.equal(VOICE_PRESET_SEMITONES.deep, -5);
});

check("變聲：濾鏡鏈音高乘 rate、atempo 除回來（長度保留）；0 半音擋下不收費", () => {
  const chain = pitchFilterChain(12);
  assert.ok(chain.includes("asetrate=88200"), chain); // 44100*2
  assert.ok(chain.includes("atempo=0.500000"), chain);
  // 音高倍率 × 時間倍率 = 1 → 總長度不變
  for (const st of [-12, -5, 7, 12]) {
    const c = pitchFilterChain(st);
    const aset = Number(/asetrate=(\d+)/.exec(c)![1]) / 44100;
    const atempo = Number(/atempo=([\d.]+)/.exec(c)![1]);
    assert.ok(Math.abs(aset * atempo - 1) < 0.001, `${st} 半音長度應保留：${c}`);
    assert.ok(Math.abs(aset - semitoneToRate(st)) < 0.001, `${st} 半音倍率`);
  }
  assert.throws(() => pitchFilterChain(0), /原聲.*沒有扣點/);
  assert.throws(() => voiceFilterChain("custom", 0), /原聲/);
});

check("變聲：機器人是 afftfilt 相位歸零電子音效鏈（非原聲、非 AI）", () => {
  const robot = robotFilterChain();
  assert.ok(robot.startsWith("afftfilt="), robot);
  assert.ok(robot.includes("hypot(re,im)"), robot);
  assert.equal(voiceFilterChain("robot", 0), robot);
  assert.equal(voiceFilterChain("chipmunk", 0), pitchFilterChain(7));
  assert.equal(voiceFilterChain("deep", 0), pitchFilterChain(-5));
});

// ---------- 5. 波形峰值 ----------
check("波形：靜音全 0、滿幅正弦峰值接近 1、段數正確", () => {
  const silence = new Float32Array(44100);
  assert.deepEqual(computeWaveformPeaks([silence], 10), new Array(10).fill(0));
  const sine = new Float32Array(44100);
  for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((2 * Math.PI * 440 * i) / 44100);
  const peaks = computeWaveformPeaks([sine], 100);
  assert.equal(peaks.length, 100);
  assert.ok(peaks.every((p) => p > 0.99 && p <= 1), `正弦每段峰值應接近 1：${peaks.slice(0, 5)}`);
});

check("波形：前半靜音後半滿幅、多聲道取最大、空輸入全 0", () => {
  const half = new Float32Array(1000);
  for (let i = 500; i < 1000; i++) half[i] = 0.8;
  const halfPeaks = computeWaveformPeaks([half], 2);
  assert.equal(halfPeaks[0], 0);
  assert.ok(Math.abs(halfPeaks[1] - 0.8) < 1e-6);
  const quiet = new Float32Array([0.1, 0.1]);
  const loud = new Float32Array([0.2, -0.9]);
  assert.ok(Math.abs(computeWaveformPeaks([quiet, loud], 1)[0] - 0.9) < 1e-6);
  assert.deepEqual(computeWaveformPeaks([], 3), [0, 0, 0]);
  assert.throws(() => computeWaveformPeaks([half], 0), /段數無效/);
  assert.deepEqual(
    WAVEFORM_SIZES.map((s) => `${s.width}x${s.height}`),
    ["1200x400", "1080x1080", "1920x1080"],
  );
});

// ---------- 6. 後台設定與計價接線 ----------
check("設定：四個新 key 在 FEATURE_SETTING_KEYS / FEATURE_DEFAULTS，預設價格正確", () => {
  for (const key of [FEATURE_AUDIO_TRANSCRIPT, FEATURE_AUDIO_DENOISE, FEATURE_VOICE_CHANGE, FEATURE_AUDIO_WAVEFORM]) {
    assert.ok((FEATURE_SETTING_KEYS as readonly string[]).includes(key), key);
    assert.ok(key in FEATURE_DEFAULTS, key);
  }
  assert.equal(FEATURE_SETTING_KEYS.length, 44);
  assert.deepEqual(DEFAULT_AUDIO_TRANSCRIPT, { enabled: true, pricePoints: 30 });
  assert.deepEqual(DEFAULT_AUDIO_DENOISE, { enabled: true, pricePoints: 15 });
  assert.deepEqual(DEFAULT_VOICE_CHANGE, { enabled: true, pricePoints: 10 });
  assert.deepEqual(DEFAULT_AUDIO_WAVEFORM, { enabled: true, pricePoints: 8 });
});

check("計價：管理員單價取代登錄價（override 非相加）", () => {
  const tool = getTool("aud-transcript")!;
  const campaign = { isFreeTrial: false, discountPercent: 0 };
  assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign).totalCost, 30);
  assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign, 7).totalCost, 7);
});

check("接線：/api/jobs 四個工具皆伺服器端開關+單價、公開 API 暴露、後台 §27–30、seed 與 SQL", () => {
  const jobs = src("src/app/api/jobs/route.ts");
  for (const id of ["aud-transcript", "aud-denoise", "aud-voice", "aud-waveform"]) {
    assert.ok(jobs.includes(`tool.id === "${id}"`), `jobs route 缺 ${id}`);
  }
  assert.ok(jobs.includes("audioTranscriptPrice ?? audioDenoisePrice ?? voiceChangePrice ?? audioWaveformPrice"));
  const pub = src("src/app/api/features/public/route.ts");
  for (const field of ["audioTranscript", "audioDenoise", "voiceChange", "audioWaveform"]) {
    assert.ok(pub.includes(`${field}: { enabled:`), `public API 缺 ${field}`);
  }
  const admin = src("src/app/admin/features/page.tsx");
  for (const title of ["27. 音檔轉逐字稿", "28. 音訊降噪", "29. 變聲", "30. 波形圖產生"]) {
    assert.ok(admin.includes(title), `後台缺 ${title}`);
  }
  const seed = src("src/lib/seed.ts");
  const sql = src("scripts/sql/audio-tools-batch3.sql");
  for (const key of ["feature_audio_transcript", "feature_audio_denoise", "feature_voice_change", "feature_audio_waveform"]) {
    assert.ok(seed.includes(key), `seed 缺 ${key}`);
    assert.ok(sql.includes(key), `SQL 缺 ${key}`);
  }
  assert.ok(!sql.includes("//"), "SQL 不可用 // 註解（Postgres 會報錯）");
  assert.ok(sql.includes("on conflict (key) do nothing"), "SQL 必須冪等");
});

// ---------- 7. 工作區接線 ----------
check("接線：工具頁與分類頁皆直連四個客製化工作區（不落通用模板）", () => {
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  const studio = src("src/components/CategoryStudio.tsx");
  for (const [id, comp] of [
    ["aud-transcript", "TranscriptWorkspace"],
    ["aud-denoise", "DenoiseWorkspace"],
    ["aud-voice", "VoiceWorkspace"],
    ["aud-waveform", "WaveformWorkspace"],
  ] as const) {
    assert.ok(page.includes(`tool.id === "${id}" ? <${comp} />`), `工具頁缺 ${id}`);
    assert.ok(studio.includes(`tool.id === "${id}"`), `分類頁缺 ${id}`);
  }
});

check("接線：四個工作區皆 render-before-charge、無模型名、誠實文案齊全", () => {
  const files = [
    "src/components/TranscriptWorkspace.tsx",
    "src/components/DenoiseWorkspace.tsx",
    "src/components/VoiceWorkspace.tsx",
    "src/components/WaveformWorkspace.tsx",
  ];
  for (const f of files) {
    const s = src(f);
    assert.ok(s.includes("useChargedRunner"), `${f} 必須用 render-before-charge 收費流程`);
    assert.ok(!/nvidia|whisper|flux\.|gpt|openai/i.test(s), `${f} 不可有模型/供應商名`);
  }
  const transcript = src("src/components/TranscriptWorkspace.tsx");
  assert.ok(transcript.includes("assertTranscriptAllowed"), "逐字稿上傳先擋超過 30 分鐘");
  assert.ok(transcript.includes("準確度視音質而定"), "逐字稿工作區要有準確度提醒");
  assert.ok(transcript.includes('mediaLabel: "音檔"'), "逐字稿錯誤訊息要用音檔稱呼");
  assert.ok(src("src/components/DenoiseWorkspace.tsx").includes("傳統演算法降噪，不是"));
  assert.ok(src("src/components/VoiceWorkspace.tsx").includes("0 半音是原聲"));
  assert.ok(src("src/lib/engine/audio.ts").includes("denoiseFilter"));
  assert.ok(src("src/lib/engine/audio.ts").includes("voiceFilterChain"));
});

check("文案：全站工具數處處都是 100", () => {
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(!src("src/lib/festival.ts").includes("90 個"));
  assert.ok(src("src/app/admin/campaigns/page.tsx").includes("全站 100 個工具"));
});

console.log(`\naudio-tools-batch3: ${passed} checks passed`);
