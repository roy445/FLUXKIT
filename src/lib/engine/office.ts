import JSZip from "jszip";
import { jsPDF } from "jspdf";
import type { OutFile, ProgressFn } from "./image";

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

function textToPdf(pages: string[][], title: string): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 48, lineHeight = 16, maxWidth = 595 - margin * 2;
  pages.forEach((lines, idx) => {
    if (idx > 0) doc.addPage();
    let y = margin;
    doc.setFontSize(14); doc.text(title, margin, y); y += 24;
    doc.setFontSize(11);
    for (const line of lines) {
      const wrapped = doc.splitTextToSize(line || " ", maxWidth);
      for (const w of wrapped) {
        if (y > 800) { doc.addPage(); y = margin; }
        doc.text(w, margin, y); y += lineHeight;
      }
      y += 4;
    }
  });
  return doc.output("blob") as Blob;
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
      const blob = textToPdf([paras], baseName(f.name));
      outs.push({ name: baseName(f.name) + ".pdf", blob });
    } else if (toolId === "doc-pptx-pdf") {
      const slideFiles = Object.keys(zip.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort();
      if (!slideFiles.length) throw new Error("不是有效的 PPTX 檔案（找不到投影片）");
      const pages: string[][] = [];
      for (const sf of slideFiles) {
        const xml = await zip.file(sf)?.async("string");
        pages.push(xml ? extractTextFromXml(xml) : []);
      }
      const blob = textToPdf(pages, baseName(f.name));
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
