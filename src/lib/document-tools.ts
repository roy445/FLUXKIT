// 文件工具批次 4（2026-12-15）共用純函式：PDF 頁碼格式／位置、
// Markdown ⇄ HTML 轉換、AI 文案的輸入驗證與提示詞組裝。
// DOM-free 的部分可在 Node 下單元測試；HTML 清理（sanitize）在瀏覽器端
// 用 DOMPurify，Node 下退回保守的字串清理（測試只驗證它擋得住 script）。
// 誠實說明：
// - PDF 加頁碼與 Markdown 轉換全部在瀏覽器端處理，檔案不上傳、不使用 AI。
// - AI 文案產生會把主題文字傳送至 AI 服務生成，失敗不扣點。
import { marked } from "marked";
import TurndownService from "turndown";
import DOMPurify from "dompurify";

// ---------- PDF 加頁碼 ----------

export type PageNumPosition = "bottom-center" | "bottom-right" | "top-center" | "top-right";
export type PageNumFormat = "zh" | "plain" | "total";

export const PAGE_NUM_POSITIONS: { value: PageNumPosition; label: string }[] = [
  { value: "bottom-center", label: "下方置中" },
  { value: "bottom-right", label: "下方靠右" },
  { value: "top-center", label: "上方置中" },
  { value: "top-right", label: "上方靠右" },
];

export const PAGE_NUM_FORMATS: { value: PageNumFormat; label: string }[] = [
  { value: "zh", label: "第 X 頁" },
  { value: "plain", label: "X" },
  { value: "total", label: "X / 總頁數" },
];

export const PAGE_NUM_COLOURS: { value: string; label: string }[] = [
  { value: "#334155", label: "深灰" },
  { value: "#000000", label: "黑色" },
  { value: "#0284C7", label: "藍色" },
  { value: "#DC2626", label: "紅色" },
  { value: "#FFFFFF", label: "白色" },
];

export interface PageNumOptions {
  position: PageNumPosition;
  format: PageNumFormat;
  /** 第一頁顯示的起始頁碼（1–9999）。跳過首頁時，首頁不印、第二頁印起始頁碼 + 1。 */
  startNumber: number;
  fontSize: number;
  colour: string;
  skipFirstPage: boolean;
}

export const DEFAULT_PAGE_NUM_OPTIONS: PageNumOptions = {
  position: "bottom-center",
  format: "zh",
  startNumber: 1,
  fontSize: 11,
  colour: "#334155",
  skipFirstPage: false,
};

/** 把任意輸入整理成合法的頁碼選項（超出範圍就夾回範圍內，不丟錯）。 */
export function normalizePageNumOptions(raw: Partial<PageNumOptions> | null | undefined): PageNumOptions {
  const r = raw ?? {};
  const position = PAGE_NUM_POSITIONS.some((p) => p.value === r.position)
    ? (r.position as PageNumPosition)
    : DEFAULT_PAGE_NUM_OPTIONS.position;
  const format = PAGE_NUM_FORMATS.some((f) => f.value === r.format)
    ? (r.format as PageNumFormat)
    : DEFAULT_PAGE_NUM_OPTIONS.format;
  const startRaw = Math.floor(Number(r.startNumber));
  const startNumber = Number.isFinite(startRaw) ? Math.min(9999, Math.max(1, startRaw)) : 1;
  const sizeRaw = Number(r.fontSize);
  const fontSize = Number.isFinite(sizeRaw) ? Math.min(28, Math.max(8, sizeRaw)) : 11;
  const colour =
    typeof r.colour === "string" && /^#[0-9a-fA-F]{6}$/.test(r.colour)
      ? r.colour
      : DEFAULT_PAGE_NUM_OPTIONS.colour;
  return { position, format, startNumber, fontSize, colour, skipFirstPage: r.skipFirstPage === true };
}

/** 某一頁（0-based index）要顯示的頁碼數字。 */
export function displayedPageNumber(pageIndex: number, opts: PageNumOptions): number {
  return opts.startNumber + pageIndex;
}

