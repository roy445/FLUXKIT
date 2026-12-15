// PDF 工具批次 8（2026-12-15）瀏覽器端引擎：
// 1) PDF 表格擷取：pdf.js 定位文字 → 座標分群偵測表格 → XLSX/CSV。
// 2) 掃描 PDF 變可搜尋：逐頁渲染 → OCR（含單字座標）→ pdf-lib 嵌入
//    不可見文字層（Tr 3，畫面完全不變）→ 重新解析驗證抽得到文字。
// 檔案不上傳；失敗丟白話錯誤，工作區在成功前不扣點。
import { PDFDocument, TextRenderingMode, setTextRenderingMode } from "pdf-lib";
import * as XLSX from "xlsx";
import type { OutFile } from "./image";
import { loadPdfJs } from "./pdf2";
import { createOcrWorker } from "./ocr";
import { resolveTextFont } from "./cjk-font";
import {
  PDF_TABLE_MAX_PAGES,
  PDF_SEARCHABLE_MAX_PAGES,
  detectTables,
  tablesToCsv,
  usableOcrWords,
  ocrWordPlacement,
  type DetectedTable,
  type PositionedText,
  type OcrWord,
} from "@/lib/pdf-tools";

function baseName(n: string) {
  return n.replace(/\.[^.]+$/, "");
}

export interface PdfTableAnalysis {
  pageCount: number;
  analyzedPages: number;
  /** 全文（分析範圍內）是否有任何文字層 */
  hasText: boolean;
  tables: DetectedTable[];
}


/** 讀取 PDF 每頁定位文字並偵測表格（免費預覽用，不扣點）。 */
export async function analyzePdfTables(file: File): Promise<PdfTableAnalysis> {
  const lib = await loadPdfJs();
  let doc: any;
  try {
    doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  } catch {
    throw new Error("這份 PDF 打不開（檔案損壞或有密碼保護），請換一份再試（沒有扣點）");
  }
  try {
    const pageCount: number = doc.numPages;
    const analyzedPages = Math.min(pageCount, PDF_TABLE_MAX_PAGES);
    const itemsByPage: PositionedText[][] = [];
    let hasText = false;
    for (let p = 1; p <= analyzedPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items: PositionedText[] = [];
      for (const item of content.items as any[]) {
        if (typeof item.str !== "string" || !item.str.trim()) continue;
        const t = item.transform as number[];
        items.push({
          str: item.str,
          x: t[4],
          y: t[5],
          width: item.width ?? 0,
          height: item.height || Math.abs(t[3]) || 10,
        });
      }
      if (items.length > 0) hasText = true;
      itemsByPage.push(items);
    }
    return { pageCount, analyzedPages, hasText, tables: detectTables(itemsByPage) };
  } finally {
    await doc.destroy().catch(() => {});
  }
}

