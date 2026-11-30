import JSZip from "jszip";
import { PDFDocument, PDFFont } from "pdf-lib";
import type { OutFile, ProgressFn } from "./image";
import { resolveTextFont } from "./cjk-font";

function baseName(n: string) { return n.replace(/\.[^.]+$/, ""); }

function extractTextFromXml(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const paras: string[] = [];
  const pNodes = doc.getElementsByTagName("w:p");
  if (pNodes.length) {
    for (const p of Array.from(pNodes)) {
      const texts = Array.from(p.getElementsByTagName("w:t")).map((t) => t.textContent ?? "");
      paras.push(texts.join(""));
    }
    return paras.filter((t) => t.trim());
  }
  // PPTX: a:t
  const tNodes = doc.getElementsByTagName("a:t");
  if (tNodes.length) return Array.from(tNodes).map((t) => t.textContent ?? "").filter((t) => t.trim());
  return [];
}

// H-4: 斷行：以詞為單位貪婪換行（CJK 單字可斷、過長詞硬斷），避免文字超出頁面。
export function wrapLine(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  const tokens = text.match(/(\s+|[^\s一-鿿]+|[一-鿿])/g) ?? [text];
  let cur = "";
  for (const tok of tokens) {
    if (tok.trim() === "" && cur === "") continue;
    if (font.widthOfTextAtSize(cur + tok, size) <= maxWidth) { cur += tok; continue; }
    if (cur) lines.push(cur);
    let rest = tok.trimStart();
    cur = "";
    while (rest && font.widthOfTextAtSize(rest, size) > maxWidth) {
      let cut = 0;
      for (let i = 1; i <= rest.length; i++) {
        if (font.widthOfTextAtSize(rest.slice(0, i), size) > maxWidth) break;
        cut = i;
      }
      if (cut === 0) cut = 1;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    cur = rest;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

async function textToPdf(pages: string[][], title: string): Promise<Blob> {
  const doc = await PDFDocument.create();
  const margin = 48, lineHeight = 16, maxWidth = 595.28 - margin * 2;
  // H-4: 含中文時載入 Noto Sans TC 嵌入子集；純英文沿用 Helvetica（resolveTextFont 內部判斷）。
  // 舊版用 jsPDF 內建 Helvetica，沒有 CJK 字形，中文會輸出成亂碼。
  const allText = title + "\n" + pages.flat().join("\n");
  const bodyFont = await resolveTextFont(doc, allText, false);
  const titleFont = await resolveTextFont(doc, title, true);
  for (const lines of pages) {
    let page = doc.addPage([595.28, 841.89]);
    let y = 841.89 - margin;
    page.drawText(title, { x: margin, y: y - 14, size: 14, font: titleFont });
    y -= 38;
    for (const line of lines) {
      const wrapped = wrapLine(line || " ", bodyFont, 11, maxWidth);
      for (const w of wrapped) {
        if (y < margin + lineHeight) { page = doc.addPage([595.28, 841.89]); y = 841.89 - margin; }
        page.drawText(w, { x: margin, y: y - 11, size: 11, font: bodyFont });
        y -= lineHeight;
      }
      y -= 4;
    }
  }
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

export async function processOfficeTool(toolId: string, files: File[], _params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const outs: OutFile[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress(Math.round((i / files.length) * 50), `解析 ${f.name}…`);
    const zip = await JSZip.loadAsync(f);
    if (toolId === "doc-docx-pdf") {
      const docXml = await zip.file("word/document.xml")?.async("string");
      if (!docXml) throw new Error("不是有效的 DOCX 檔案（找不到 word/document.xml）");
      const paras = extractTextFromXml(docXml);
      if (!paras.length) throw new Error("文件中未找到文字內容");
      const blob = await textToPdf([paras], baseName(f.name));
      outs.push({ name: baseName(f.name) + ".pdf", blob });
    } else if (toolId === "doc-pptx-pdf") {
      const slideFiles = Object.keys(zip.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort();
      if (!slideFiles.length) throw new Error("不是有效的 PPTX 檔案（找不到投影片）");
      const pages: string[][] = [];
      for (const sf of slideFiles) {
        const xml = await zip.file(sf)?.async("string");
        pages.push(xml ? extractTextFromXml(xml) : []);
      }
      const blob = await textToPdf(pages, baseName(f.name));
      outs.push({ name: baseName(f.name) + ".pdf", blob });
    } else if (toolId === "doc-office-info") {
      const names = Object.keys(zip.files);
      const data = { fileName: f.name, size: f.size, entryCount: names.length, entries: names.slice(0, 100), type: f.name.endsWith(".docx") ? "DOCX" : f.name.endsWith(".pptx") ? "PPTX" : "Office Open XML" };
      outs.push({ name: baseName(f.name) + "_office_info.json", blob: new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }) });
    } else throw new Error("不支援的文件工具：" + toolId);
    onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${f.name}`);
  }
  return outs;
}
