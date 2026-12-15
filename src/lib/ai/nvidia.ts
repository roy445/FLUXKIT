// 真實 AI 運算：NVIDIA 託管 API（build.nvidia.com）伺服器端客戶端
//
// 僅供伺服器端使用（API route / server action），絕對不要在瀏覽器端 import。
// API 金鑰只讀環境變數 NVIDIA_API_KEY，永遠不會傳給瀏覽器、不寫入 log、不進 git。
//
// 模型（2026-12-15 緊急更換；舊模型已下架，實測回應如下）：
// - black-forest-labs/flux.1-kontext-dev / flux.1-schnell / flux.1-dev：
//   2026-12-06 end of life，託管端點回 410 Gone（2026-12-15 實測），禁用。
// - qwen/qwen-image-edit：託管端點不存在（404），禁用。
// - nvidia/nemotron-ocr-v1：不在 integrate /v1/models 清單，禁用。
// 現用：
// - black-forest-labs/flux.2-klein-4b：圖片生成＋圖片編輯（同一端點，
//   mode 欄位區分；build.nvidia.com API Reference 記載的 schema）。
// - nvidia/nemotron-3.5-super-vl-120b-a12b：視覺語言模型做 AI OCR
//   （OpenAI 相容 chat completions + image_url data URI，官方範例形狀）。
//
// 注意：NVIDIA 託管 API 上沒有 Real-ESRGAN、LaMa、RMBG 這類模型，本專案
// 不宣稱使用它們。FLUX.2 Klein 是「生成式編輯」，不是真正的超解析度。
//
// 字幕翻譯用的文字模型：nvidia/nemotron-3.5-bolt-e4b（chat completions）。
// 2026-12-06 直接查 live /v1/models 清單確認它在列（同一份清單已無
// nvidia/nemotron-ocr-v1 與 meta/llama-3.1-8b-instruct，兩者絕不能用）。
// 模型 ID 由管理員在功能設定填入，本檔案不寫死翻譯模型。

export type NvidiaModelId =
  | "black-forest-labs/flux.2-klein-4b"
  | "nvidia/nemotron-3.5-super-vl-120b-a12b";

export const NVIDIA_MODELS: Record<NvidiaModelId, { label: string; kind: "image-edit" | "text-to-image" | "ocr"; endpoint: string }> = {
  "black-forest-labs/flux.2-klein-4b": {
    label: "FLUX.2 Klein 4B（圖片生成＋生成式編輯）",
    kind: "image-edit",
    endpoint: "/v1/genai/black-forest-labs/flux.2-klein-4b",
  },
  "nvidia/nemotron-3.5-super-vl-120b-a12b": {
    label: "Nemotron 3.5 Super VL（AI 文字辨識）",
    kind: "ocr",
    endpoint: "/v1/chat/completions",
  },
};