/** 最後一頁顯示的頁碼（「X / 總頁數」格式的分母；起始頁碼為 1 時就是總頁數）。 */
export function lastDisplayedPageNumber(totalPages: number, opts: PageNumOptions): number {
  return opts.startNumber + Math.max(1, totalPages) - 1;
}

/** 這一頁要印的頁碼文字；跳過首頁時第一頁回傳 null（不印）。 */
export function pageNumberText(
  pageIndex: number,
  totalPages: number,
  opts: PageNumOptions,
): string | null {
  if (opts.skipFirstPage && pageIndex === 0) return null;
  const n = displayedPageNumber(pageIndex, opts);
  switch (opts.format) {
    case "zh":
      return `第 ${n} 頁`;
    case "total":
      return `${n} / ${lastDisplayedPageNumber(totalPages, opts)}`;
    default:
      return String(n);
  }
}

/**
 * 頁碼文字的左下角座標（pdf-lib 座標系：原點在左下）。
 * margin 是文字與頁面邊緣的距離（pt）；靠右時右邊界也留同樣 margin。
 */
export function pageNumberXY(
  pageWidth: number,
  pageHeight: number,
  textWidth: number,
  opts: PageNumOptions,
  margin = 36,
): { x: number; y: number } {
  const x = opts.position.endsWith("right")
    ? pageWidth - margin - textWidth
    : (pageWidth - textWidth) / 2;
  const y = opts.position.startsWith("top") ? pageHeight - margin - opts.fontSize : margin;
  return { x, y };
}

/** #RRGGBB → pdf-lib rgb() 用的 0–1 三元組。 */
export function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return { r: 0.2, g: 0.25, b: 0.33 };
  const v = parseInt(m[1], 16);
  return { r: ((v >> 16) & 255) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255 };
}

// ---------- Markdown 轉換 ----------

export type MarkdownMode = "md2html" | "md2pdf" | "html2md";

export const MARKDOWN_MODES: { value: MarkdownMode; label: string }[] = [
  { value: "md2html", label: "Markdown → HTML" },
  { value: "md2pdf", label: "Markdown → PDF" },
  { value: "html2md", label: "HTML → Markdown" },
];

/** 輸入文字上限（字元）：超過就先擋下、明講上限、不扣點。 */
export const MARKDOWN_MAX_CHARS = 200_000;

export function assertMarkdownInput(text: string, mode: MarkdownMode): void {
  if (!text.trim()) {
    throw new Error(
      mode === "html2md"
        ? "請先貼上或上傳 HTML 內容，再轉成 Markdown"
        : "請先輸入或上傳 Markdown 內容，再進行轉換",
    );
  }
  if (text.length > MARKDOWN_MAX_CHARS) {
    throw new Error(
      `內容太長了：目前支援 ${MARKDOWN_MAX_CHARS.toLocaleString()} 字以內，這份約 ${text.length.toLocaleString()} 字。請分段轉換，沒有扣點。`,
    );
  }
}

/**
 * 清理 HTML：移除 script／事件屬性／javascript: 連結等危險內容。
 * 瀏覽器端用 DOMPurify（完整清理）；Node（單元測試）沒有 DOM，
 * 退回保守的字串清理——正式使用一律走瀏覽器路徑。
 */
export function sanitizeHtml(html: string): string {
  if (typeof window !== "undefined" && typeof DOMPurify.sanitize === "function") {
    return DOMPurify.sanitize(html, {
      FORBID_TAGS: ["style", "form", "input", "button", "iframe", "object", "embed"],
      FORBID_ATTR: ["style"],
    });
  }
  return html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe\s*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, "$1=$2#$2");
}

/** Markdown → HTML 片段（已清理，可安全放進預覽與下載檔）。 */
export function markdownToHtmlFragment(md: string): string {
  const raw = marked.parse(md, { async: false, gfm: true, breaks: false }) as string;
  return sanitizeHtml(raw);
}

