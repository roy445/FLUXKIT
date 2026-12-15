// 文字 AI 工具的用量計價（純邏輯，無 DB、無 React，前後端共用同一份公式）。
//
// 計價方式（Wei 2026-12-15 指示「依照消耗的 token 越多越貴」；
// 費率數字只在後台 /admin/features 第 44 區調整，使用者介面只顯示點數，
// 不顯示 token 字眼或費率——見下方 user-facing 標籤函式）：
//   點數 = clamp(ceil(總 token / 1000 * 每千 token 點數), 最低點數, 單次上限)
// 預設：每 1000 token 10 點、最低 10 點、單次上限 150 點。
// 會員日／生日特惠與全站活動折扣在算出此價之後照常套用（見 token-billing-server）。

export interface TokenPricingSettings {
  /** 每 1000 token 收多少點（可小數，管理員在後台調整） */
  ratePer1000Tokens: number;
  /** 單次最低點數 */
  minPoints: number;
  /** 單次上限點數 */
  capPoints: number;
}

export const DEFAULT_TOKEN_PRICING: TokenPricingSettings = {
  ratePer1000Tokens: 10,
  minPoints: 10,
  capPoints: 150,
};

/**
 * 把後台存的值整理成安全設定：非數字退回預設、負數夾到 0、
 * 上限小於最低時以上限為準拉齊（避免 clamp 區間倒置）。
 * 費率上限 1000 點/千 token、點數上限 100000，防手滑填出天文數字。
 */
export function sanitizeTokenPricing(raw: unknown): TokenPricingSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const ratePer1000Tokens = Math.min(1000, Math.max(0, num(r.ratePer1000Tokens, DEFAULT_TOKEN_PRICING.ratePer1000Tokens)));
  const minPoints = Math.min(100000, Math.max(0, Math.floor(num(r.minPoints, DEFAULT_TOKEN_PRICING.minPoints))));
  const capPoints = Math.max(minPoints, Math.min(100000, Math.floor(num(r.capPoints, DEFAULT_TOKEN_PRICING.capPoints))));
  return { ratePer1000Tokens, minPoints, capPoints };
}

/** 用量 → 點數：ceil 進位後夾在 [minPoints, capPoints]；用量為 0 或異常時收最低點數（永不收 0、永不超上限）。 */
export function tokenPricePoints(totalTokens: number, settings: TokenPricingSettings): number {
  const s = sanitizeTokenPricing(settings);
  const tokens = Number.isFinite(totalTokens) ? Math.max(0, totalTokens) : 0;
  const raw = Math.ceil((tokens / 1000) * s.ratePer1000Tokens);
  return Math.min(s.capPoints, Math.max(s.minPoints, raw));
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** true = 上游回應沒有 usage，用字元估算法推算（後台可見，使用者介面不顯示） */
  estimated: boolean;
}

function nonNegInt(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

/**
 * 從 chat/completions 回應取出 usage（prompt_tokens / completion_tokens /
 * total_tokens）。total 缺漏時以 prompt+completion 補；三者都缺或全為 0
 * 時回 null，呼叫端改用字元估算（絕不當作 0 用量免費）。
 */
export function parseTokenUsage(data: unknown): TokenUsage | null {
  const usage = (data as Record<string, unknown> | null)?.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== "object") return null;
  const prompt = nonNegInt(usage.prompt_tokens);
  const completion = nonNegInt(usage.completion_tokens);
  const total = nonNegInt(usage.total_tokens);
  const totalTokens = total ?? (prompt !== null || completion !== null ? (prompt ?? 0) + (completion ?? 0) : null);
  if (totalTokens === null || totalTokens <= 0) return null;
  return {
    promptTokens: prompt ?? Math.max(0, totalTokens - (completion ?? 0)),
    completionTokens: completion ?? Math.max(0, totalTokens - (prompt ?? 0)),
    totalTokens,
    estimated: false,
  };
}

