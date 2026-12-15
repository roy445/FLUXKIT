// 字幕檔翻譯（批次 9，2026-12-15）純函式：嚴格解析 .srt/.vtt、分段、
// 序列化。DOM-free，可在 Node 下單元測試；工作區（瀏覽器端解析預覽）與
// 伺服器路由（驗證 + 分段呼叫 AI）共用同一套規則。
//
// 與字幕燒錄用的 subtitle-file.ts 不同：那邊寬容解析（壞掉的區塊跳過、
// 依時間排序）；翻譯必須逐條對齊時間軸，所以這裡嚴格解析——任何一條
// 字幕的時間軸或文字有問題就整份擋下並指出第幾條，絕不默默丟掉或
// 重排，否則譯文會與時間軸錯位。順序與時間（毫秒）原樣保留。
import { SUPPORTED_LANGUAGES, type SubtitleSegment } from "./subtitles";
import { stripSubtitleTags, type SubtitleFileFormat } from "./subtitle-file";

export type { SubtitleFileFormat };

export interface SubtitleCue extends SubtitleSegment {
  /** VTT 時間軸行後面的 cue 設定（如 align:start），輸出 VTT 時原樣保留 */
  settings?: string;
}

export interface ParsedSubtitleCues {
  format: SubtitleFileFormat;
  cues: SubtitleCue[];
}

/** 誠實上限（介面與說明都明講）：一次最多翻譯的字幕條數與總字數。 */
export const SUBTITLE_TRANSLATE_MAX_CUES = 1000;
export const SUBTITLE_TRANSLATE_MAX_CHARS = 60000;
/** 每段送 AI 的上限：長字幕檔分段翻譯，任一段失敗整份失敗退點。 */
export const SUBTITLE_TRANSLATE_CHUNK_CUES = 100;
export const SUBTITLE_TRANSLATE_CHUNK_CHARS = 6000;

const SRT_TIME = /^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})$/;
const VTT_TIME = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})\.(\d{1,3})$/;

function parseSrtTime(raw: string): number | null {
  const m = SRT_TIME.exec(raw.trim());
  if (!m) return null;
  if (Number(m[2]) > 59 || Number(m[3]) > 59) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000;
}

function parseVttTime(raw: string): number | null {
  const m = VTT_TIME.exec(raw.trim());
  if (!m) return null;
  if (Number(m[2]) > 59 || Number(m[3]) > 59) return null;
  const h = m[1] ? Number(m[1]) : 0;
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000;
}

/**
 * 嚴格解析字幕檔：依內容判斷格式（WEBVTT 開頭 = VTT，否則 SRT）。
 * VTT 的 NOTE / STYLE / REGION 區塊跳過；其餘每個區塊都必須是合法字幕，
 * 否則丟白話錯誤指出第幾條（工作區在扣點前擋下，沒有扣點）。
 * 格式標籤（<i> 等）會移除（介面明講），多行字幕合併成一行送翻。
 */
