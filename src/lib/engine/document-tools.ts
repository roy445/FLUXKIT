// 文件工具批次 4（2026-12-15）引擎：PDF 加頁碼、Markdown 排版成 PDF。
// 全部在瀏覽器端執行（pdf-lib），檔案不上傳、不使用 AI。
// 中文一律走 cjk-font 引擎嵌入 Noto Sans TC（pdf-lib 內建字體沒有
// CJK 字形，「第 X 頁」與中文內文才不會變亂碼或拋編碼錯誤）；
// 字體下載失敗時明確拋錯，絕不輸出亂碼 PDF。
import {
  PDFDocument,
  StandardFonts,
  rgb,
  TextRenderingMode,
  setTextRenderingMode,
  setLineWidth,
  setStrokingRgbColor,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { marked, type Token, type Tokens } from "marked";
import { resolveTextFont, hasCjk } from "./cjk-font";
import {
  normalizePageNumOptions,
  pageNumberText,
  pageNumberXY,
  hexToRgb01,
  type PageNumOptions,
} from "@/lib/document-tools";

// ---------- PDF 加頁碼 ----------

/**
 * 在每一頁印上頁碼（可跳過首頁）。回傳新的 PDF bytes。
 * 加密或損壞的 PDF 會丟白話錯誤（呼叫端在扣點前執行，失敗不扣點）。
 */
export async function addPageNumbersToPdf(
  bytes: ArrayBuffer,
  rawOptions: Partial<PageNumOptions>,
): Promise<Uint8Array> {
  const opts = normalizePageNumOptions(rawOptions);
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch {
    throw new Error("這個 PDF 無法讀取（可能有密碼保護或檔案損壞），請換一個 PDF 再試，沒有扣點");
  }
  const pages = doc.getPages();
  if (pages.length === 0) throw new Error("這個 PDF 沒有任何頁面，沒有扣點");
  if (opts.skipFirstPage && pages.length === 1) {
    throw new Error("這份 PDF 只有 1 頁，跳過首頁後就沒有頁碼可加了。請取消「跳過首頁」，沒有扣點。");
  }
  // 依實際要印的文字決定字體：「第 X 頁」含中文 → 嵌入 CJK 字型；
  // 純數字格式用內建 Helvetica，免下載。
  const sample = pageNumberText(opts.skipFirstPage ? 1 : 0, pages.length, opts) ?? "1";
  const font = await resolveTextFont(doc, sample, false);
  const { r, g, b } = hexToRgb01(opts.colour);
  pages.forEach((page, i) => {
    const text = pageNumberText(i, pages.length, opts);
    if (!text) return;
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(text, opts.fontSize);
    const { x, y } = pageNumberXY(width, height, textWidth, opts);
    page.drawText(text, { x, y, size: opts.fontSize, font, color: rgb(r, g, b) });
  });
  return doc.save();
}

// ---------- Markdown → PDF（樣式排版） ----------

interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  link?: boolean;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BODY_SIZE = 11;
const BODY_LINE = 18.5;
const HEADING_SIZES = [26, 21, 17, 14.5, 13, 12];
const INK = rgb(0.12, 0.16, 0.22);
const MUTED = rgb(0.32, 0.38, 0.45);
const LINK = rgb(0.01, 0.52, 0.78);
const CODE_BG = rgb(0.95, 0.96, 0.98);
const RULE = rgb(0.82, 0.85, 0.89);

/** 把 marked 的 inline token 攤平成文字片段（粗體／斜體／行內程式碼／連結）。 */
function inlineRuns(tokens: Token[] | undefined, base: Partial<Run> = {}): Run[] {
  const runs: Run[] = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case "text": {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) runs.push(...inlineRuns(tt.tokens, base));
        else runs.push({ text: tt.text, ...base });
        break;
      }
      case "strong":
        runs.push(...inlineRuns((t as Tokens.Strong).tokens, { ...base, bold: true }));
        break;
      case "em":
        runs.push(...inlineRuns((t as Tokens.Em).tokens, { ...base, italic: true }));
        break;
      case "del":
        runs.push(...inlineRuns((t as Tokens.Del).tokens, base));
        break;
      case "codespan":
        runs.push({ text: (t as Tokens.Codespan).text, ...base, code: true });
        break;
      case "link": {
        const lt = t as Tokens.Link;
        runs.push(...inlineRuns(lt.tokens, { ...base, link: true }));
        break;
      }
      case "image": {
        // 誠實限制：PDF 不下載外部圖片，以替代文字標示位置。
        const it = t as Tokens.Image;
        runs.push({ text: `[圖片：${it.text || it.href}]`, ...base, italic: true });
        break;
      }
      case "br":
        runs.push({ text: "\n", ...base });
        break;
      case "html":
        break; // 原始 HTML 標籤不進 PDF（內容文字由其他 token 帶出）
      default: {
        const anyT = t as { text?: string; tokens?: Token[] };
        if (anyT.tokens?.length) runs.push(...inlineRuns(anyT.tokens, base));
        else if (typeof anyT.text === "string") runs.push({ text: anyT.text, ...base });
      }
    }
  }
  return runs;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  code: PDFFont;
  /** CJK 沒有粗體字型時，用填色＋描邊渲染模擬粗體（文字只畫一次，抽取不重複）。 */
  fakeBold: boolean;
}

