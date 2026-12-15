// 音訊工具批次 3（2026-12-15）共用純函式：降噪強度對應、變聲音高數學、
// 波形峰值、逐字稿格式化。DOM-free，可在 Node 下單元測試；工作區與引擎
// 共用同一套計算，避免介面顯示與實際輸出不一致。
// 誠實說明：
// - 降噪是傳統頻譜演算法（FFmpeg afftdn），不是 AI；強度越高，背景噪音
//   壓得越低，但人聲也可能變得比較悶。
// - 變聲是取樣率重解讀 + 時間伸縮（asetrate/atempo），不是 AI；機器人是
//   頻譜相位歸零的電子音效（afftfilt），聲音會明顯變成電子音。
// - 逐字稿由 AI 在瀏覽器端辨識，準確度視音質而定，使用前請檢查修正。
import type { SubtitleSegment } from "./subtitles";

// ---------- 音檔轉逐字稿 ----------

/**
 * 逐字稿的誠實上限（秒）：辨識在瀏覽器端分段進行（worker 每 90 秒一塊），
 * 上限主要是解碼後整段音訊要留在記憶體裡、以及辨識時間——超過就先擋下、
 * 明講上限、不扣點，而不是跑到一半當掉。
 */
export const TRANSCRIPT_MAX_SECONDS = 1800; // 30 分鐘

/** 逐字稿前的檢查：長度讀不到或超過上限就丟白話錯誤（不扣點）。 */
export function assertTranscriptAllowed(duration: number): void {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("讀不到這段音檔的長度，請換一個 MP3、WAV、M4A、OGG 或 FLAC 音檔再試");
  }
  if (duration > TRANSCRIPT_MAX_SECONDS) {
    throw new Error(
      `音檔太長了：逐字稿目前支援 30 分鐘以內的音檔，這段約 ${Math.round(duration / 60)} 分鐘。請先用「音訊裁切 / 合併」剪短再辨識，沒有扣點。`,
    );
  }
}

/** 逐字稿時間戳：[00:05]，超過一小時用 [1:02:03]。 */
export function formatTranscriptTimestamp(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor(t / 60) % 60;
  const s = t % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `[${h}:${mm}:${ss}]` : `[${mm}:${ss}]`;
}

export interface TranscriptFormatOptions {
  /** true：每句前面加 [mm:ss] 時間戳 */
  timestamps: boolean;
}

/**
 * 把辨識片段整理成逐字稿文字（每句一行）。空句丟棄、依開始時間排序；
 * 沒有任何內容時回傳空字串（呼叫端要擋下、不扣點）。
 */
export function formatTranscript(
  segments: SubtitleSegment[],
  opts: TranscriptFormatOptions,
): string {
  const list = segments
    .map((s) => ({ start: Math.max(0, Number(s.start) || 0), text: String(s.text ?? "").trim() }))
    .filter((s) => s.text.length > 0)
    .sort((a, b) => a.start - b.start);
  return list
    .map((s) => (opts.timestamps ? `${formatTranscriptTimestamp(s.start)} ${s.text}` : s.text))
    .join("\n");
}

const TIMESTAMP_PREFIX = /^\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/;

/**
 * 把使用者在逐字稿文字框改過的文字套回辨識片段（SRT 匯出用）：逐行對應，
 * 行數與片段數相同才套用（時間軸不變、只換文字，時間戳前綴會去掉）；
 * 行數對不上（使用者增刪了行）就回傳原片段，不亂猜對應關係。
 */
export function applyEditedTranscript(
  segments: SubtitleSegment[],
  editedText: string,
): SubtitleSegment[] {
  const lines = editedText
    .split(/\r?\n/)
    .map((l) => l.replace(TIMESTAMP_PREFIX, "").trim())
    .filter((l) => l.length > 0);
  const sorted = [...segments].sort((a, b) => a.start - b.start);
  if (lines.length !== sorted.length) return segments;
  return sorted.map((s, i) => ({ ...s, text: lines[i] }));
}

// ---------- 音訊降噪 ----------

export type DenoiseStrength = "light" | "medium" | "strong";

export const DENOISE_STRENGTHS: ReadonlyArray<{ value: DenoiseStrength; label: string }> = [
  { value: "light", label: "輕度" },
  { value: "medium", label: "中度" },
  { value: "strong", label: "強度" },
];

/**
 * 降噪強度 → FFmpeg afftdn 的 nf（噪音底，dB，範圍 -80..-20）。
 * nf 越高（越接近 -20）壓得越兇：實測白噪音混音的 RMS 隨強度單調下降
 * （輕度幾乎不動人聲、強度明顯壓低噪音但人聲會變悶）。
 */
export const DENOISE_NF: Record<DenoiseStrength, number> = {
  light: -40,
  medium: -30,
  strong: -22,
};

export function denoiseFilter(strength: DenoiseStrength): string {
  const nf = DENOISE_NF[strength];
  if (nf === undefined) throw new Error("降噪強度無效，請重新選擇");
  return `afftdn=nf=${nf}`;
}

