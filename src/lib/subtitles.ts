// 影片自動字幕：純函式模組（DOM-free，可在 Node 下單元測試）
// 誠實說明：
// - 語音辨識用 OpenAI Whisper（MIT），經 Transformers.js 在瀏覽器端執行，音訊不上傳。
// - 畫質提升是 Lanczos 插值升頻 + hqdn3d 去噪 + unsharp 銳化 + CRF 18，不是 AI 超解析度，
//   無法還原原片沒有的細節（與 vid-4k / img-upscale 的誠實寫法一致）。
// - Transformers.js 沒有 Whisper 語言自動偵測：不指定語言時預設為英文，
//   非英文語音可能被翻成英文或辨識錯誤。因此不提供「自動偵測」選項，
//   使用者必須選取影片說話的語言（預設中文）。

export interface SubtitleSegment {
  start: number; // 秒
  end: number; // 秒
  text: string;
}

export type SubtitlePosition = "bottom" | "top";
export type SubtitleSizeKey = "small" | "medium" | "large";
export type EnhanceResolution = "original" | "1080p" | "2k" | "4k";

export interface SubtitleStyleOptions {
  fontSize: number;
  position: SubtitlePosition;
  fontName?: string;
}

/** Whisper 模型（Transformers.js / Hugging Face Hub，ONNX） */
export const WHISPER_MODEL_IDS = {
  tiny: "onnx-community/whisper-tiny", // 約 39MB，下載快、準確度較低
  base: "onnx-community/whisper-base", // 約 74MB，準確度與速度較平衡（預設）
} as const;
export type WhisperModelKey = keyof typeof WHISPER_MODEL_IDS;

/** 支援的辨識語言（Whisper 語言代碼）。不提供 auto：見檔案上方說明。 */
export const SUPPORTED_LANGUAGES = [
  { value: "zh", label: "中文（國語）" },
  { value: "en", label: "英文" },
  { value: "ja", label: "日文" },
  { value: "ko", label: "韓文" },
  { value: "yue", label: "廣東話" },
] as const;

export const SUBTITLE_SIZE_PX: Record<SubtitleSizeKey, number> = {
  small: 20,
  medium: 28,
  large: 36,
};

/** 各目標解析度的輸出寬度（高度等比；original 表示維持原片尺寸） */
export const ENHANCE_TARGET_WIDTH: Record<Exclude<EnhanceResolution, "original">, number> = {
  "1080p": 1920,
  "2k": 2560,
  "4k": 3840,
};

function pad(n: number, w: number): string {
  return String(n).padStart(w, "0");
}

function splitTime(totalSeconds: number): { h: number; m: number; s: number; ms: number } {
  const t = Math.max(0, totalSeconds);
  const ms = Math.round((t - Math.floor(t)) * 1000);
  const total = Math.floor(t) + (ms === 1000 ? 1 : 0);
  return { h: Math.floor(total / 3600), m: Math.floor(total / 60) % 60, s: total % 60, ms: ms === 1000 ? 0 : ms };
}

/** SRT 時間戳：00:00:03,500 */
export function formatTimestampSRT(seconds: number): string {
  const { h, m, s, ms } = splitTime(seconds);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(ms, 3)}`;
}

/** WebVTT 時間戳：00:00:03.500 */
export function formatTimestampVTT(seconds: number): string {
  const { h, m, s, ms } = splitTime(seconds);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}.${pad(ms, 3)}`;
}

/** ASS 時間戳：0:00:03.50（百分秒） */
export function formatTimestampASS(seconds: number): string {
  const { h, m, s, ms } = splitTime(seconds);
  return `${h}:${pad(m, 2)}:${pad(s, 2)}.${pad(Math.floor(ms / 10), 2)}`;
}

function escapeVttText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** ASS 內文跳脫：花括號會被誤認為樣式覆寫碼，換行用 \N */
export function escapeAssText(text: string): string {
  return text.replace(/\{/g, "\\{").replace(/\}/g, "\\}").replace(/\r\n|\r|\n/g, "\\N");
}

function cleanSegments(segments: SubtitleSegment[]): SubtitleSegment[] {
  return segments
    .map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Number(s.end) || 0, text: String(s.text ?? "").trim() }))
    .filter((s) => s.text.length > 0 && Number.isFinite(s.end) && s.end > s.start)
    .sort((a, b) => a.start - b.start);
}

export function toSRT(segments: SubtitleSegment[]): string {
  const list = cleanSegments(segments);
  return list.map((s, i) => `${i + 1}\n${formatTimestampSRT(s.start)} --> ${formatTimestampSRT(s.end)}\n${s.text}`).join("\n\n") + (list.length ? "\n" : "");
}

export function toVTT(segments: SubtitleSegment[]): string {
  const list = cleanSegments(segments);
  const body = list.map((s) => `${formatTimestampVTT(s.start)} --> ${formatTimestampVTT(s.end)}\n${escapeVttText(s.text)}`).join("\n\n");
  return "WEBVTT\n\n" + body + (list.length ? "\n" : "");
}

/**
 * ASS 字幕（含樣式標頭，供 FFmpeg `ass` 濾鏡燒錄用）。
 * PlayResY 固定 720，字體大小以此為基準縮放；顏色為 ASS 的 BGR 格式（&HAABBGGRR）。
 * Alignment：2 = 底部置中，8 = 頂部置中。
 */