/** 多段呼叫（字幕檔分段翻譯）的用量加總；任一段為估算值，整體標記 estimated。 */
export function sumTokenUsage(list: TokenUsage[]): TokenUsage {
  return list.reduce<TokenUsage>(
    (acc, u) => ({
      promptTokens: acc.promptTokens + u.promptTokens,
      completionTokens: acc.completionTokens + u.completionTokens,
      totalTokens: acc.totalTokens + u.totalTokens,
      estimated: acc.estimated || u.estimated,
    }),
    { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimated: false },
  );
}

/**
 * 字元估算公式（上游沒回 usage 時的備援，也用於執行前預估）：
 * 非 ASCII 字元（中文等）約 1 字元 = 1 token；ASCII 字元約 4 字元 = 1 token。
 *   estimateTextTokens(text) = ceil(非ASCII字元數 + ASCII字元數 / 4)
 * 這是保守估算（中文實際常低於 1 token/字），只在拿不到真實 usage 時用，
 * 且最終點數仍受 min/cap 夾限，不會免費、也不會爆上限。
 */
export function estimateTextTokens(text: string): number {
  let nonAscii = 0;
  let ascii = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 128) ascii++;
    else nonAscii++;
  }
  return Math.ceil(nonAscii + ascii / 4);
}

/** 沒有真實 usage 時，以輸入/輸出文字估算用量（estimated=true，後台可分辨）。 */
export function fallbackTokenUsage(inputText: string, outputText: string): TokenUsage {
  const promptTokens = estimateTextTokens(inputText);
  const completionTokens = estimateTextTokens(outputText);
  return {
    promptTokens,
    completionTokens,
    totalTokens: Math.max(1, promptTokens + completionTokens),
    estimated: true,
  };
}

/** 有真實 usage 用真實值，否則字元估算。 */
export function resolveTokenUsage(
  usage: TokenUsage | null | undefined,
  inputText: string,
  outputText: string,
): TokenUsage {
  return usage ?? fallbackTokenUsage(inputText, outputText);
}

/** 系統提示詞等固定開銷的預估 token（執行前預估用；結算以真實 usage 為準）。 */
export const PROMPT_OVERHEAD_TOKENS = 200;

/**
 * 執行前預估用量：輸入文字估算 + 預期輸出估算 + 固定開銷。
 * expectedOutputChars 未給時假設輸出與輸入等長（翻譯類）；
 * 文案產生依所選長度傳入目標字數。
 */
export function estimateRunTokens(inputText: string, expectedOutputChars?: number): number {
  const inputTokens = estimateTextTokens(inputText);
  const outputTokens =
    expectedOutputChars === undefined
      ? inputTokens
      : estimateTextTokens("字".repeat(Math.max(0, Math.floor(expectedOutputChars))));
  return PROMPT_OVERHEAD_TOKENS + inputTokens + outputTokens;
}

/**
 * AI OCR 執行前預估用量：圖片用量取決於解析度與文字量，執行前無法得知，
 * 以檔案大小粗估並夾在合理區間（預估點數即執行前預扣額；
 * 結算以真實 usage 為準，多退少補、餘額不足的差額免除）。
 * 檔案大小與圖片用量只有弱相關（小圖也可能滿版文字），此估算僅求
 * 數量級正確，不刻意拉高下限擋住低餘額使用者。
 */
export function estimateOcrTokens(imageBytes: number): number {
  const bySize = Math.floor(Math.max(0, imageBytes) / 1024);
  return Math.min(6000, Math.max(1200, bySize));
}

/** 字幕逐句編號（「12. 」）在輸入與輸出各占的預估 token（每句）。 */
export const SUBTITLE_LINE_OVERHEAD_TOKENS = 4;
/** 字幕檔分段翻譯每段句數上限（與 subtitle-translate 的 chunkCues 一致）。 */
export const SUBTITLE_ESTIMATE_CHUNK_CUES = 100;
/** 字幕檔分段翻譯每段字數上限（與 subtitle-translate 的 chunkCues 一致）。 */
export const SUBTITLE_ESTIMATE_CHUNK_CHARS = 6000;