function fontFor(fonts: Fonts, run: Run): PDFFont {
  if (run.code) return fonts.code;
  if (run.bold) return fonts.bold;
  if (run.italic) return fonts.italic;
  return fonts.regular;
}

/** 把文字切成可斷行單位：CJK 單字、英數詞、空白。 */
function atomsOf(text: string): string[] {
  // \u00A0（程式碼縮排用）不算可斷空白，保留在詞裡。
  return text.match(/(\n|[ \t]+|[^ \t\n㐀-䶿一-鿿豈-﫿]+|[㐀-䶿一-鿿豈-﫿])/g) ?? [];
}

interface PlacedRun extends Run {
  width: number;
}

/** 依寬度把 runs 斷成多行（回傳每行的片段與寬度）。 */
function wrapRuns(runs: Run[], fonts: Fonts, size: number, maxWidth: number): PlacedRun[][] {
  const lines: PlacedRun[][] = [];
  let line: PlacedRun[] = [];
  let lineWidth = 0;
  const flush = () => {
    // 行尾空白不畫
    while (line.length && line[line.length - 1].text.trim() === "") {
      lineWidth -= line[line.length - 1].width;
      line.pop();
    }
    lines.push(line);
    line = [];
    lineWidth = 0;
  };
  for (const run of runs) {
    for (const atom of atomsOf(run.text)) {
      if (atom === "\n") {
        flush();
        continue;
      }
      const font = fontFor(fonts, run);
      let rest = atom;
      while (rest) {
        if (rest.trim() === "" && line.length === 0) break; // 行首空白略過
        const w = font.widthOfTextAtSize(rest, size);
        if (lineWidth + w <= maxWidth || line.length === 0) {
          if (w > maxWidth && line.length === 0) {
            // 單一單位比整行還寬：硬斷
            let cut = 1;
            while (cut < rest.length && font.widthOfTextAtSize(rest.slice(0, cut + 1), size) <= maxWidth) cut++;
            const piece = rest.slice(0, cut);
            line.push({ ...run, text: piece, width: font.widthOfTextAtSize(piece, size) });
            flush();
            rest = rest.slice(cut);
            continue;
          }
          line.push({ ...run, text: rest, width: w });
          lineWidth += w;
          rest = "";
        } else {
          flush();
          rest = rest.trimStart();
        }
      }
    }
  }
  if (line.length || lines.length === 0) flush();
  return lines;
}

class PdfLayout {
  private doc: PDFDocument;
  private fonts: Fonts;
  private page: PDFPage;
  private y: number;

  constructor(doc: PDFDocument, fonts: Fonts) {
    this.doc = doc;
    this.fonts = fonts;
    this.page = doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
  }