const HTML_DOC_CSS = [
  "body{font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',system-ui,sans-serif;",
  "max-width:760px;margin:40px auto;padding:0 20px;line-height:1.75;color:#1e293b;font-size:16px}",
  "h1{font-size:30px;line-height:1.3;border-bottom:2px solid #e2e8f0;padding-bottom:10px}",
  "h2{font-size:24px;margin-top:36px}h3{font-size:19px;margin-top:28px}",
  "code{background:#f1f5f9;padding:2px 6px;border-radius:6px;font-size:14px}",
  "pre{background:#0f172a;color:#e2e8f0;padding:16px;border-radius:12px;overflow-x:auto}",
  "pre code{background:none;color:inherit;padding:0}",
  "blockquote{border-left:4px solid #0284c7;margin:16px 0;padding:4px 16px;color:#475569;background:#f0f9ff}",
  "table{border-collapse:collapse;width:100%;margin:16px 0}",
  "th,td{border:1px solid #cbd5e1;padding:8px 12px;text-align:left}",
  "th{background:#f1f5f9}a{color:#0284c7}img{max-width:100%}hr{border:none;border-top:2px solid #e2e8f0;margin:28px 0}",
].join("");

/** Markdown → 可直接開啟的完整 HTML 文件（內含樣式、已清理）。 */
export function markdownToHtmlDocument(md: string, title = "Markdown 文件"): string {
  const safeTitle = title.replace(/[<>&"]/g, "");
  return [
    "<!DOCTYPE html>",
    '<html lang="zh-Hant">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${safeTitle}</title>`,
    `<style>${HTML_DOC_CSS}</style>`,
    "</head>",
    "<body>",
    markdownToHtmlFragment(md),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** HTML → Markdown（先清理危險標籤，再用 turndown 轉換）。 */
export function htmlToMarkdown(html: string): string {
  const clean = sanitizeHtml(html);
  const td = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
  });
  td.remove(["script", "style", "iframe", "noscript"]);
  return td.turndown(clean).trim() + "\n";
}

// ---------- AI 文案產生 ----------

export type CopywriteType = "social" | "title" | "product" | "custom";
export type CopywriteTone = "lively" | "professional" | "warm" | "humorous" | "concise";
export type CopywriteLength = "short" | "medium" | "long";

export const COPYWRITE_TYPES: { value: CopywriteType; label: string }[] = [
  { value: "social", label: "社群貼文" },
  { value: "title", label: "標題" },
  { value: "product", label: "商品描述" },
  { value: "custom", label: "自訂" },
];

export const COPYWRITE_TONES: { value: CopywriteTone; label: string }[] = [
  { value: "lively", label: "活潑" },
  { value: "professional", label: "專業" },
  { value: "warm", label: "溫暖" },
  { value: "humorous", label: "幽默" },
  { value: "concise", label: "簡潔" },
];

export const COPYWRITE_LENGTHS: { value: CopywriteLength; label: string; chars: number }[] = [
  { value: "short", label: "短（約 50 字）", chars: 50 },
  { value: "medium", label: "中（約 150 字）", chars: 150 },
  { value: "long", label: "長（約 300 字）", chars: 300 },
];

export const COPYWRITE_MAX_TOPIC_CHARS = 500;
export const COPYWRITE_MAX_CUSTOM_CHARS = 500;

export interface CopywriteInput {
  topic: string;
  type: CopywriteType;
  tone: CopywriteTone;
  length: CopywriteLength;
  /** type=custom 時的自訂需求（其他類型忽略）。 */
  customInstruction: string;
}

/** 文案請求驗證（純函式）：主題必填且有上限，選項必須在清單內。 */
export function validateCopywriteInput(
  body: unknown,
): { ok: true; input: CopywriteInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "請求內容格式錯誤" };
  const b = body as Record<string, unknown>;
  const topic = typeof b.topic === "string" ? b.topic.trim() : "";
  if (!topic) return { ok: false, error: "請先輸入文案主題，例如「新開的咖啡店」" };
  if (topic.length > COPYWRITE_MAX_TOPIC_CHARS) {
    return { ok: false, error: `主題太長了，請控制在 ${COPYWRITE_MAX_TOPIC_CHARS} 字以內` };
  }
  const type = COPYWRITE_TYPES.some((t) => t.value === b.type) ? (b.type as CopywriteType) : null;
  if (!type) return { ok: false, error: "請選擇文案類型" };
  const tone = COPYWRITE_TONES.some((t) => t.value === b.tone) ? (b.tone as CopywriteTone) : null;
  if (!tone) return { ok: false, error: "請選擇文案語氣" };
  const length = COPYWRITE_LENGTHS.some((l) => l.value === b.length)
    ? (b.length as CopywriteLength)
    : null;
  if (!length) return { ok: false, error: "請選擇文案長度" };
  const customInstruction =
    typeof b.customInstruction === "string" ? b.customInstruction.trim() : "";
  if (customInstruction.length > COPYWRITE_MAX_CUSTOM_CHARS) {
    return { ok: false, error: `自訂需求太長了，請控制在 ${COPYWRITE_MAX_CUSTOM_CHARS} 字以內` };
  }
  if (type === "custom" && !customInstruction) {
    return { ok: false, error: "自訂類型請填寫需求，例如「寫一封邀請函開頭」" };
  }
  return { ok: true, input: { topic, type, tone, length, customInstruction } };
}

const TYPE_INSTRUCTIONS: Record<CopywriteType, string> = {
  social: "寫一篇適合社群平台的貼文，可以分段，結尾附上 2–4 個相關的 hashtag。",
  title: "寫 5 個吸引人的標題選項，每個一行、前面不要編號。",
  product: "寫一段商品描述，突出賣點與使用情境，讓讀者想購買，但不要誇大不實。",
  custom: "",
};

const TONE_LABELS: Record<CopywriteTone, string> = {
  lively: "活潑有朝氣",
  professional: "專業可信",
  warm: "溫暖親切",
  humorous: "幽默有趣",
  concise: "簡潔有力",
};

/** 文案提示詞：只要求輸出文案本身，不要解釋或前言。 */
export function buildCopywritePrompt(input: CopywriteInput): { system: string; user: string } {
  const chars = COPYWRITE_LENGTHS.find((l) => l.value === input.length)?.chars ?? 150;
  const task =
    input.type === "custom" ? input.customInstruction : TYPE_INSTRUCTIONS[input.type];
  const system =
    "你是一位繁體中文文案寫手。只輸出文案本身，不要加任何解釋、前言、標題標籤或引號，" +
    "不要使用簡體中文。內容要具體、自然，不要空泛的套話。";
  const user =
    `主題：${input.topic}\n` +
    `任務：${task}\n` +
    `語氣：${TONE_LABELS[input.tone]}\n` +
    (input.type === "title" ? "" : `長度：約 ${chars} 字（上下浮動兩成內）。\n`) +
    "請直接輸出文案。";
  return { system, user };
}

/** 整理模型回傳：去掉程式碼框、首尾引號與多餘空白；空內容回傳空字串（呼叫端視為失敗）。 */
export function cleanCopywriteOutput(raw: string): string {
  let text = (raw ?? "").trim();
  const fenced = /^```[a-zA-Z]*\n([\s\S]*?)\n?```$/.exec(text);
  if (fenced) text = fenced[1].trim();
  if (
    text.length >= 2 &&
    ((text.startsWith("「") && text.endsWith("」")) || (text.startsWith('"') && text.endsWith('"')))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

/** 文案路由守衛（純函式）：功能未開或模型未設定時回傳 503 訊息，否則 null。 */
export function copywriteGuard(settings: {
  enabled: boolean;
  pricePoints: number;
  model: string;
}): { status: number; error: string } | null {
  if (!settings.enabled) return { status: 503, error: "AI 文案產生功能目前暫停開放，請稍後再試" };
  if (!settings.model || !settings.model.trim()) {
    return { status: 503, error: "AI 文案模型尚未設定，請聯繫管理員" };
  }
  return null;
}
