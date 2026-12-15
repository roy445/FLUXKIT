// 快速搜尋（Ctrl+K）：100 個工具的模糊比對，純函式、不用資料庫。
// 比對欄位：工具名稱、分類標籤、工具 id（英文關鍵字，例如 upscale、pdf）。
// 中文直接用子字串／子序列比對，不做拼音轉換（不支援拼音搜尋）。
import { TOOLS, CATEGORY_LABEL, type ToolDef } from "./tools";

export interface ScoredTool {
  tool: ToolDef;
  score: number;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

/** 單一 token 對一段文字的比對分數；0 = 不符合。 */
export function matchTokenScore(token: string, text: string): number {
  const t = norm(token);
  const h = norm(text);
  if (!t || !h) return 0;
  if (h === t) return 100;
  if (h.startsWith(t)) return 90;
  const idx = h.indexOf(t);
  // 子字串：越前面出現分數越高。
  if (idx >= 0) return 70 - Math.min(idx, 20);
  // 子序列模糊比對：token 的字元依序出現在文字裡（例如「圖壓」對上「圖片壓縮」、
  // 「upscle」對上「upscale」）；跨度越小分數越高。
  let ti = 0;
  let first = -1;
  let last = -1;
  for (let i = 0; i < h.length && ti < t.length; i++) {
    if (h[i] === t[ti]) {
      if (first < 0) first = i;
      last = i;
      ti++;
    }
  }
  if (ti === t.length) {
    const span = last - first + 1;
    return 40 + Math.max(0, 20 - span);
  }
  return 0;
}

function scoreTool(query: string, tool: ToolDef): number {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;
  const haystacks = [tool.name, CATEGORY_LABEL[tool.category], tool.id];
  let total = 0;
  for (const token of tokens) {
    // 每個 token 都必須在任一欄位命中，否則整個工具不符合。
    const best = Math.max(...haystacks.map((h) => matchTokenScore(token, h)));
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/**
 * 依查詢回傳符合的工具（分數高到低，同分維持 TOOLS 登錄順序）。
 * 空查詢回傳全部工具（選單預設顯示前幾項）。
 */
export function searchTools(query: string, tools: ToolDef[] = TOOLS): ToolDef[] {
  const q = norm(query);
  if (!q) return [...tools];
  return tools
    .map((tool, index) => ({ tool, score: scoreTool(q, tool), index }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((r) => r.tool);
}

/** 測試與除錯用：回傳含分數的結果。 */
export function searchToolsScored(query: string, tools: ToolDef[] = TOOLS): ScoredTool[] {
  const q = norm(query);
  if (!q) return tools.map((tool) => ({ tool, score: 0 }));
  return tools
    .map((tool, index) => ({ tool, score: scoreTool(q, tool), index }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ tool, score }) => ({ tool, score }));
}
