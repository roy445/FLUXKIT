import { PDFDocument, degrees, rgb } from "pdf-lib";
import type { OutFile, ProgressFn } from "./image";
import { resolveTextFont } from "./cjk-font";

function baseName(n: string) { return n.replace(/\.[^.]+$/, ""); }

// pdf.js 動態載入（CDN，避免打包問題）
/* eslint-disable @typescript-eslint/no-explicit-any */
let pdfjs: any = null;
async function loadPdfJs() {
  if (pdfjs) return pdfjs;
  // L-16: pdf.js 改由兩個 CDN 依序嘗試（unpkg 失敗時改用 jsDelivr）
  const urls = [
    "https://unpkg.com/pdfjs-dist@4.2.67/build/pdf.mjs",
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.mjs",
  ];
  const workerUrls = [
    "https://unpkg.com/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs",
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs",
  ];
  for (let i = 0; i < urls.length; i++) {
    try {
      const mod = await (new Function("u", "return import(u)") as (u: string) => Promise<any>)(urls[i]);
      pdfjs = mod;
      mod.GlobalWorkerOptions.workerSrc = workerUrls[i];
      return mod;
    } catch {
      // 換下一個 CDN
    }
  }
  throw new Error("PDF 渲染引擎載入失敗（pdf.js CDN 無法連線，請檢查網路後重試）");
}

async function renderPageToCanvas(pdfFile: File, pageNum: number, scale: number): Promise<HTMLCanvasElement> {
  const lib = await loadPdfJs();
  const data = await pdfFile.arrayBuffer();
  const doc = await lib.getDocument({ data }).promise;
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  await doc.destroy();
  return canvas;
}

async function getPageCount(pdfFile: File): Promise<number> {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: await pdfFile.arrayBuffer() }).promise;
  const n = doc.numPages;
  await doc.destroy();
  return n;
}