export class AiError extends Error {
  code: "KEY_MISSING" | "KEY_INVALID" | "RATE_LIMITED" | "BAD_INPUT" | "UPSTREAM" | "TIMEOUT" | "UNKNOWN";
  status: number;
  retryable: boolean;
  constructor(code: AiError["code"], message: string, status = 500, retryable = false) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

import { aiMaxRetriesForPlan, AI_PRIORITY_SLOT_RESERVE } from "../membership";
import { parseTranslationResponse } from "../translation";
import { parseTokenUsage, type TokenUsage } from "../token-pricing";

function aiBaseUrl(): string {
  return (process.env.NVIDIA_API_BASE_URL ?? "https://ai.api.nvidia.com").replace(/\/$/, "");
}

function integrateBaseUrl(): string {
  return (process.env.NVIDIA_INTEGRATE_BASE_URL ?? "https://integrate.api.nvidia.com").replace(/\/$/, "");
}

/** 金鑰是否已設定（只回傳布林值，金鑰本身絕不外洩）。 */
export function isNvidiaConfigured(): boolean {
  return Boolean(process.env.NVIDIA_API_KEY && process.env.NVIDIA_API_KEY.trim().length > 0);
}

function apiKey(): string {
  const key = process.env.NVIDIA_API_KEY?.trim();
  if (!key) throw new AiError("KEY_MISSING", "尚未設定 AI 服務金鑰，請管理員於 Render 環境變數設定後再試", 503);
  return key;
}

// ---- 伺服器端速率限制：免費方案約 40 RPM，保守以 30 RPM 為上限 ----
// 單機記憶體桶（與 ratelimit.ts 相同假設：單機部署；多機請改用 Redis）。
const GLOBAL_BUCKET = { count: 0, resetAt: 0 };

export function aiRateLimitPerMin(): number {
  const v = Number(process.env.NVIDIA_RATE_LIMIT_PER_MIN ?? 30);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 30;
}

/** 測試用：重置全域速率桶（正式程式碼不呼叫）。 */
export function __testResetAiRateLimit() {
  GLOBAL_BUCKET.count = 0;
  GLOBAL_BUCKET.resetAt = 0;
}

/**
 * 全域速率桶（30 RPM）取位。
 * AI 優先處理（誠實範圍）：桶子滿了之後，ULTIMATE 還能用專屬的溢出額度
 * （AI_PRIORITY_SLOT_RESERVE），其他方案在桶滿時直接被拒——這就是
 * 「ULTIMATE AI 優先」實際發生的地方：人多的時候 ULTIMATE 的 AI 請求
 * 更容易排進去。瀏覽器端工具沒有排隊，優先與它們無關。
 */
function takeGlobalSlot(planSlug?: string): boolean {
  const now = Date.now();
  const limit = aiRateLimitPerMin();
  if (GLOBAL_BUCKET.resetAt < now) {
    GLOBAL_BUCKET.count = 1;
    GLOBAL_BUCKET.resetAt = now + 60_000;
    return true;
  }
  if (GLOBAL_BUCKET.count >= limit) {
    // 溢出額度：只有 ULTIMATE 能用
    if (planSlug === "ultimate" && GLOBAL_BUCKET.count < limit + AI_PRIORITY_SLOT_RESERVE) {
      GLOBAL_BUCKET.count++;
      return true;
    }
    return false;
  }
  GLOBAL_BUCKET.count++;
  return true;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** 4xx 上游錯誤轉為白話訊息（不含原始 JSON，避免把 API 細節丟給使用者）。 */
function humanClientError(status: number): string {
  switch (status) {
    case 400:
      return "AI 服務拒絕請求：請檢查提示詞或圖片內容後再試";
    case 404:
      // 模型／端點不存在（多半是已下架或改名），不是使用者輸入的問題。
      return "AI 服務找不到對應功能（可能已下架），請聯繫管理員";
    case 410:
      // Gone：上游已正式下架此模型（2026-12-06 FLUX.1 系列即如此）。
      // 絕不能叫使用者檢查輸入——輸入沒有錯，是功能被拿掉了。
      return "AI 服務已下架此功能，請聯繫管理員";
    case 422:
      return "AI 服務拒絕請求：輸入內容格式不符，請檢查提示詞或圖片後再試";
    default:
      return `AI 服務拒絕請求（${status}）：請檢查輸入內容後再試`;
  }
}

interface NvidiaCallOptions {
  timeoutMs?: number;
  maxRetries?: number;
  /** 呼叫者的方案：決定速率桶溢出額度（只有 ULTIMATE 能用）。 */
  planSlug?: string;
}

/**
 * 呼叫 NVIDIA 託管 API（帶超時、429/503 重試、伺服器端速率限制）。
 * 429 會依 Retry-After 或指數退避重試；重試耗盡後拋 AiError(RATE_LIMITED)。
 */
async function callNvidia(url: string, body: unknown, opts: NvidiaCallOptions = {}): Promise<unknown> {
  const key = apiKey();
  const timeoutMs = opts.timeoutMs ?? 150_000;
  const maxRetries = opts.maxRetries ?? 3;

  if (!takeGlobalSlot(opts.planSlug)) {
    throw new AiError("RATE_LIMITED", "AI 服務目前請求過多（已達伺服器端速率上限），請稍後再試", 429);
  }

  let lastError: AiError | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      clearTimeout(timer);

      if (res.status === 401 || res.status === 403) {
        throw new AiError("KEY_INVALID", "AI 服務金鑰無效或無權限，請管理員檢查 Render 環境變數設定", 401);
      }
      if (res.status === 429 || res.status === 503) {
        const retryAfter = Number(res.headers.get("retry-after") ?? 0);
        const waitMs = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
        lastError = new AiError("RATE_LIMITED", "AI 服務速率受限，請稍後再試", 429, true);
        if (attempt < maxRetries) {
          await sleep(Math.min(waitMs, 30_000));
          continue;
        }
        throw lastError;
      }
      if (!res.ok) {
        // 4xx 上游回應可能包含原始 JSON 錯誤（如 FastAPI detail 陣列），
        // 絕不原樣顯示給使用者，只給白話訊息。
        if (res.status >= 400 && res.status < 500) {
          throw new AiError("BAD_INPUT", humanClientError(res.status), res.status);
        }
        throw new AiError("UPSTREAM", `AI 服務異常（${res.status}），請稍後再試`, 502, true);
      }
      return (await res.json()) as unknown;
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof AiError) {
        if (e.code === "RATE_LIMITED" && attempt < maxRetries) continue;
        throw e;
      }
      if (e instanceof DOMException && e.name === "AbortError") {
        throw new AiError("TIMEOUT", "AI 服務回應逾時，請稍後再試（圖片較大時生成需要較久）", 504, true);
      }
      lastError = new AiError("UPSTREAM", `無法連線至 AI 服務：${e instanceof Error ? e.message : "未知錯誤"}`, 502, true);
      if (attempt < maxRetries) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      throw lastError;
    }
  }
  throw lastError ?? new AiError("UNKNOWN", "AI 呼叫失敗", 500);
}

