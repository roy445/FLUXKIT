// PDF 工具批次 8（2026-12-15）純函式：PDF 表格擷取的座標分群、
// CSV 組裝、掃描 PDF 可搜尋化的 OCR 文字定位換算。
// 不 import 瀏覽器 API，Node 測試可直接驗證；瀏覽器端引擎在
// src/lib/engine/pdf-tools.ts。

/** 表格擷取一次最多分析的頁數（超過只分析前 N 頁並明講）。 */
export const PDF_TABLE_MAX_PAGES = 100;
/** 掃描 PDF 變可搜尋一次最多處理的頁數（OCR 慢，上限先講清楚）。 */
export const PDF_SEARCHABLE_MAX_PAGES = 20;

/** pdf.js 文字項目換算後的座標：PDF 點（pt），y 為基線、原點在左下。 */
export interface PositionedText {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedTable {
  /** 1 起算的頁碼 */
  page: number;
  rows: string[][];
  colCount: number;
}

interface Segment {
  x: number;
  endX: number;
  text: string;
}

const CJK_RE = /[㐀-䶿一-鿿豈-﫿]/;

function joinParts(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  // 中文之間不加空白；英文單字之間補一個空白。
  if (CJK_RE.test(a.slice(-1)) || CJK_RE.test(b.slice(0, 1))) return a + b;
  return `${a} ${b}`;
}

/** 依基線 y 把文字項目分行（容差依字高）。回傳由上而下的行。 */
export function clusterRows(items: PositionedText[]): PositionedText[][] {
  const clean = items.filter((i) => i.str.trim().length > 0);
  if (clean.length === 0) return [];
  const sorted = [...clean].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: PositionedText[][] = [];
  for (const item of sorted) {
    const tol = Math.max(2, item.height * 0.45);
    const row = rows.find((r) => Math.abs(r[0].y - item.y) <= tol);
    if (row) row.push(item);
    else rows.push([item]);
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x);
  return rows;
}

/**
 * 一行之內把靠得很近的文字項目合併成儲存格片段：
 * 間距小於約半個字寬視為同一格（例如被拆開的單字），
 * 明顯的欄位間隔則切開。
 */
export function rowSegments(row: PositionedText[]): Segment[] {
  const segs: Segment[] = [];
  for (const item of row) {
    const last = segs[segs.length - 1];
    const gap = last ? item.x - last.endX : Infinity;
    const mergeGap = Math.max(3, item.height * 0.55);
    if (last && gap <= mergeGap) {
      last.text = joinParts(last.text, item.str.trim());
      last.endX = Math.max(last.endX, item.x + item.width);
    } else {
      segs.push({ x: item.x, endX: item.x + item.width, text: item.str.trim() });
    }
  }
  return segs.filter((s) => s.text.length > 0);
}

/**
 * 在一頁的定位文字中偵測表格：連續多行、每行至少兩個片段，
 * 且片段的左緣（或右緣，數字靠右對齊時）跨行對齊成欄位。
 * 內文段落通常一行只有一個片段，不會被誤判；兩欄排版的文章
 * 理論上仍可能被看成表格，所以介面會先預覽、確認後才扣點下載。
 */
export function detectTablesOnPage(items: PositionedText[], page: number): DetectedTable[] {
  const rows = clusterRows(items).map(rowSegments);
  const tables: DetectedTable[] = [];
  let group: { segs: Segment[]; rowIdx: number }[] = [];

  const flush = () => {
    if (group.length >= 2) {
      const table = buildTable(group, page);
      if (table) tables.push(table);
    }
    group = [];
  };

  rows.forEach((segs, rowIdx) => {
    if (segs.length >= 2) group.push({ segs, rowIdx });
    else flush();
  });
  flush();
  return tables;
}

function buildTable(
  group: { segs: Segment[]; rowIdx: number }[],
  page: number,
): DetectedTable | null {
  // 欄位 = 跨行 x 區間互相重疊的片段群：左對齊、右對齊（數字欄）、
  // 置中都成立。相鄰欄的儲存格之間有間隔、不會重疊；真的跨欄的
  // 合併儲存格會把兩欄併在一起——這是已知限制，介面會先預覽。
  interface ColSeg { seg: Segment; rowIdx: number }
  const all: ColSeg[] = group.flatMap(({ segs, rowIdx }) =>
    segs.map((seg) => ({ seg, rowIdx })),
  );
  const parent = all.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (all[i].rowIdx === all[j].rowIdx) continue;
      const overlap =
        Math.min(all[i].seg.endX, all[j].seg.endX) -
        Math.max(all[i].seg.x, all[j].seg.x);
      if (overlap >= 3) parent[find(i)] = find(j);
    }
  }
  const clusters = new Map<number, ColSeg[]>();
  all.forEach((cs, i) => {
    const root = find(i);
    clusters.set(root, [...(clusters.get(root) ?? []), cs]);
  });
  // 只保留至少出現在兩行的欄位，依最左 x 排序。
  const columns = [...clusters.values()]
    .filter((cs) => new Set(cs.map((c) => c.rowIdx)).size >= 2)
    .sort(
      (a, b) =>
        Math.min(...a.map((c) => c.seg.x)) - Math.min(...b.map((c) => c.seg.x)),
    );
  if (columns.length < 2) return null;
  const colOfSeg = new Map<Segment, number>();
  columns.forEach((cs, i) => cs.forEach((c) => colOfSeg.set(c.seg, i)));

  const outRows: string[][] = [];
  for (const { segs } of group) {
    const cells = new Array<string>(columns.length).fill("");
    let filled = 0;
    for (const seg of segs) {
      const c = colOfSeg.get(seg);
      if (c === undefined) continue;
      if (!cells[c]) filled++;
      cells[c] = joinParts(cells[c], seg.text);
    }
    // 至少兩格有內容才算表格的一列（標題列之類的單格行不收）。
    if (filled >= 2) outRows.push(cells);
  }
  if (outRows.length < 2) return null;
  // 兩列的表格要求至少三欄，避免把兩行對齊的內文誤判成表格。
  if (outRows.length === 2 && columns.length < 3) return null;
  return { page, rows: outRows, colCount: columns.length };
}

