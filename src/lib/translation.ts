// 字幕翻譯的純函式（DOM-free，可在 Node 下單元測試）。
// 提示詞組裝與回應解析放這裡；真正的模型呼叫在 src/lib/ai/nvidia.ts，
// 點數結算在 src/app/api/subtitles/translate/route.ts。
import { SUPPORTED_LANGUAGES, type SubtitleSegment } from "./subtitles";

export const MAX_TRANSLATE_SEGMENTS = 200;
export const MAX_TRANSLATE_CHARS = 12000;

export interface TranslationSettings {
  enabled: boolean;
  pricePoints: number;
  model: string;
}

/**
 * 路由守衛（純函式）：功能未開或模型未設定時回傳對應的 503 訊息，否則回傳 null。
 * 模型為空表示尚未確認可用的文字模型，絕不能放行（不偽造翻譯）。
 */
export function translationGuard(
  settings: TranslationSettings
): { status: number; error: string } | null {
  if (!settings.enabled) return { status: 503, error: "字幕翻譯功能目前尚未開放" };
  if (!settings.model || !settings.model.trim()) {
    return { status: 503, error: "翻譯模型尚未設定，請管理員設定" };
  }
  return null;
}

/** 提示詞用的英文語言名（模型看得懂的寫法；介面仍用中文標籤）。 */
const LANGUAGE_ENGLISH_NAMES: Record<string, string> = {
  "zh-TW": "Traditional Chinese",
  "zh-CN": "Simplified Chinese",
  en: "English",
  ja: "Japanese",
  ko: "Korean",
  yue: "Cantonese",
  fr: "French",
  de: "German",
  es: "Spanish",
  it: "Italian",
  pt: "Portuguese",
  ru: "Russian",
};

export function languageEnglishName(code: string): string {
  return LANGUAGE_ENGLISH_NAMES[code] ?? code;
}

export interface ValidatedTranslationInput {
  segments: SubtitleSegment[];
  targetLanguage: string;
  sourceLanguage: string;
}

/** 翻譯請求驗證（純函式）：句數／總字數上限、語言必須在 12 種支援語言內、目標不得等於來源。 */
export function validateTranslationInput(
  body: unknown
): { ok: true; input: ValidatedTranslationInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "請求內容格式錯誤" };
  const b = body as Record<string, unknown>;
  const supported = new Set(SUPPORTED_LANGUAGES.map((l) => l.value));
  const targetLanguage = typeof b.targetLanguage === "string" ? b.targetLanguage : "";
  const sourceLanguage = typeof b.sourceLanguage === "string" ? b.sourceLanguage : "";
  if (!supported.has(targetLanguage as never)) return { ok: false, error: "不支援的目標語言" };
  if (!supported.has(sourceLanguage as never)) return { ok: false, error: "不支援的來源語言" };
  if (targetLanguage === sourceLanguage) return { ok: false, error: "目標語言與原語言相同，請選擇其他語言" };
  if (!Array.isArray(b.segments) || b.segments.length === 0) {
    return { ok: false, error: "沒有可翻譯的字幕，請先辨識或新增字幕" };
  }
  if (b.segments.length > MAX_TRANSLATE_SEGMENTS) {
    return { ok: false, error: `一次最多翻譯 ${MAX_TRANSLATE_SEGMENTS} 句字幕` };
  }
  const segments: SubtitleSegment[] = [];
  let totalChars = 0;
  for (const raw of b.segments as unknown[]) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "字幕格式錯誤" };
    const s = raw as Record<string, unknown>;
    const start = Number(s.start);
    const end = Number(s.end);
    const text = typeof s.text === "string" ? s.text.trim() : "";
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !text) {
      return { ok: false, error: "字幕內容不完整（時間或文字缺失），請檢查後再試" };
    }
    totalChars += text.length;
    segments.push({ start, end, text });
  }
  if (totalChars > MAX_TRANSLATE_CHARS) {
    return { ok: false, error: `字幕總字數超過 ${MAX_TRANSLATE_CHARS} 字上限，請分批翻譯` };
  }
  return { ok: true, input: { segments, targetLanguage, sourceLanguage } };
}

/**
 * 翻譯提示詞：逐句編號，模型按編號回傳，時間軸不變、只翻文字。
 * 不把原文以外的內容交給模型，也不要求模型輸出任何解釋。
 */
export function buildTranslationPrompt(
  segments: SubtitleSegment[],
  sourceLanguage: string,
  targetLanguage: string
): { system: string; user: string } {
  const system =
    `You are a subtitle translator. Translate each numbered line from ${languageEnglishName(sourceLanguage)} ` +
    `into ${languageEnglishName(targetLanguage)}. Rules: keep the numbering exactly as given; output exactly ` +
    `one translated line per input line, in the same order; do not add explanations, notes, or extra lines; ` +
    `keep each translation natural and concise, suitable for on-screen subtitles.`;
  const user = segments.map((s, i) => `${i + 1}. ${s.text}`).join("\n");
  return { system, user };
}

/**
 * 嚴格解析模型回傳：必須按編號回傳且句句齊全，否則拋錯（呼叫端視為翻譯失敗、不扣點）。
 * 模型若未編號但行數與句數完全一致，也接受為按順序的翻譯（僅格式寬容，內容仍是模型真實輸出）。
 */
export function parseTranslationResponse(raw: string, expectedCount: number): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) throw new Error("翻譯未收到回應，請稍後再試");
  const byIndex = new Map<number, string>();
  let numbered = true;
  for (const line of lines) {
    const m = line.match(/^(\d+)\s*[.\)、:：]\s*(.+)$/);
    if (!m) {
      numbered = false;
      break;
    }
    const idx = Number(m[1]);
    if (idx < 1 || idx > expectedCount || byIndex.has(idx)) {
      throw new Error("翻譯回應格式異常，請再試一次");
    }
    byIndex.set(idx, m[2].trim());
  }
  if (numbered) {
    if (byIndex.size !== expectedCount) throw new Error("翻譯回應句數不符，請再試一次");
    const out: string[] = [];
    for (let i = 1; i <= expectedCount; i++) {
      const t = byIndex.get(i);
      if (!t) throw new Error("翻譯回應句數不符，請再試一次");
      out.push(t);
    }
    return out;
  }
  // 未編號的備援：行數必須與句數完全一致，否則視為失敗（不猜、不補原文）。
  if (lines.length !== expectedCount) throw new Error("翻譯回應句數不符，請再試一次");
  return lines;
}