/** 從 NVIDIA 圖像生成回應中取出 base64 圖片（相容 artifacts / data 兩種形狀）。 */
function extractImageBase64(data: unknown): { base64: string; mime: string } {
  const d = data as Record<string, unknown>;
  const artifacts = d?.artifacts as Array<Record<string, unknown>> | undefined;
  let base64: string | null = null;
  if (Array.isArray(artifacts) && typeof artifacts[0]?.base64 === "string") {
    // 官方 schema：artifacts[].finishReason 為 SUCCESS / ERROR / CONTENT_FILTERED。
    // 被過濾或失敗時即使帶了 base64 也不是可用結果，必須拋錯讓呼叫端退款，
    // 不能把過濾圖當成功結果扣點。
    const finish = artifacts[0]?.finishReason;
    if (typeof finish === "string" && finish !== "SUCCESS") {
      throw new AiError(
        "UPSTREAM",
        finish === "CONTENT_FILTERED"
          ? "AI 服務未生成圖片（內容可能被安全過濾），請調整描述或圖片後再試"
          : "AI 服務未生成圖片，請稍後再試",
        502
      );
    }
    base64 = artifacts[0].base64 as string;
  } else {
    const arr = d?.data as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(arr) && typeof arr[0]?.b64_json === "string") {
      base64 = arr[0].b64_json as string;
    } else if (typeof d?.image === "string") {
      base64 = d.image as string;
    }
  }
  if (!base64) throw new AiError("UPSTREAM", "AI 服務回應格式異常（未收到圖片）", 502);
  // FLUX.2 Klein 官方文件記載回傳 JPEG（base64 以 /9j/ 開頭）；舊模型回 PNG。
  // 以 magic bytes 判定實際格式，副檔名與 mime 都跟著真實內容走。
  const mime = base64.startsWith("/9j/") ? "image/jpeg" : "image/png";
  return { base64, mime };
}

export interface AiImageResult {
  base64: string;
  mime: string;
  latencyMs: number;
}

/**
 * FLUX.2 Klein 圖片編輯：輸入圖片 base64 + 提示詞，回傳生成圖片。
 * 用途：AI 修復（遮罩區域重繪）、AI 增強（生成式細節強化）、AI 輔助去背等。
 * 請求形狀依 build.nvidia.com flux.2-klein-4b API Reference 與 NIM 文件：
 * mode="Image Editing"（選此模式時 image 必填）、image 為 data URI 陣列
 * （NIM 範例："image": ["data:image/jpeg;base64,..."]）。
 * 不送 width/height/steps/cfg_scale：文件記載託管端點僅支援 1024 與
 * steps<=4、cfg_scale=0，省略即用預設，避免嚴格驗證 422。
 * 注意：官方文件對託管 Preview API 的 image 欄位另有 example_id 預置圖
 * 說明，任意使用者圖片是否被託管端點接受需上線後實測（沙箱無金鑰）。
 */
export async function editImageWithAi(opts: {
  model: Extract<NvidiaModelId, "black-forest-labs/flux.2-klein-4b">;
  imageBase64: string;
  imageMime?: string;
  prompt: string;
  /** 呼叫者的方案：ULTIMATE 在 AI 忙線時重試更多次＋速率桶溢出額度。 */
  planSlug?: string;
}): Promise<AiImageResult> {
  const start = Date.now();
  const meta = NVIDIA_MODELS[opts.model];
  const dataUrl = opts.imageBase64.startsWith("data:")
    ? opts.imageBase64
    : `data:${opts.imageMime ?? "image/png"};base64,${opts.imageBase64}`;
  const data = await callNvidia(`${aiBaseUrl()}${meta.endpoint}`, {
    mode: "Image Editing",
    prompt: opts.prompt,
    image: [dataUrl],
  }, { maxRetries: aiMaxRetriesForPlan(opts.planSlug ?? "free"), planSlug: opts.planSlug });
  const img = extractImageBase64(data);
  return { base64: img.base64, mime: img.mime, latencyMs: Date.now() - start };
}

