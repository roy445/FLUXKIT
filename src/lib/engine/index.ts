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

export type { OutFile } from "./image";
export { formatBytes } from "@/lib/format";

const PDF2_TOOLS = new Set(["pdf-reorder", "pdf-compress", "pdf-to-image", "pdf-extract-images", "pdf-annotate", "pdf-sign", "pdf-ocr", "pdf-encrypt"]);
const OFFICE_TOOLS = new Set(["doc-docx-pdf", "doc-pptx-pdf", "doc-office-info"]);

export async function processTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const tool = getTool(toolId);
  if (!tool) throw new Error("未知工具：" + toolId);
  if (toolId === "img-repair") {
    // 需要遮罩檔（由修復工作區傳入第二個檔案）
    if (files.length < 2) throw new Error("圖片修復需要遮罩：請使用修復工作區塗抹區域");
    return [await inpaintImage(files[0], files[1], params, onProgress)];
  }
  if (toolId === "img-bgremove") {
    const outs: OutFile[] = [];
    for (let i = 0; i < files.length; i++) { outs.push(await removeBackground(files[i], params, onProgress)); onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${files[i].name}`); }
    return outs;
  }
  if (toolId === "img-ocr") return processOcrTool(files, params, onProgress);
  if (toolId === "img-upscale") {
    const outs: OutFile[] = [];
    for (let i = 0; i < files.length; i++) {
      outs.push(await processUpscaleImage(files[i], params, onProgress));
    }
    return outs;
  }
  if (PDF2_TOOLS.has(toolId)) {
    if (toolId === "pdf-encrypt") {
      // 透過 Stirling-PDF 代理 API
      const password = String(params.password ?? "");
      if (!password) throw new Error("請輸入加密密碼");
      const form = new FormData();
      form.append("file", files[0]);
      form.append("password", password);
      const res = await fetch("/api/pdf/stirling", { method: "POST", body: form });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error ?? "Stirling-PDF 加密失敗"); }
      const blob = await res.blob();
      return [{ name: files[0].name.replace(/\.pdf$/i, "") + "_encrypted.pdf", blob }];
    }
    return processPdf2Tool(toolId, files, params, onProgress);
  }
  if (OFFICE_TOOLS.has(toolId)) return processOfficeTool(toolId, files, params, onProgress);
  switch (tool.category) {
    case "image": return processImageTool(toolId, files, params, onProgress);
    case "video": return processVideoTool(toolId, files, params, onProgress);
    case "pdf": return processPdfTool(toolId, files, params, onProgress);
    case "audio": return processAudioTool(toolId, files, params, onProgress);
    case "document": return processDocumentTool(toolId, files, params, onProgress);
    case "converter": {
      if (toolId === "conv-img-pdf") return processPdfTool("pdf-img", files, params, onProgress);
      return processImageTool(toolId, files, params, onProgress);
    }
    case "file": return processFileTool(toolId, files, params, onProgress);
    default: throw new Error("不支援的分類");
  }
}
