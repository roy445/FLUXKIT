import type { OutFile, ProgressFn } from "./image";
import { cropFileToMask } from "./region";
function baseName(n: string) { return n.replace(/\.[^.]+$/, ""); }

/** OCR 辨識結果（words 含像素座標框，掃描 PDF 可搜尋化用）。 */
export interface OcrRecognizeResult {
  data: {
    text: string;
    confidence: number;
    words?: {
      text: string;
      confidence: number;
      bbox: { x0: number; y0: number; x1: number; y1: number };
    }[];
  };
}

export interface OcrWorker {
  recognize: (input: File | HTMLCanvasElement) => Promise<OcrRecognizeResult>;
  terminate: () => Promise<void>;
}

/** 載入瀏覽器端 OCR 引擎並建立 worker（圖片 OCR／PDF OCR／可搜尋 PDF 共用）。 */
export async function createOcrWorker(lang: string): Promise<OcrWorker> {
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
  const Tesseract = (window as unknown as { Tesseract: { createWorker: (lang: string) => Promise<OcrWorker> } }).Tesseract;
  return Tesseract.createWorker(lang);
}

export async function processOcrTool(files: File[], params: Record<string, unknown>, onProgress: ProgressFn, regionMask?: File | null): Promise<OutFile[]> {
  const lang = String(params.lang ?? "chi_tra+eng");
  onProgress(5, "載入 OCR 引擎…");
  const worker = await createOcrWorker(lang);
  // 區域 OCR：先把每張圖裁到遮罩外接矩形再辨識（檔名仍用原檔名）。
  const srcFiles = regionMask
    ? await Promise.all(files.map((f) => cropFileToMask(f, regionMask)))
    : files;
  const outs: OutFile[] = [];
  for (let i = 0; i < srcFiles.length; i++) {
    onProgress(Math.round((i / srcFiles.length) * 80), `OCR ${files[i].name}…`);
    const { data } = await worker.recognize(srcFiles[i]);
    outs.push({ name: baseName(files[i].name) + "_ocr.txt", blob: new Blob([`檔案：${files[i].name}\n信心：${Math.round(data.confidence)}%\n\n${data.text}`], { type: "text/plain;charset=utf-8" }) });
  }
  await worker.terminate();
  onProgress(100, "OCR 完成");
  return outs;
}