export function parseSubtitleCuesStrict(text: string, fileName = ""): ParsedSubtitleCues {
  const clean = text.replace(/^﻿/, "");
  if (!clean.trim()) {
    throw new Error("這個字幕檔是空的，請換一個有內容的 .srt 或 .vtt 字幕檔，沒有扣點");
  }
  const looksVtt = /^\s*WEBVTT/.test(clean) || fileName.toLowerCase().endsWith(".vtt");
  const format: SubtitleFileFormat = looksVtt ? "vtt" : "srt";
  const parseTime = format === "srt" ? parseSrtTime : parseVttTime;
  const cues: SubtitleCue[] = [];
  let cueNo = 0;
  for (const block of clean.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).map((l) => l.trimEnd());
    const first = (lines[0] ?? "").trim();
    if (!first) continue;
    if (format === "vtt" && (/^WEBVTT/.test(first) || /^(NOTE|STYLE|REGION)(\s|$)/.test(first))) {
      continue;
    }
    cueNo++;
    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx < 0 || timeIdx > 1) {
      throw new Error(
        `第 ${cueNo} 條字幕讀不懂：找不到時間軸（例如 00:00:01,000 --> 00:00:03,000）。請修正字幕檔後再上傳，沒有扣點`,
      );
    }
    const [startRaw, endPart] = lines[timeIdx].split("-->");
    const endTokens = (endPart ?? "").trim().split(/\s+/).filter(Boolean);
    const start = parseTime(startRaw ?? "");
    const end = parseTime(endTokens[0] ?? "");
    if (start === null || end === null) {
      throw new Error(
        `第 ${cueNo} 條字幕的時間格式不對（「${lines[timeIdx].trim()}」）。請修正後再上傳，沒有扣點`,
      );
    }
    if (end <= start) {
      throw new Error(`第 ${cueNo} 條字幕的結束時間沒有晚於開始時間，請修正後再上傳，沒有扣點`);
    }
    const body = stripSubtitleTags(lines.slice(timeIdx + 1).join(" ")).replace(/\s+/g, " ").trim();
    if (!body) {
      throw new Error(`第 ${cueNo} 條字幕沒有文字，請修正後再上傳，沒有扣點`);
    }
    const settings = format === "vtt" && endTokens.length > 1 ? endTokens.slice(1).join(" ") : undefined;
    cues.push({ start, end, text: body, ...(settings ? { settings } : {}) });
  }
  if (cues.length === 0) {
    throw new Error(
      "讀不懂這個字幕檔：請確認它是標準的 .srt 或 .vtt 字幕檔（每條字幕要有時間軸，例如 00:00:01,000 --> 00:00:03,000），沒有扣點",
    );
  }
  assertSubtitleTranslateAllowed(cues);
  return { format, cues };
}

/** 上限檢查（解析後與伺服器端共用）：超過就明講上限、沒有扣點。 */
export function assertSubtitleTranslateAllowed(cues: SubtitleSegment[]): void {
  if (cues.length > SUBTITLE_TRANSLATE_MAX_CUES) {
    throw new Error(
      `字幕太多了：一次最多翻譯 ${SUBTITLE_TRANSLATE_MAX_CUES} 條，這個檔案有 ${cues.length} 條。請把字幕檔拆成兩份分開翻譯，沒有扣點`,
    );
  }
  const chars = cues.reduce((a, c) => a + c.text.length, 0);
  if (chars > SUBTITLE_TRANSLATE_MAX_CHARS) {
    throw new Error(
      `字幕總字數超過 ${SUBTITLE_TRANSLATE_MAX_CHARS} 字上限（這個檔案約 ${chars} 字），請拆成兩份分開翻譯，沒有扣點`,
    );
  }
}

/**
 * 分段：每段最多 CHUNK_CUES 條且總字數不超過 CHUNK_CHARS（單條超長時
 * 自成一段）。段與段之間順序不變，譯文依序接回即可逐條對齊。
 */