/**
 * FLUX.2 Klein 文生圖：提示詞 → 圖片（mode 預設 Image Generation）。
 * 只送 prompt：託管端點採嚴格驗證（舊 Schnell 2026-12-03 實測多送欄位
 * 會被 422 extra_forbidden 拒絕），width/height/steps/cfg_scale 省略
 * 即用文件預設（1024x1024、steps 4、cfg_scale 0）。
 */
export async function generateImageWithAi(opts: {
  prompt: string;
  /** 呼叫者的方案：ULTIMATE 在 AI 忙線時重試更多次＋速率桶溢出額度。 */
  planSlug?: string;
}): Promise<AiImageResult> {
  const start = Date.now();
  const meta = NVIDIA_MODELS["black-forest-labs/flux.2-klein-4b"];
  const data = await callNvidia(
    `${aiBaseUrl()}${meta.endpoint}`,
    { prompt: opts.prompt },
    { timeoutMs: 180_000, maxRetries: aiMaxRetriesForPlan(opts.planSlug ?? "free"), planSlug: opts.planSlug }
  );
  const img = extractImageBase64(data);
  return { base64: img.base64, mime: img.mime, latencyMs: Date.now() - start };
}

/**
 * 連線測試專用模型：輕量聊天模型。選它的原因——
 * - 免費端點現存（/v1/models 有列出），回傳只有幾個 token，是最便宜的真實呼叫；
 * - 會驗證金鑰（錯誤金鑰回 403），不像 GET /v1/models 沒有金鑰也回 200。
 * 注意：舊 Nemotron OCR（nvidia/nemotron-ocr-v1）已不在免費端點的
 * /v1/models 清單中，呼叫會 404，所以不拿 OCR 當測試。
 */
const CONNECTION_TEST_MODEL = "nvidia/nemotron-3.5-bolt-e4b";

export interface AiConnectionTestResult {
  latencyMs: number;
  reply: string;
}

/**
 * 連線測試：用最輕量的聊天模型發一句極短請求，驗證金鑰有效且服務可達。
 * 不生成圖片、不扣點、不寫入 ai_usage、不記錄或回傳金鑰。
 */
export async function testNvidiaConnection(): Promise<AiConnectionTestResult> {
  const start = Date.now();
  const data = await callNvidia(
    `${integrateBaseUrl()}/v1/chat/completions`,
    {
      model: CONNECTION_TEST_MODEL,
      messages: [{ role: "user", content: "Say OK" }],
      max_tokens: 5,
      temperature: 0,
    },
    { timeoutMs: 30_000, maxRetries: 0 }
  );
  const d = data as Record<string, unknown>;
  const choices = d?.choices as Array<Record<string, unknown>> | undefined;
  const content = choices?.[0]?.message as Record<string, unknown> | undefined;
  const reply = typeof content?.content === "string" ? (content.content as string).trim() : "";
  if (!reply) throw new AiError("UPSTREAM", "連線測試未收到回應，請稍後再試", 502);
  return { latencyMs: Date.now() - start, reply };
}

export interface AiTranslationResult {
  texts: string[];
  latencyMs: number;
  /** 上游回報的用量；null = 回應沒有 usage，呼叫端以字元估算備援計價 */
  usage: TokenUsage | null;
}

/**
 * 字幕翻譯：文字模型 chat completions（integrate 端點）。
 * 模型 ID 由呼叫端傳入（來自管理員在功能設定填的值）；回傳經嚴格解析，
 * 句數不符或格式異常時拋錯，呼叫端不得扣點、不得回傳原文充數。
 */
export async function translateTextsWithAi(opts: {
  model: string;
  system: string;
  user: string;
  expectedCount: number;
  /** 呼叫者的方案：ULTIMATE 在 AI 忙線時重試更多次＋速率桶溢出額度。 */
  planSlug?: string;
}): Promise<AiTranslationResult> {
  const start = Date.now();
  const data = await callNvidia(
    `${integrateBaseUrl()}/v1/chat/completions`,
    {
      model: opts.model,
      messages: [
        { role: "system", content: opts.system },
        { role: "user", content: opts.user },
      ],
      max_tokens: 8192,
      temperature: 0.2,
    },
    { timeoutMs: 60_000, maxRetries: aiMaxRetriesForPlan(opts.planSlug ?? "free"), planSlug: opts.planSlug }
  );
  const d = data as Record<string, unknown>;
  const choices = d?.choices as Array<Record<string, unknown>> | undefined;
  const content = choices?.[0]?.message as Record<string, unknown> | undefined;
  const raw = typeof content?.content === "string" ? content.content : "";
  if (!raw.trim()) throw new AiError("UPSTREAM", "翻譯未收到回應，請稍後再試", 502);
  try {
    return { texts: parseTranslationResponse(raw, opts.expectedCount), latencyMs: Date.now() - start, usage: parseTokenUsage(data) };
  } catch (e) {
    if (e instanceof AiError) throw e;
    throw new AiError("UPSTREAM", e instanceof Error ? e.message : "翻譯回應格式異常，請再試一次", 502);
  }
}