  private newPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
  }

  /** 確保接下來 height 的內容放得下，否則換頁。 */
  ensure(height: number) {
    if (this.y - height < MARGIN) this.newPage();
  }

  space(h: number) {
    this.y -= h;
    if (this.y < MARGIN) this.newPage();
  }

  /** 畫一行 runs（baseline 在目前 y - size），畫完往下移 lineHeight。 */
  drawLine(runs: PlacedRun[], size: number, lineHeight: number, x = MARGIN, colour = INK) {
    this.ensure(lineHeight);
    let cx = x;
    for (const run of runs) {
      const c = run.link ? LINK : run.code ? rgb(0.75, 0.13, 0.35) : colour;
      this.drawRun(run, cx, this.y - size, size, c);
      cx += run.width;
    }
    this.y -= lineHeight;
  }

  /** 畫一個文字片段；CJK 粗體用填色＋描邊（只畫一次，pdftotext 抽取不重複）。 */
  private drawRun(run: PlacedRun, x: number, y: number, size: number, colour: ReturnType<typeof rgb>) {
    const font = fontFor(this.fonts, run);
    if (run.bold && this.fonts.fakeBold) {
      this.page.pushOperators(
        setTextRenderingMode(TextRenderingMode.FillAndOutline),
        setLineWidth(Math.max(0.3, size * 0.035)),
        setStrokingRgbColor(colour.red, colour.green, colour.blue),
      );
      this.page.drawText(run.text, { x, y, size, font, color: colour });
      this.page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
    } else {
      this.page.drawText(run.text, { x, y, size, font, color: colour });
    }
  }

  /** 一段文字（自動斷行）。 */
  paragraph(runs: Run[], opts: { size?: number; lineHeight?: number; indent?: number; colour?: ReturnType<typeof rgb> } = {}) {
    const size = opts.size ?? BODY_SIZE;
    const lineHeight = opts.lineHeight ?? BODY_LINE;
    const indent = opts.indent ?? 0;
    const lines = wrapRuns(runs, this.fonts, size, CONTENT_W - indent);
    for (const line of lines) this.drawLine(line, size, lineHeight, MARGIN + indent, opts.colour ?? INK);
  }

  heading(runs: Run[], depth: number) {
    const size = HEADING_SIZES[Math.min(6, Math.max(1, depth)) - 1];
    this.space(depth <= 2 ? 16 : 10);
    const lines = wrapRuns(runs.map((r) => ({ ...r, bold: true })), this.fonts, size, CONTENT_W);
    for (const line of lines) this.drawLine(line, size, size * 1.35);
    if (depth === 1) {
      this.ensure(10);
      this.page.drawLine({
        start: { x: MARGIN, y: this.y + 4 },
        end: { x: PAGE_W - MARGIN, y: this.y + 4 },
        thickness: 1.4,
        color: RULE,
      });
      this.space(6);
    }
    this.space(4);
  }

  blockquote(runs: Run[]) {
    const indent = 18;
    const lines = wrapRuns(runs, this.fonts, BODY_SIZE, CONTENT_W - indent);
    for (const line of lines) {
      this.ensure(BODY_LINE);
      this.page.drawRectangle({
        x: MARGIN,
        y: this.y - BODY_LINE + 3,
        width: 3.5,
        height: BODY_LINE,
        color: LINK,
      });
      this.drawLine(line, BODY_SIZE, BODY_LINE, MARGIN + indent, MUTED);
    }
    this.space(4);
  }

  codeBlock(text: string) {
    const size = 9.5;
    const lineHeight = 14.5;
    const rawLines = text.replace(/\n$/, "").split("\n");
    this.space(4);
    for (const raw of rawLines) {
      // 程式碼逐字斷行（保留前導空白，過長硬斷）
      const indented = raw.replace(/^ +/, (m) => "\u00A0".repeat(m.length));
      const wrapped = wrapRuns([{ text: indented || " ", code: true }], this.fonts, size, CONTENT_W - 24);
      for (const line of wrapped) {
        this.ensure(lineHeight);
        this.page.drawRectangle({
          x: MARGIN,
          y: this.y - lineHeight + 3,
          width: CONTENT_W,
          height: lineHeight,
          color: CODE_BG,
        });
        this.drawLine(line, size, lineHeight, MARGIN + 12, rgb(0.1, 0.14, 0.2));
      }
    }
    this.space(6);
  }

  hr() {
    this.space(8);
    this.ensure(12);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_W - MARGIN, y: this.y },
      thickness: 1.2,
      color: RULE,
    });
    this.space(12);
  }

  listItem(marker: string, runs: Run[], depth: number) {
    const indent = 20 + depth * 18;
    const markerW = 20;
    const lines = wrapRuns(runs, this.fonts, BODY_SIZE, CONTENT_W - indent - markerW);
    lines.forEach((line, i) => {
      if (i === 0) {
        const mw = this.fonts.regular.widthOfTextAtSize(marker, BODY_SIZE);
        this.ensure(BODY_LINE);
        this.page.drawText(marker, {
          x: MARGIN + indent + markerW - mw - 6,
          y: this.y - BODY_SIZE,
          size: BODY_SIZE,
          font: this.fonts.regular,
          color: MUTED,
        });
      }
      this.drawLine(line, BODY_SIZE, BODY_LINE, MARGIN + indent + markerW);
    });
  }

  table(header: Run[][], rows: Run[][][]) {
    const cols = Math.max(header.length, ...rows.map((r) => r.length), 1);
    const colW = CONTENT_W / cols;
    const size = 10;
    const lineHeight = 15;
    const drawRow = (cells: Run[][], isHeader: boolean) => {
      const wrapped = Array.from({ length: cols }, (_, i) =>
        wrapRuns(
          (cells[i] ?? []).map((r) => (isHeader ? { ...r, bold: true } : r)),
          this.fonts,
          size,
          colW - 14,
        ),
      );
      const rowH = Math.max(...wrapped.map((w) => w.length), 1) * lineHeight + 6;
      this.ensure(rowH);
      const top = this.y;
      if (isHeader) {
        this.page.drawRectangle({ x: MARGIN, y: top - rowH + 4, width: CONTENT_W, height: rowH, color: CODE_BG });
      }
      // 格線
      for (let i = 0; i <= cols; i++) {
        this.page.drawLine({
          start: { x: MARGIN + i * colW, y: top + 4 },
          end: { x: MARGIN + i * colW, y: top - rowH + 4 },
          thickness: 0.6,
          color: RULE,
        });
      }
      this.page.drawLine({
        start: { x: MARGIN, y: top + 4 },
        end: { x: PAGE_W - MARGIN, y: top + 4 },
        thickness: 0.6,
        color: RULE,
      });
      this.page.drawLine({
        start: { x: MARGIN, y: top - rowH + 4 },
        end: { x: PAGE_W - MARGIN, y: top - rowH + 4 },
        thickness: 0.6,
        color: RULE,
      });
      wrapped.forEach((lines, ci) => {
        lines.forEach((line, li) => {
          let cx = MARGIN + ci * colW + 7;
          for (const run of line) {
            const c = run.link ? LINK : INK;
            this.drawRun(run, cx, top - size - 2 - li * lineHeight, size, c);
            cx += run.width;
          }
        });
      });
      this.y -= rowH;
    };
    this.space(4);
    drawRow(header, true);
    for (const row of rows) drawRow(row, false);
    this.space(8);
  }
}