/** 把偵測到的表格做成 XLSX（每表一工作表）或 CSV 檔案。 */
export function buildTableFile(
  tables: DetectedTable[],
  format: "xlsx" | "csv",
  sourceName: string,
): OutFile {
  if (tables.length === 0) throw new Error("沒有偵測到表格，沒有扣點");
  const name = `${baseName(sourceName)}_表格.${format}`;
  if (format === "csv") {
    return {
      name,
      blob: new Blob([tablesToCsv(tables)], { type: "text/csv;charset=utf-8" }),
    };
  }
  const wb = XLSX.utils.book_new();
  tables.forEach((t, i) => {
    const ws = XLSX.utils.aoa_to_sheet(t.rows);
    XLSX.utils.book_append_sheet(wb, ws, `第${t.page}頁表格${i + 1}`.slice(0, 31));
  });
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return {
    name,
    blob: new Blob([out], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  };
}

/** 只讀頁數（免費檢查用）：打不開時丟白話錯誤。 */
export async function readPdfPageCount(file: File): Promise<number> {
  try {
    const doc = await PDFDocument.load(await file.arrayBuffer(), {
      ignoreEncryption: false,
    });
    return doc.getPageCount();
  } catch {
    throw new Error("這份 PDF 打不開（檔案損壞或有密碼保護），請換一份再試（沒有扣點）");
  }
}

export interface SearchableResult {
  out: OutFile;
  pageCount: number;
  wordCount: number;
  charCount: number;
}

const OCR_SCALE = 2;

/**
 * 掃描 PDF 變可搜尋：逐頁渲染 OCR，把辨識文字以不可見文字層
 * 嵌回原 PDF（原畫面不動），完成後重新解析驗證文字真的抽得到，
 * 驗證不過或完全辨識不到字就丟錯、不扣點。
 */
export async function makeSearchablePdf(
  file: File,
  lang: string,
  report: (pct: number, msg: string) => void,
): Promise<SearchableResult> {
  const bytes = await file.arrayBuffer();
  const pageCount = await readPdfPageCount(file);
  if (pageCount > PDF_SEARCHABLE_MAX_PAGES) {
    throw new Error(
      `這份 PDF 有 ${pageCount} 頁，超過一次最多 ${PDF_SEARCHABLE_MAX_PAGES} 頁的上限，請先用「PDF 分割」拆小再處理（沒有扣點）`,
    );
  }

  const lib = await loadPdfJs();
  let pdfDoc: any;
  try {
    pdfDoc = await lib.getDocument({ data: bytes.slice(0) }).promise;
  } catch {
    throw new Error("這份 PDF 打不開（檔案損壞或有密碼保護），請換一份再試（沒有扣點）");
  }

  report(3, "載入 OCR 引擎…");
  const worker = await createOcrWorker(lang);
  const wordsByPage: OcrWord[][] = [];
  try {
    for (let p = 1; p <= pageCount; p++) {
      report(
        Math.round(5 + ((p - 1) / pageCount) * 70),
        `辨識第 ${p}/${pageCount} 頁…（OCR 較慢，請稍候）`,
      );
      const page = await pdfDoc.getPage(p);
      const viewport = page.getViewport({ scale: OCR_SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const { data } = await worker.recognize(canvas);
      const words = (data.words ?? []).map((w) => ({
        text: w.text,
        confidence: w.confidence,
        x0: w.bbox.x0,
        y0: w.bbox.y0,
        x1: w.bbox.x1,
        y1: w.bbox.y1,
      }));
      wordsByPage.push(usableOcrWords(words));
    }
  } finally {
    await worker.terminate().catch(() => {});
    await pdfDoc.destroy().catch(() => {});
  }

  const wordCount = wordsByPage.reduce((a, w) => a + w.length, 0);
  if (wordCount === 0) {
    throw new Error(
      "整份 PDF 都辨識不到文字（畫面太模糊或不是文字頁面），沒有產生檔案、沒有扣點",
    );
  }

  report(80, "嵌入可搜尋文字層…");
  const doc = await PDFDocument.load(bytes);
  const allText = wordsByPage.flat().map((w) => w.text).join(" ");
  // 中文或 Helvetica 編不出的字元 → 完整嵌入中文字型（絕不子集，見 cjk-font）。
  const font = await resolveTextFont(doc, allText, false);
  const pages = doc.getPages();
  let charCount = 0;
  pages.forEach((page, i) => {
    const words = wordsByPage[i] ?? [];
    if (words.length === 0) return;
    const { height } = page.getSize();
    // Tr 3 = 不可見文字：畫面完全不變，但可搜尋、可選取、可複製。
    page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
    for (const word of words) {
      const place = ocrWordPlacement(word, OCR_SCALE, height);
      let size = place.size;
      const widthAtSize = font.widthOfTextAtSize(place.text, size);
      if (widthAtSize > place.maxWidth && widthAtSize > 0) {
        size = Math.max(1, (size * place.maxWidth) / widthAtSize);
      }
      page.drawText(place.text, { x: place.x, y: place.y, size, font });
      charCount += place.text.length;
    }
    page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
  });
  const outBytes = await doc.save();

  report(92, "驗證文字層…");
  const extracted = await extractPdfText(outBytes);
  if (extracted.replace(/\s/g, "").length === 0) {
    throw new Error("文字層驗證失敗，沒有產生檔案、沒有扣點，請重試一次");
  }
  report(100, "完成");
  return {
    out: {
      name: `${baseName(file.name)}_可搜尋.pdf`,
      blob: new Blob([outBytes as BlobPart], { type: "application/pdf" }),
    },
    pageCount,
    wordCount,
    charCount,
  };
}

/** 用 pdf.js 抽出 PDF 全部文字（驗證文字層真的存在）。 */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: bytes.slice() }).promise;
  try {
    let text = "";
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      text += (content.items as any[]).map((i) => i.str ?? "").join(" ") + "\n";
    }
    return text;
  } finally {
    await doc.destroy().catch(() => {});
  }
}