export function chunkCues<T extends SubtitleSegment>(cues: T[]): T[][] {
  const chunks: T[][] = [];
  let cur: T[] = [];
  let curChars = 0;
  for (const cue of cues) {
    const len = cue.text.length;
    if (
      cur.length > 0 &&
      (cur.length >= SUBTITLE_TRANSLATE_CHUNK_CUES || curChars + len > SUBTITLE_TRANSLATE_CHUNK_CHARS)
    ) {
      chunks.push(cur);
      cur = [];
      curChars = 0;
    }
    cur.push(cue);
    curChars += len;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/** 秒 → SRT/VTT 時間字串（毫秒精確，四捨五入到毫秒）。 */
export function formatCueTime(seconds: number, format: SubtitleFileFormat): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const s = Math.floor(totalMs / 1000) % 60;
  const m = Math.floor(totalMs / 60000) % 60;
  const h = Math.floor(totalMs / 3600000);
  const sep = format === "srt" ? "," : ".";
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms, 3)}`;
}

/**
 * 序列化成 .srt / .vtt：條數、順序、時間與輸入完全一致，只換文字。
 * 輸出 VTT 時保留原本的 cue 設定；譯文中的換行壓成空格（一條一行）。
 */
export function serializeSubtitleCues(cues: SubtitleCue[], format: SubtitleFileFormat): string {
  const blocks = cues.map((cue, i) => {
    const timing =
      `${formatCueTime(cue.start, format)} --> ${formatCueTime(cue.end, format)}` +
      (format === "vtt" && cue.settings ? ` ${cue.settings}` : "");
    const text = cue.text.replace(/\s*\r?\n\s*/g, " ").trim();
    return format === "srt" ? `${i + 1}\n${timing}\n${text}` : `${timing}\n${text}`;
  });
  return (format === "vtt" ? "WEBVTT\n\n" : "") + blocks.join("\n\n") + "\n";
}

export interface ValidatedSubtitleFileInput {
  cues: SubtitleCue[];
  sourceLanguage: string;
  targetLanguage: string;
}

/**
 * 伺服器端請求驗證（純函式）：語言在支援清單內、目標≠來源、條數/字數
 * 在上限內、每條時間與文字合法。任何不符回白話錯誤（不扣點）。
 */
export function validateSubtitleFileInput(
  body: unknown,
): { ok: true; input: ValidatedSubtitleFileInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "請求內容格式錯誤" };
  const b = body as Record<string, unknown>;
  const supported = new Set(SUPPORTED_LANGUAGES.map((l) => l.value as string));
  const sourceLanguage = typeof b.sourceLanguage === "string" ? b.sourceLanguage : "";
  const targetLanguage = typeof b.targetLanguage === "string" ? b.targetLanguage : "";
  if (!supported.has(sourceLanguage)) return { ok: false, error: "不支援的原語言，請重新選擇" };
  if (!supported.has(targetLanguage)) return { ok: false, error: "不支援的目標語言，請重新選擇" };
  if (sourceLanguage === targetLanguage) {
    return { ok: false, error: "目標語言與原語言相同，請選擇其他語言（沒有扣點）" };
  }
  if (!Array.isArray(b.cues) || b.cues.length === 0) {
    return { ok: false, error: "沒有可翻譯的字幕，請先上傳 .srt 或 .vtt 字幕檔（沒有扣點）" };
  }
  const cues: SubtitleCue[] = [];
  for (let i = 0; i < b.cues.length; i++) {
    const raw = b.cues[i] as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") return { ok: false, error: `第 ${i + 1} 條字幕格式錯誤（沒有扣點）` };
    const start = Number(raw.start);
    const end = Number(raw.end);
    const text = typeof raw.text === "string" ? raw.text.replace(/\s+/g, " ").trim() : "";
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || !text) {
      return { ok: false, error: `第 ${i + 1} 條字幕內容不完整（時間或文字缺失），請檢查後再試（沒有扣點）` };
    }
    const settings =
      typeof raw.settings === "string" && /^[\w:%.-]+(\s+[\w:%.-]+)*$/.test(raw.settings.trim())
        ? raw.settings.trim()
        : undefined;
    cues.push({ start, end, text, ...(settings ? { settings } : {}) });
  }
  try {
    assertSubtitleTranslateAllowed(cues);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "字幕超過上限（沒有扣點）" };
  }
  return { ok: true, input: { cues, sourceLanguage, targetLanguage } };
}

/** 功能守衛（純函式）：未開放或模型未設定時回 503 訊息，否則 null。 */
export function subtitleFileTranslateGuard(settings: {
  enabled: boolean;
  model: string;
}): { status: number; error: string } | null {
  if (!settings.enabled) return { status: 503, error: "字幕檔翻譯功能目前尚未開放（沒有扣點）" };
  if (!settings.model || !settings.model.trim()) {
    return { status: 503, error: "翻譯模型尚未設定，請管理員設定（沒有扣點）" };
  }
  return null;
}
