import type { OutFile, ProgressFn } from "./image";
function baseName(n: string) { return n.replace(/\.[^.]+$/, ""); }
export async function processOcrTool(files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const lang = String(params.lang ?? "chi_tra+eng");
  onProgress(5, "載入 OCR 引擎…");
  await new Promise<void>((res, rej) => {
    if ((window as unknown as { Tesseract?: unknown }).Tesseract) return res();
    const s = document.createElement("script");
    s.src = "https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js";
    s.onload = () => res(); s.onerror = () => rej(new Error("OCR 引擎載入失敗"));
    document.head.appendChild(s);
  });
  const Tesseract = (window as unknown as { Tesseract: { createWorker: (lang: string) => Promise<{ recognize: (f: File) => Promise<{ data: { text: string; confidence: number } }>; terminate: () => Promise<void> }> } }).Tesseract;
  const worker = await Tesseract.createWorker(lang);
  const outs: OutFile[] = [];
  for (let i = 0; i < files.length; i++) {
    onProgress(Math.round((i / files.length) * 80), `OCR ${files[i].name}…`);
    const { data } = await worker.recognize(files[i]);
    outs.push({ name: baseName(files[i].name) + "_ocr.txt", blob: new Blob([`檔案：${files[i].name}\n信心：${Math.round(data.confidence)}%\n\n${data.text}`], { type: "text/plain;charset=utf-8" }) });
  }
  await worker.terminate();
  onProgress(100, "OCR 完成");
  return outs;
}