export async function processPdf2Tool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const outs: OutFile[] = [];
  const f = files[0];

  if (toolId === "pdf-reorder") {
    const doc = await PDFDocument.load(await f.arrayBuffer());
    const count = doc.getPageCount();
    const orderStr = String(params.order ?? "");
    const order = orderStr.split(",").map((s) => parseInt(s.trim()) - 1).filter((n) => !isNaN(n) && n >= 0 && n < count);
    if (order.length !== count) throw new Error(`頁碼順序需包含全部 ${count} 頁（目前 ${order.length} 頁），請檢查輸入`);
    const nd = await PDFDocument.create();
    const pages = await nd.copyPages(doc, order);
    pages.forEach((p) => nd.addPage(p));
    const bytes = await nd.save();
    outs.push({ name: baseName(f.name) + "_reordered.pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
    onProgress(100, "重排完成");
    return outs;
  }

  if (toolId === "pdf-to-image" || toolId === "pdf-extract-images") {
    const count = await getPageCount(f);
    const scale = Number(params.scale ?? (toolId === "pdf-extract-images" ? 3 : 2));
    const format = String(params.format ?? "png");
    for (let p = 1; p <= count; p++) {
      onProgress(Math.round((p / count) * 90), `提取渲染第 ${p}/${count} 頁…`);
      const canvas = await renderPageToCanvas(f, p, scale);
      const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), format === "jpg" ? "image/jpeg" : "image/png", 0.95));
      outs.push({ name: `${baseName(f.name)}_page${p}.${format}`, blob });
    }
    onProgress(100, `已完整提取全部 ${count} 頁影像`);
    return outs;
  }

  if (toolId === "pdf-compress") {
    const count = await getPageCount(f);
    const quality = Number(params.quality ?? 60) / 100;
    const scale = Number(params.scale ?? 1.5);
    const nd = await PDFDocument.create();
    for (let p = 1; p <= count; p++) {
      const canvas = await renderPageToCanvas(f, p, scale);
      const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), "image/jpeg", quality));
      const imgBytes = await blob.arrayBuffer();
      const img = await nd.embedJpg(imgBytes);
      const page = nd.addPage([canvas.width * 0.75, canvas.height * 0.75]);
      page.drawImage(img, { x: 0, y: 0, width: canvas.width * 0.75, height: canvas.height * 0.75 });
      onProgress(Math.round((p / count) * 100), `壓縮第 ${p}/${count} 頁`);
    }
    const bytes = await nd.save({ useObjectStreams: true });
    outs.push({ name: baseName(f.name) + "_compressed.pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
    return outs;
  }

  if (toolId === "pdf-annotate") {
    const doc = await PDFDocument.load(await f.arrayBuffer());
    const text = String(params.text ?? "FLUXKIT");
    // M-9: 中文標註改用 CJK 字體（無中文時沿用 Helvetica）
    const font = await resolveTextFont(doc, text, false);
    const size = Number(params.size ?? 24);
    const pageNum = Number(params.page ?? 1);
    const pages = doc.getPages();
    const targets = pageNum === 0 ? pages : [pages[Math.min(pageNum - 1, pages.length - 1)]];
    for (const page of targets) {
      const { width, height } = page.getSize();
      page.drawText(text, { x: width / 2 - font.widthOfTextAtSize(text, size) / 2, y: height - 60, size, font, color: rgb(0.2, 0.2, 0.2), opacity: 0.9 });
    }
    const bytes = await doc.save();
    outs.push({ name: baseName(f.name) + "_annotated.pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
    onProgress(100, "標註完成");
    return outs;
  }

  if (toolId === "pdf-sign") {
    if (files.length < 2) throw new Error("請同時上傳 PDF 與簽名圖片（第二個檔案）");
    const doc = await PDFDocument.load(await files[0].arrayBuffer());
    const sigBuf = await files[1].arrayBuffer();
    let sigImg;
    try { sigImg = await doc.embedPng(sigBuf); } catch { sigImg = await doc.embedJpg(sigBuf); }
    // M-7: 簽名位置可指定頁碼與角落（預設第一頁右下角）；舊版固定第一頁右下角
    const pages = doc.getPages();
    const pageNum = Math.min(Math.max(Number(params.page ?? 1), 1), pages.length);
    const page = pages[pageNum - 1];
    const { width, height } = page.getSize();
    const w = 200, h = (sigImg.height / sigImg.width) * w;
    const pos = String(params.position ?? "br");
    const margin = 40;
    let x = width - w - margin, y = margin;
    if (pos === "bl") { x = margin; y = margin; }
    else if (pos === "tr") { x = width - w - margin; y = height - h - margin; }
    else if (pos === "tl") { x = margin; y = height - h - margin; }
    else if (pos === "center") { x = (width - w) / 2; y = (height - h) / 2; }
    page.drawImage(sigImg, { x, y, width: w, height: h });
    const bytes = await doc.save();
    outs.push({ name: baseName(files[0].name) + "_signed.pdf", blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) });
    onProgress(100, "簽名完成");
    return outs;
  }

  if (toolId === "pdf-ocr") {
    const count = await getPageCount(f);
    const lang = String(params.lang ?? "chi_tra+eng");
    onProgress(5, "載入 OCR 引擎（Tesseract.js）…");
    // 載入 Tesseract UMD
    // L-16: Tesseract 改由兩個 CDN 依序嘗試（unpkg 失敗時改用 jsDelivr）
    await new Promise<void>((res, rej) => {
      if ((window as unknown as { Tesseract?: unknown }).Tesseract) return res();
      const urls = [
        "https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js",
        "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
      ];
      const tryLoad = (i: number) => {
        if (i >= urls.length) return rej(new Error("OCR 引擎載入失敗（CDN 無法連線，請檢查網路後重試）"));
        const s = document.createElement("script");
        s.src = urls[i];
        s.onload = () => res();
        s.onerror = () => tryLoad(i + 1);
        document.head.appendChild(s);
      };
      tryLoad(0);
    });
    const Tesseract = (window as unknown as { Tesseract: { createWorker: (lang: string) => Promise<{ recognize: (c: HTMLCanvasElement) => Promise<{ data: { text: string } }>; terminate: () => Promise<void> }> } }).Tesseract;
    const worker = await Tesseract.createWorker(lang);
    let fullText = "";
    for (let p = 1; p <= count; p++) {
      const canvas = await renderPageToCanvas(f, p, 2);
      onProgress(Math.round((p / count) * 60), `OCR 第 ${p}/${count} 頁…`);
      const { data } = await worker.recognize(canvas);
      fullText += `\n===== 第 ${p} 頁 =====\n` + data.text;
    }
    await worker.terminate();
    outs.push({ name: baseName(f.name) + "_ocr.txt", blob: new Blob([fullText], { type: "text/plain;charset=utf-8" }) });
    onProgress(100, "OCR 完成");
    return outs;
  }

  if (toolId === "pdf-encrypt") {
    // pdf-lib 不支援加密；此工具需 Stirling-PDF 服務（環境變數 STIRLING_PDF_URL）
    // 前端無法直接呼叫（CORS/安全），故明確提示並提供替代：使用壓縮/浮水印等內建工具
    throw new Error("PDF 加密需要 Stirling-PDF 服務（請在伺服器設定 STIRLING_PDF_URL 並部署 Stirling-PDF）。瀏覽器端 pdf-lib 不支援 PDF 加密，此為已知限制。");
  }

  throw new Error("不支援的 PDF 工具：" + toolId);
}