/**
 * 字幕翻譯執行前預估用量（字幕翻譯／字幕檔翻譯共用）：
 * 基礎估算（輸入+等長輸出+固定開銷）之外，再加上逐句編號開銷
 * （每句輸入與輸出各有編號，句數多、句子短時這塊不可忽略，
 * 只算文字會系統性低估）；字幕檔分段翻譯（chunked）每多一段
 * 就多一次系統提示詞開銷，一併計入。
 * text 為各句以 "\n" 連接的字串——預估端點與執行路由傳入同一份
 * 字串、走同一函式，顯示的預估點數即執行前預扣額，不會兩邊不一致。
 */
export function estimateSubtitleTokens(text: string, chunked: boolean): number {
  const lines = text === "" ? 0 : text.split("\n").length;
  let tokens = estimateRunTokens(text) + lines * SUBTITLE_LINE_OVERHEAD_TOKENS;
  if (chunked && lines > 0) {
    const chunks = Math.max(
      Math.ceil(lines / SUBTITLE_ESTIMATE_CHUNK_CUES),
      Math.ceil(text.length / SUBTITLE_ESTIMATE_CHUNK_CHARS),
    );
    tokens += (chunks - 1) * PROMPT_OVERHEAD_TOKENS;
  }
  return tokens;
}

export interface TokenSettlementPlan {
  /** 退回預扣額的點數（實際價低於預估時） */
  refundPoints: number;
  /** 結算時額外補扣的點數（以預扣後剩餘餘額為上限） */
  extraChargePoints: number;
  /** 應收但因餘額不足免除的點數（只記錄在後台，使用者帳本不顯示） */
  shortfallPoints: number;
  /** 使用者實際被扣的總點數 */
  finalPoints: number;
  /** 結算後餘額（永不為負） */
  balanceAfter: number;
}

/**
 * 用量計價結算規劃（純邏輯）：執行前預扣預估點數 E，成功後以實際價 A 結算。
 * A ≤ E 退回差額；A > E 補扣 min(A−E, 剩餘餘額)，補不滿的差額免除，
 * 餘額永不扣成負數。伺服器端結算以原子扣點的實際結果為準（並行扣點
 * 可能讓可補扣額更少），此函式供測試與金額推演共用同一套規則。
 */
export function planTokenSettlement(input: {
  estimatedPoints: number;
  duePoints: number;
  balanceAfterReserve: number;
}): TokenSettlementPlan {
  const estimated = Math.max(0, Math.floor(input.estimatedPoints));
  const due = Math.max(0, Math.floor(input.duePoints));
  const balance = Math.max(0, Math.floor(input.balanceAfterReserve));
  const refundPoints = Math.max(0, estimated - due);
  const extraDue = Math.max(0, due - estimated);
  const extraChargePoints = Math.min(extraDue, balance);
  const shortfallPoints = extraDue - extraChargePoints;
  return {
    refundPoints,
    extraChargePoints,
    shortfallPoints,
    finalPoints: estimated - refundPoints + extraChargePoints,
    balanceAfter: balance + refundPoints - extraChargePoints,
  };
}

// ---- 使用者介面文案（只顯示點數，不出現 token 字眼或費率；Wei 2026-12-15 指示）----

/** 工具列表的價格標籤：以最低點數為「起」價，誠實且不寫死舊固定價。 */
export function tokenPricingListLabel(settings: TokenPricingSettings): string {
  return `${sanitizeTokenPricing(settings).minPoints} 點起`;
}

/** 執行前的預估說明（點數已套用活動/會員折扣時由呼叫端傳入折後數字）。 */
export function tokenPricingEstimateLabel(estimatedPoints: number): string {
  return `預估約 ${estimatedPoints} 點，依實際用量計算`;
}