export function toASS(segments: SubtitleSegment[], style: SubtitleStyleOptions): string {
  const list = cleanSegments(segments);
  const fontName = style.fontName ?? "Noto Sans TC";
  const alignment = style.position === "top" ? 8 : 2;
  const lines: string[] = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1280",
    "PlayResY: 720",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${fontName},${style.fontSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,${alignment},20,20,36,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  for (const s of list) {
    lines.push(`Dialogue: 0,${formatTimestampASS(s.start)},${formatTimestampASS(s.end)},Default,,0,0,0,,${escapeAssText(s.text)}`);
  }
  return lines.join("\n") + "\n";
}

export interface MergeOptions {
  /** 相鄰片段間隔小於等於此秒數就合併（Whisper 斷句常過碎） */
  maxGap?: number;
  /** 合併後單句上限字元數（約兩行字幕） */
  maxChars?: number;
  /** 單句最長秒數，超過會切分 */
  maxDuration?: number;
}

/**
 * 整理 Whisper 的原始片段：排序、丟棄空字串、合併間隔小、總長不超的字句，
 * 過長的單句在標點或空白處切成兩句（時間依字數比例分配）。
 */
export function mergeSegments(segments: SubtitleSegment[], opts: MergeOptions = {}): SubtitleSegment[] {
  const maxGap = opts.maxGap ?? 0.6;
  const maxChars = opts.maxChars ?? 42;
  const maxDuration = opts.maxDuration ?? 8;
  const cleaned = cleanSegments(segments);
  const merged: SubtitleSegment[] = [];
  for (const seg of cleaned) {
    const last = merged[merged.length - 1];
    if (last && seg.start - last.end <= maxGap && (last.text + " " + seg.text).length <= maxChars) {
      last.end = seg.end;
      last.text = (last.text + " " + seg.text).trim();
    } else {
      merged.push({ ...seg });
    }
  }
  // 切分過長單句
  const out: SubtitleSegment[] = [];
  for (const seg of merged) {
    if (seg.text.length <= maxChars * 2 || seg.end - seg.start <= maxDuration) {
      out.push(seg);
      continue;
    }
    const mid = Math.floor(seg.text.length / 2);
    let cut = -1;
    for (let i = mid; i < seg.text.length; i++) {
      if ("，。、；：！？,.!?; ".includes(seg.text[i])) { cut = i + 1; break; }
    }
    if (cut <= 0 || cut >= seg.text.length) {
      for (let i = mid; i > 0; i--) {
        if ("，。、；：！？,.!?; ".includes(seg.text[i])) { cut = i + 1; break; }
      }
    }
    if (cut <= 0 || cut >= seg.text.length) { out.push(seg); continue; }
    const ratio = cut / seg.text.length;
    const splitAt = seg.start + (seg.end - seg.start) * ratio;
    out.push({ start: seg.start, end: splitAt, text: seg.text.slice(0, cut).trim() });
    out.push({ start: splitAt, end: seg.end, text: seg.text.slice(cut).trim() });
  }
  return out;
}

/** 匯出前檢查使用者編輯後的字幕：回傳錯誤訊息清單，空陣列代表通過。 */
export function validateSegments(segments: SubtitleSegment[]): string[] {
  const errors: string[] = [];
  if (!segments || segments.length === 0) errors.push("字幕是空的：請先辨識，或手動新增至少一句字幕");
  const list = [...segments].sort((a, b) => a.start - b.start);
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end)) { errors.push(`第 ${i + 1} 句時間無效`); continue; }
    if (s.start < 0) errors.push(`第 ${i + 1} 句開始時間小於 0`);
    if (s.end <= s.start) errors.push(`第 ${i + 1} 句結束時間必須大於開始時間`);
    if (s.end - s.start > 30) errors.push(`第 ${i + 1} 句長達 ${Math.round(s.end - s.start)} 秒，超過 30 秒上限`);
    if (!String(s.text ?? "").trim()) errors.push(`第 ${i + 1} 句沒有文字`);
    if (i > 0 && s.start < list[i - 1].end - 0.01) errors.push(`第 ${i + 1} 句與上一句時間重疊`);
  }
  return errors;
}

export interface EnhanceOptions {
  resolution: EnhanceResolution;
  denoise: boolean;
  /** 銳化強度 0–1.5，0 表示不銳化 */
  sharpen: number;
}

/**
 * 畫質提升濾鏡鏈（不含字幕濾鏡；燒錄時再接上 `,ass=subs.ass:fontsdir=/`）。
 * Lanczos 插值升頻 + hqdn3d 去噪 + unsharp 銳化。original + 不去噪 + 不銳化時回傳空字串。
 */
export function buildEnhanceFilter(opts: EnhanceOptions): string {
  const parts: string[] = [];
  if (opts.resolution !== "original") {
    parts.push(`scale=${ENHANCE_TARGET_WIDTH[opts.resolution]}:-2:flags=lanczos`);
  }
  if (opts.denoise) parts.push("hqdn3d=1.5:1.5:6:6");
  const sh = Math.max(0, Math.min(1.5, Number(opts.sharpen) || 0));
  if (sh > 0) parts.push(`unsharp=5:5:${sh.toFixed(2)}:5:5:0.0`);
  return parts.join(",");
}

/** 依解析度回傳計價用的目標寬度（original 視為 0，由 pricing 另行處理） */
export function resolutionWidth(resolution: EnhanceResolution): number {
  return resolution === "original" ? 0 : ENHANCE_TARGET_WIDTH[resolution];
}