// ---------- 變聲 ----------

export type VoicePreset = "chipmunk" | "deep" | "robot" | "custom";

export const VOICE_PRESETS: ReadonlyArray<{ value: VoicePreset; label: string }> = [
  { value: "chipmunk", label: "花栗鼠" },
  { value: "deep", label: "低沉" },
  { value: "robot", label: "機器人" },
  { value: "custom", label: "自訂音調" },
];

/** 預設音調（半音）：花栗鼠 +7、低沉 -5；機器人與自訂不在此表。 */
export const VOICE_PRESET_SEMITONES: Partial<Record<VoicePreset, number>> = {
  chipmunk: 7,
  deep: -5,
};

export const VOICE_SEMITONE_MIN = -12;
export const VOICE_SEMITONE_MAX = 12;

/** 半音 → 頻率倍率（+12 半音 = 2 倍頻率）。 */
export function semitoneToRate(semitones: number): number {
  const st = Math.max(VOICE_SEMITONE_MIN, Math.min(VOICE_SEMITONE_MAX, Number(semitones) || 0));
  return Math.pow(2, st / 12);
}

/**
 * 變聲音高濾鏡鏈：先統一取樣率 44100（輸入可能是 48000 等，asetrate
 * 需要知道目前取樣率才能算對倍率），再以 asetrate 把音高乘上 rate、
 * aresample 回 44100，最後 atempo=1/rate 把長度拉回原來——音高變了、
 * 總長度不變。rate=1（0 半音）是原聲，呼叫端必須擋下（不做沒效果的收費）。
 */
export function pitchFilterChain(semitones: number): string {
  const rate = semitoneToRate(semitones);
  if (Math.abs(rate - 1) < 1e-9) {
    throw new Error("音調沒有改變：請把音調往上或往下調整，0 半音是原聲，沒有扣點");
  }
  const sr = 44100;
  return [
    `aresample=${sr}`,
    `asetrate=${Math.round(sr * rate)}`,
    `aresample=${sr}`,
    `atempo=${(1 / rate).toFixed(6)}`,
  ].join(",");
}

/**
 * 機器人音效濾鏡鏈：afftfilt 把頻譜相位歸零（經典電子機器人音效，
 * 實測頻譜明顯改變、不是原聲），再以 volume 補回被壓低的音量。
 */
export function robotFilterChain(): string {
  return "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75,volume=6";
}

/** 依預設/自訂半音回傳變聲濾鏡鏈（引擎與測試共用）。 */
export function voiceFilterChain(preset: VoicePreset, customSemitones: number): string {
  if (preset === "robot") return robotFilterChain();
  const st = preset === "custom" ? customSemitones : VOICE_PRESET_SEMITONES[preset];
  if (st === undefined) throw new Error("變聲預設無效，請重新選擇");
  return pitchFilterChain(st);
}

// ---------- 波形圖 ----------

export interface WaveformSize {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const WAVEFORM_SIZES: ReadonlyArray<WaveformSize> = [
  { id: "1200x400", label: "1200×400（橫式）", width: 1200, height: 400 },
  { id: "1080x1080", label: "1080×1080（方形）", width: 1080, height: 1080 },
  { id: "1920x1080", label: "1920×1080（影片封面）", width: 1920, height: 1080 },
];

export const WAVEFORM_COLOURS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "#0284C7", label: "藍色" },
  { value: "#7C3AED", label: "紫色" },
  { value: "#059669", label: "綠色" },
  { value: "#DC2626", label: "紅色" },
  { value: "#F59E0B", label: "橘色" },
  { value: "#0F172A", label: "黑色" },
  { value: "#FFFFFF", label: "白色" },
];

export type WaveformBackground = "transparent" | "white" | "black";

export const WAVEFORM_BACKGROUNDS: ReadonlyArray<{ value: WaveformBackground; label: string }> = [
  { value: "transparent", label: "透明" },
  { value: "white", label: "白色" },
  { value: "black", label: "黑色" },
];

/**
 * 波形峰值：把多聲道樣本切成 buckets 段，每段取所有聲道的最大絕對值
 * （0..1）。靜音段為 0、滿幅段為 1；buckets 超過樣本數時多出來的段為 0。
 * 純函式，工作區解碼後呼叫、Canvas 依此繪製（預覽即匯出圖）。
 */
export function computeWaveformPeaks(channels: Float32Array[], buckets: number): number[] {
  if (!Number.isInteger(buckets) || buckets <= 0) throw new Error("波形段數無效");
  const length = channels.reduce((m, c) => Math.max(m, c.length), 0);
  const peaks = new Array<number>(buckets).fill(0);
  if (length === 0) return peaks;
  const per = length / buckets;
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * per);
    const end = Math.min(length, Math.max(start + 1, Math.floor((b + 1) * per)));
    let peak = 0;
    for (const ch of channels) {
      for (let i = start; i < end && i < ch.length; i++) {
        const v = Math.abs(ch[i]);
        if (v > peak) peak = v;
      }
    }
    peaks[b] = Math.min(1, peak);
  }
  return peaks;
}