function renderBlocks(layout: PdfLayout, tokens: Token[], listDepth = 0) {
  for (const t of tokens) {
    switch (t.type) {
      case "heading": {
        const h = t as Tokens.Heading;
        layout.heading(inlineRuns(h.tokens), h.depth);
        break;
      }
      case "paragraph":
        layout.paragraph(inlineRuns((t as Tokens.Paragraph).tokens));
        layout.space(6);
        break;
      case "text": {
        const tt = t as Tokens.Text;
        layout.paragraph(tt.tokens?.length ? inlineRuns(tt.tokens) : [{ text: tt.text }]);
        layout.space(6);
        break;
      }
      case "blockquote": {
        const bq = t as Tokens.Blockquote;
        const runs: Run[] = [];
        for (const inner of bq.tokens) {
          if (inner.type === "paragraph") {
            if (runs.length) runs.push({ text: "\n" });
            runs.push(...inlineRuns((inner as Tokens.Paragraph).tokens));
          }
        }
        layout.blockquote(runs.length ? runs : [{ text: bq.text }]);
        break;
      }
      case "code":
        layout.codeBlock((t as Tokens.Code).text);
        break;
      case "hr":
        layout.hr();
        break;
      case "list": {
        const list = t as Tokens.List;
        list.items.forEach((item, idx) => {
          const marker = list.ordered ? `${(typeof list.start === "number" ? list.start : 1) + idx}.` : "•";
          const runs: Run[] = [];
          const nested: Token[] = [];
          for (const inner of item.tokens) {
            if (inner.type === "list") nested.push(inner);
            else if (inner.type === "paragraph" || inner.type === "text") {
              const p = inner as Tokens.Paragraph;
              if (runs.length) runs.push({ text: "\n" });
              runs.push(...inlineRuns(p.tokens));
            }
          }
          layout.listItem(marker, runs.length ? runs : [{ text: item.text }], listDepth);
          if (nested.length) renderBlocks(layout, nested, listDepth + 1);
        });
        layout.space(6);
        break;
      }
      case "table": {
        const tb = t as Tokens.Table;
        layout.table(
          tb.header.map((c) => inlineRuns(c.tokens)),
          tb.rows.map((row) => row.map((c) => inlineRuns(c.tokens))),
        );
        break;
      }
      case "space":
        break;
      case "html":
        break; // 原始 HTML 不進 PDF（誠實限制，介面有說明）
      default: {
        const anyT = t as { tokens?: Token[]; text?: string };
        if (anyT.tokens?.length) renderBlocks(layout, anyT.tokens, listDepth);
        else if (typeof anyT.text === "string" && anyT.text.trim()) {
          layout.paragraph([{ text: anyT.text }]);
          layout.space(6);
        }
      }
    }
  }
}

/**
 * Markdown → 樣式排版 PDF（A4）：標題、段落、清單、引言、程式碼、
 * 表格、分隔線都有對應樣式；中文嵌入 Noto Sans TC。
 * 誠實限制：外部圖片以替代文字標示、不下載；原始 HTML 標籤不排版。
 */
export async function markdownToPdfBlob(md: string): Promise<Blob> {
  const doc = await PDFDocument.create();
  const cjk = hasCjk(md);
  const regular = await resolveTextFont(doc, md, false);
  const bold = cjk ? regular : await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = cjk ? regular : await doc.embedFont(StandardFonts.HelveticaOblique);
  const code = cjk ? regular : await doc.embedFont(StandardFonts.Courier);
  const layout = new PdfLayout(doc, { regular, bold, italic, code, fakeBold: cjk });
  const tokens = marked.lexer(md, { gfm: true });
  renderBlocks(layout, tokens);
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}
