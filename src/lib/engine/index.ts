import { getTool } from "@/lib/tools";
import { processImageTool, type OutFile, type ProgressFn } from "./image";
import { processVideoTool } from "./video";
import { processPdfTool } from "./pdf";
import { processPdf2Tool } from "./pdf2";
import { processAudioTool } from "./audio";
import { processDocumentTool } from "./document";
import { processOfficeTool } from "./office";
import { processOcrTool } from "./ocr";
import { processFileTool } from "./fileutil";
import { inpaintImage, removeBackground } from "./repair";
import { processUpscaleImage } from "./upscale";
import { removeImageWatermark, removeVideoWatermark, addVideoWatermark, renderTextWatermarkPNG } from "./watermark";

export type { OutFile } from "./image";
export { formatBytes } from "@/lib/format";

const PDF2_TOOLS = new Set(["pdf-reorder", "pdf-compress", "pdf-to-image", "pdf-extract-images", "pdf-annotate", "pdf-sign", "pdf-ocr", "pdf-encrypt"]);
const OFFICE_TOOLS = new Set(["doc-docx-pdf", "doc-pptx-pdf", "doc-office-info"]);

export async function processTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn, regionMask?: File | null): Promise<OutFile[]> {
  const tool = getTool(toolId);
  if (!tool) throw new Error("未知工具：" + toolId);
  if (toolId === "img-repair") {
    // 需要遮罩檔（由修復工作區傳入第二個檔案）
    if (files.length < 2) throw new Error("圖片修復需要遮罩：請使用修復工作區塗抹區域");
    return [await inpaintImage(files[0], files[1], params, onProgress)];
  }
  if (toolId === "img-watermark-remove") {
    // 遮罩由去浮水印工作區的 SelectionStep 傳入（regionMask 優先，其次 files[1]）
    const mask = regionMask ?? (files.length > 1 ? files[1] : null);
    if (!mask) throw new Error("圖片去浮水印需要遮罩：請使用去浮水印工作區選取範圍");
    return [await removeImageWatermark(files[0], mask, params, onProgress)];
  }
  if (toolId === "vid-watermark-remove") {
    // 矩形由去浮水印工作區在影格上框出，以影片像素傳入 wmX/wmY/wmW/wmH
    const rect = { x: Number(params.wmX ?? 0), y: Number(params.wmY ?? 0), w: Number(params.wmW ?? 0), h: Number(params.wmH ?? 0) };
    if (!rect.w || !rect.h) throw new Error("影片去浮水印需要範圍：請先在影格上框出浮水印位置");
    return [await removeVideoWatermark(files[0], rect, params, onProgress)];
  }
  if (toolId === "vid-watermark") {
    // 文字圖層由瀏覽器 Canvas 產 PNG 後以 overlay 燒入；位置為影片像素 wmX/wmY
    const png = await renderTextWatermarkPNG(String(params.wmText ?? "FLUXKIT"), {
      fontSizePx: Number(params.wmSizePx ?? 48),
      color: String(params.wmColor ?? "#ffffff"),
      opacity: Number(params.wmOpacity ?? 0.6),
      angleDeg: Number(params.wmAngle ?? 0),
    });
    return [await addVideoWatermark(files[0], png, Number(params.wmX ?? 0), Number(params.wmY ?? 0), params, onProgress)];
  }
  if (toolId === "img-bgremove") {
    const outs: OutFile[] = [];
    for (let i = 0; i < files.length; i++) { outs.push(await removeBackground(files[i], params, onProgress, regionMask)); onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${files[i].name}`); }
    return outs;
  }
  if (toolId === "img-ocr") return processOcrTool(files, params, onProgress, regionMask);
  if (toolId === "img-upscale") {
    const outs: OutFile[] = [];
    for (let i = 0; i < files.length; i++) {
      outs.push(await processUpscaleImage(files[i], params, onProgress, regionMask));
    }
    return outs;
  }
  if (PDF2_TOOLS.has(toolId)) {
    if (toolId === "pdf-encrypt") {
      // M-6: PDF 加密需要額外部署的 Stirling-PDF 服務（未設定 STIRLING_PDF_URL 時 live 站永遠 503）；
      // 已標示為「即將推出」，此處直接拒絕，避免使用者以為可以加密卻拿到錯誤。
      throw new Error("PDF 加密尚未開放（需要額外部署 Stirling-PDF 服務），敬請期待");
    }
    return processPdf2Tool(toolId, files, params, onProgress);
  }
  if (OFFICE_TOOLS.has(toolId)) return processOfficeTool(toolId, files, params, onProgress);
  switch (tool.category) {
    case "image": return processImageTool(toolId, files, params, onProgress, regionMask);
    case "video": return processVideoTool(toolId, files, params, onProgress);
    case "pdf": return processPdfTool(toolId, files, params, onProgress);
    case "audio": return processAudioTool(toolId, files, params, onProgress);
    case "document": return processDocumentTool(toolId, files, params, onProgress);
    case "converter": {
      if (toolId === "conv-img-pdf") {
        // M-11: 依檔案類型自動判斷方向——圖片→PDF；PDF→每頁轉圖片（舊版永遠只做圖片→PDF）
        const isPdf = (f: File) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
        const pdfCount = files.filter(isPdf).length;
        if (pdfCount > 0 && pdfCount < files.length) throw new Error("圖片 ⇄ PDF 轉換不支援混合上傳：請一次只上傳圖片，或只上傳 PDF");
        if (pdfCount === files.length) return processPdf2Tool("pdf-to-image", files, params, onProgress);
        return processPdfTool("pdf-img", files, params, onProgress);
      }
      return processImageTool(toolId, files, params, onProgress);
    }
    case "file": return processFileTool(toolId, files, params, onProgress);
    default: throw new Error("不支援的分類");
  }
}