// ---------- 響度正規化（批次 9，2026-12-15） ----------
// FFmpeg loudnorm 傳統演算法（EBU R128 響度量測），不是 AI。
// 兩段式：先量測整段響度（measured_*），再用實測值做線性調整；
// 線性調整會超過真峰值上限時改用動態調整。結果響度以處理後
// 重新量測的實測值顯示，不宣稱與目標分毫不差。

export type LoudnormPreset = "youtube" | "broadcast" | "custom";

export const LOUDNORM_PRESETS: ReadonlyArray<{ value: LoudnormPreset; label: string; target: number | null }> = [
  { value: "youtube", label: "YouTube／Podcast（-14 LUFS）", target: -14 },
  { value: "broadcast", label: "廣播電視（-23 LUFS）", target: -23 },
  { value: "custom", label: "自訂目標", target: null },
];

/** 自訂目標的合理範圍（LUFS）：太高會嚴重壓縮動態、太低等於沒調整。 */
export const LOUDNORM_TARGET_MIN = -30;
export const LOUDNORM_TARGET_MAX = -8;
/** 真峰值上限（dBTP）與響度範圍（LU）：loudnorm 常用值。 */
export const LOUDNORM_TRUE_PEAK = -1.5;
export const LOUDNORM_RANGE = 11;

/** 驗證目標響度：不在範圍內丟白話錯誤（不扣點）。 */
export function validateLoudnormTarget(target: number): number {
  const t = Number(target);
  if (!Number.isFinite(t) || t < LOUDNORM_TARGET_MIN || t > LOUDNORM_TARGET_MAX) {
    throw new Error(
      `目標響度要在 ${LOUDNORM_TARGET_MIN} 到 ${LOUDNORM_TARGET_MAX} LUFS 之間，請重新調整（沒有扣點）`,
    );
  }
  return Math.round(t * 10) / 10;
}

export interface LoudnormMeasured {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh: number;
  targetOffset: number;
}

/**
 * 從 FFmpeg log 解析 loudnorm print_format=json 的量測結果。
 * 找不到或數值異常（例如全靜音量到 -inf）回傳 null，呼叫端擋下不扣點。
 */
export function parseLoudnormMeasured(log: string): LoudnormMeasured | null {
  const blocks = log.match(/\{[^{}]*"input_i"[^{}]*\}/g);
  if (!blocks || blocks.length === 0) return null;
  try {
    const raw = JSON.parse(blocks[blocks.length - 1]) as Record<string, unknown>;
    const num = (k: string) => Number(raw[k]);
    const measured: LoudnormMeasured = {
      inputI: num("input_i"),
      inputTp: num("input_tp"),
      inputLra: num("input_lra"),
      inputThresh: num("input_thresh"),
      targetOffset: num("target_offset"),
    };
    if (!Object.values(measured).every((v) => Number.isFinite(v))) return null;
    return measured;
  } catch {
    return null;
  }
}

/** 第一段（量測）濾鏡：只量測不輸出，結果印在 log 的 JSON。 */
export function loudnormMeasureFilter(target: number): string {
  const t = validateLoudnormTarget(target);
  return `loudnorm=I=${t}:TP=${LOUDNORM_TRUE_PEAK}:LRA=${LOUDNORM_RANGE}:print_format=json`;
}

/**
 * 是否能用線性調整（整段等比例放大/縮小、不壓動態）：
 * 調整量加上實測真峰值不超過真峰值上限才行，否則 loudnorm 必須
 * 用動態調整（會輕微壓縮動態），介面文案已明講。
 */
export function loudnormCanLinear(target: number, measured: LoudnormMeasured): boolean {
  return target - measured.inputI + measured.inputTp <= LOUDNORM_TRUE_PEAK;
}

/** 第二段（套用）濾鏡：帶入實測值做兩段式正規化。 */
export function loudnormApplyFilter(target: number, measured: LoudnormMeasured): string {
  const t = validateLoudnormTarget(target);
  const linear = loudnormCanLinear(t, measured);
  return [
    `loudnorm=I=${t}`,
    `TP=${LOUDNORM_TRUE_PEAK}`,
    `LRA=${LOUDNORM_RANGE}`,
    `measured_I=${measured.inputI}`,
    `measured_TP=${measured.inputTp}`,
    `measured_LRA=${measured.inputLra}`,
    `measured_thresh=${measured.inputThresh}`,
    `offset=${measured.targetOffset}`,
    `linear=${linear ? "true" : "false"}`,
  ].join(":");
}

/** 從 FFmpeg -i 的 log 判斷串流種類（無音軌時擋下、不扣點）。 */
export function probeStreams(log: string): { hasAudio: boolean; hasVideo: boolean } {
  return {
    hasAudio: /Stream #\d+:\d+.*:\s*Audio:/.test(log),
    hasVideo: /Stream #\d+:\d+.*:\s*Video:/.test(log),
  };
}
