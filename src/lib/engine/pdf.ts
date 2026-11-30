import { PDFDocument, PDFImage, degrees, rgb } from "pdf-lib";
import type { OutFile, ProgressFn } from "./image";
import { resolveTextFont } from "./cjk-font";

function baseName(name: string) { return name.replace(/\.[^.]+$/, ""); }

// M-4: 頁碼解析支援「1-3」「2」「1,3,5」「1-3,5」；格式錯誤或超出範圍一律拋錯，
// 絕不靜默輸出整份文件或空白 PDF。
export function parsePageSpec(spec: string, count: number): number[] {
  const parts = spec.split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error("請輸入頁碼範圍，例如 1-3、2 或 1,3,5");
  const pages: number[] = [];
  for (const part of parts) {
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) {
      const a = parseInt(m[1]), b = parseInt(m[2]);
      if (a > b) throw new Error(`頁碼範圍錯誤：${a}-${b}（起始頁不可大於結束頁）`);
      for (let p = a; p <= b; p++) pages.push(p);
    } else if (/^\d+$/.test(part)) {
      pages.push(parseInt(part));
    } else {
      throw new Error(`頁碼格式錯誤：「${part}」（請用 1-3、2 或 1,3,5 的格式）`);
    }
  }
  const invalid = pages.filter((n) => n < 1 || n > count);
  if (invalid.length) throw new Error(`頁碼超出範圍：${invalid.join("、")}（本文件共 ${count} 頁）`);
  return [...new Set(pages)].sort((a, b) => a - b).map((n) => n - 1);
}

// M-5: pdf-lib 只能直接嵌入 PNG/JPEG；WebP/GIF/AVIF 先經 Canvas 解碼轉 PNG 再嵌入。
export async function embedImageAny(doc: PDFDocument, file: File): Promise<PDFImage> {
  const buf = await file.arrayBuffer();
  if (file.type === "image/png") return doc.embedPng(buf);
  if (file.type === "image/jpeg" || file.type === "image/jpg") return doc.embedJpg(buf);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("圖片解碼失敗")); img.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("圖片轉碼失敗"))), "image/png"));
    return doc.embedPng(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function processPdfTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const outs: OutFile[] = [];
  if (toolId === "pdf-merge") {
    const merged = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      const doc = await PDFDocument.load(await files[i].arrayBuffer());
      const pages = await merged.copyPages(doc, doc.getPageIndices());
      pages.forEach((p) => merged.addPage(p));
      onProgress(Math.round(((i + 1) / files.length) * 100), `已合併 ${files[i].name}`);
    }
    const bytes = await merged.save();
    outs.push({ name: String(params.outputName ?? "merged") + ".pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
    return outs;
  }
  if (toolId === "pdf-img") {
    const doc = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const img = await embedImageAny(doc, f);
      const pageSize = String(params.pageSize ?? "fit");
      let page;
      if (pageSize === "A4") { page = doc.addPage([595.28, 841.89]); const scale = Math.min((595.28 - 40) / img.width, (841.89 - 40) / img.height); const w = img.width * scale, h = img.height * scale; page.drawImage(img, { x: (595.28 - w) / 2, y: (841.89 - h) / 2, width: w, height: h }); }
      else { page = doc.addPage([img.width, img.height]); page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height }); }
      onProgress(Math.round(((i + 1) / files.length) * 100), `已加入 ${f.name}`);
    }
    const bytes = await doc.save();
    outs.push({ name: String(params.outputName ?? "images") + ".pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
    return outs;
  }
  // single-file tools
  const f = files[0];
  const doc = await PDFDocument.load(await f.arrayBuffer());
  if (toolId === "pdf-split") {
    const range = String(params.range ?? "1-3");
    const idx = parsePageSpec(range, doc.getPageCount());
    const nd = await PDFDocument.create();
    const pages = await nd.copyPages(doc, idx); pages.forEach((p) => nd.addPage(p));
    const bytes = await nd.save();
    outs.push({ name: String(params.outputName ?? "split") + ".pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
  } else if (toolId === "pdf-rotate") {
    const mode = String(params.mode ?? "rotate");
    if (mode === "rotate") { const angle = Number(params.angle ?? 90); doc.getPages().forEach((p) => p.setRotation(degrees((p.getRotation().angle + angle) % 360))); }
    else { const pages = String(params.pages ?? "2").split(",").map((s) => parseInt(s.trim()) - 1).filter((n) => !isNaN(n)).sort((a, b) => b - a); pages.forEach((p) => { if (p >= 0 && p < doc.getPageCount()) doc.removePage(p); }); }
    const bytes = await doc.save();
    outs.push({ name: baseName(f.name) + "_edited.pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
  } else if (toolId === "pdf-watermark") {
    const text = String(params.wmText ?? "FLUXKIT"), size = Number(params.wmSize ?? 48), opacity = Number(params.wmOpacity ?? 0.3), angle = Number(params.wmAngle ?? -45);
    // M-9: 中文浮水印改用 CJK 字體（無中文時沿用 HelveticaBold）
    const font = await resolveTextFont(doc, text, true);
    doc.getPages().forEach((page) => { const { width, height } = page.getSize(); const tw = font.widthOfTextAtSize(text, size); page.drawText(text, { x: width / 2 - tw / 2, y: height / 2, size, font, color: rgb(0.5, 0.5, 0.5), opacity, rotate: degrees(angle) }); });
    const bytes = await doc.save();
    outs.push({ name: baseName(f.name) + "_watermarked.pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
  } else if (toolId === "pdf-info") {
    const pages = doc.getPages();
    const data = { fileName: f.name, size: f.size, pageCount: doc.getPageCount(), title: doc.getTitle(), author: doc.getAuthor(), creator: doc.getCreator(), producer: doc.getProducer(), creationDate: doc.getCreationDate(), modificationDate: doc.getModificationDate(), pages: pages.map((p, i) => ({ page: i + 1, width: p.getWidth(), height: p.getHeight(), rotation: p.getRotation().angle })) };
    outs.push({ name: baseName(f.name) + "_pdf_info.json", blob: new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }) });
  } else throw new Error("不支援的 PDF 工具：" + toolId);
  onProgress(100, "完成");
  return outs;
}