export interface AiTextResult {
  text: string;
  latencyMs: number;
  /** 上游回報的用量；null = 回應沒有 usage，呼叫端以字元估算備援計價 */
  usage: TokenUsage | null;
}

/**
 * AI 文案產生：與字幕翻譯同一條文字模型路徑（integrate 端點 chat completions，
 * 模型 ID 由呼叫端傳入、來自管理員功能設定；預設為已驗證的文字模型）。
 * 回傳空內容時拋錯，呼叫端不得扣點、不得拿範本充數。
 */
export async function generateTextWithAi(opts: {
  model: string;
  system: string;
  user: string;
  /** 呼叫者的方案：ULTIMATE 在 AI 忙線時重試更多次＋速率桶溢出額度。 */
  planSlug?: string;
}): Promise<AiTextResult> {
  const start = Date.now();
  const data = await callNvidia(
    `${integrateBaseUrl()}/v1/chat/completions`,
    {
      model: opts.model,
      messages: [
        { role: "system", content: opts.system },
        { role: "user", content: opts.user },
      ],
      max_tokens: 2048,
      temperature: 0.8,
    },
    { timeoutMs: 60_000, maxRetries: aiMaxRetriesForPlan(opts.planSlug ?? "free"), planSlug: opts.planSlug }
  );
  const d = data as Record<string, unknown>;
  const choices = d?.choices as Array<Record<string, unknown>> | undefined;
  const content = choices?.[0]?.message as Record<string, unknown> | undefined;
  const raw = typeof content?.content === "string" ? content.content : "";
  if (!raw.trim()) throw new AiError("UPSTREAM", "AI 文案未收到回應，請稍後再試（沒有扣點）", 502);
  return { text: raw, latencyMs: Date.now() - start, usage: parseTokenUsage(data) };
}

export interface AiOcrResult {
  text: string;
  latencyMs: number;
  /** 上游回報的用量；null = 回應沒有 usage，呼叫端以字元估算備援計價 */
  usage: TokenUsage | null;
}

/**
 * AI OCR：圖片 → 文字。視覺語言模型（Nemotron 3.5 Super VL）走
 * OpenAI 相容 chat completions，圖片以 image_url data URI 傳入——
 * 與 build.nvidia.com 該模型官方範例（content 陣列：text + image_url）
 * 及 NIM 文件「Pass local media inline as a base64 data URL」一致。
 * max_tokens 拉高到 8192：此模型預設會思考，額度太小可能在輸出
 * 辨識文字前就被思考內容吃完。
 */
export async function ocrImageWithAi(opts: {
  imageBase64: string;
  imageMime?: string;
  prompt?: string;
  /** 呼叫者的方案：ULTIMATE 在 AI 忙線時重試更多次＋速率桶溢出額度。 */
  planSlug?: string;
}): Promise<AiOcrResult> {
  const start = Date.now();
  const dataUrl = opts.imageBase64.startsWith("data:")
    ? opts.imageBase64
    : `data:${opts.imageMime ?? "image/png"};base64,${opts.imageBase64}`;
  const data = await callNvidia(
    `${integrateBaseUrl()}${NVIDIA_MODELS["nvidia/nemotron-3.5-super-vl-120b-a12b"].endpoint}`,
    {
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: opts.prompt ?? "Transcribe all text visible in this image exactly, preserving line breaks. Do not add explanations." },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
      max_tokens: 8192,
      temperature: 0,
    },
    { timeoutMs: 120_000, maxRetries: aiMaxRetriesForPlan(opts.planSlug ?? "free"), planSlug: opts.planSlug }
  );
  const d = data as Record<string, unknown>;
  const choices = d?.choices as Array<Record<string, unknown>> | undefined;
  const content = choices?.[0]?.message as Record<string, unknown> | undefined;
  const text = typeof content?.content === "string" ? (content.content as string) : "";
  if (!text) throw new AiError("UPSTREAM", "AI 辨識未回傳文字", 502);
  return { text, latencyMs: Date.now() - start, usage: parseTokenUsage(data) };
}