/** 全部頁面的表格偵測（itemsByPage[i] 為第 i+1 頁）。 */
export function detectTables(itemsByPage: PositionedText[][]): DetectedTable[] {
  return itemsByPage.flatMap((items, i) => detectTablesOnPage(items, i + 1));
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * 表格轉 CSV：單一表格直接輸出；多個表格以「第 X 頁 表格 Y」標題列
 * 與空白列分隔（介面會先講清楚）。開頭加 BOM 讓 Excel 正確顯示中文。
 */
export function tablesToCsv(tables: DetectedTable[]): string {
  const lines: string[] = [];
  tables.forEach((t, i) => {
    if (tables.length > 1) {
      if (i > 0) lines.push("");
      lines.push(csvCell(`第 ${t.page} 頁 表格 ${i + 1}`));
    }
    for (const row of t.rows) lines.push(row.map(csvCell).join(","));
  });
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** OCR 辨識出的單字（像素座標，原點左上，來自渲染倍率 scale 的畫布）。 */
export interface OcrWord {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 清理 OCR 文字：去掉控制字元與前後空白；空字串回傳 ""。 */
export function sanitizeOcrText(text: string): string {
  return text.replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

/** 信心太低或文字為空的辨識結果不寫進文字層，避免塞垃圾字。 */
export function usableOcrWords(words: OcrWord[]): OcrWord[] {
  return words
    .map((w) => ({ ...w, text: sanitizeOcrText(w.text) }))
    .filter(
      (w) =>
        w.text.length > 0 &&
        w.confidence >= 25 &&
        w.x1 > w.x0 &&
        w.y1 > w.y0,
    );
}

export interface TextPlacement {
  text: string;
  /** PDF 座標（pt，原點左下） */
  x: number;
  y: number;
  size: number;
  /** 目標寬度（pt），引擎會把字級縮到不超過此寬 */
  maxWidth: number;
}

/**
 * 把 OCR 像素框換算成 PDF 文字層位置：x 除以渲染倍率，
 * y 由左上原點翻成左下原點，字級用框高。
 */
export function ocrWordPlacement(
  word: OcrWord,
  scale: number,
  pageHeightPts: number,
): TextPlacement {
  const heightPts = (word.y1 - word.y0) / scale;
  return {
    text: word.text,
    x: word.x0 / scale,
    y: pageHeightPts - word.y1 / scale,
    size: Math.max(4, heightPts),
    maxWidth: Math.max(4, (word.x1 - word.x0) / scale),
  };
}
