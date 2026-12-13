import * as XLSX from "xlsx";
import JSZip from "jszip";
import type { OutFile, ProgressFn } from "./image";

function baseName(n: string) { return n.replace(/\.[^.]+$/, ""); }

// L-10: 遞迴縮排 XML（2 空格）；混合內容的文字節點會保留為獨立一行，不遺失內容。
function prettyXml(node: Element, depth: number): string {
  const indent = "  ".repeat(depth);
  const attrs = Array.from(node.attributes).map((a) => ` ${a.name}="${a.value}"`).join("");
  const children = Array.from(node.children);
  const text = Array.from(node.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim();
  if (!children.length) {
    return text ? `${indent}<${node.tagName}${attrs}>${text}</${node.tagName}>` : `${indent}<${node.tagName}${attrs} />`;
  }
  const parts: string[] = [];
  if (text) parts.push(`${indent}  ${text}`);
  parts.push(...children.map((c) => prettyXml(c as Element, depth + 1)));
  return `${indent}<${node.tagName}${attrs}>\n${parts.join("\n")}\n${indent}</${node.tagName}>`;
}

export async function processDocumentTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const outs: OutFile[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress(Math.round((i / files.length) * 80), `處理 ${f.name}`);
    if (toolId === "doc-xlsx-csv") {
      const dir = String(params.direction ?? "xlsx2csv");
      if (dir === "xlsx2csv") {
        const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const csv = XLSX.utils.sheet_to_csv(ws);
        outs.push({ name: baseName(f.name) + ".csv", blob: new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }) });
      } else {
        const text = await f.text();
        const wb = XLSX.read(text, { type: "string" });
        // L-9: 套用自訂工作表名稱（舊版忽略 sheetName 參數，永遠輸出預設名稱）
        const sheetName = (String(params.sheetName ?? "Sheet1").replace(/[\[\]:*?/\\]/g, "_").slice(0, 31) || "Sheet1");
        const first = wb.SheetNames[0];
        if (first && first !== sheetName) {
          wb.Sheets[sheetName] = wb.Sheets[first];
          delete wb.Sheets[first];
          wb.SheetNames[0] = sheetName;
        }
        const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
        outs.push({ name: baseName(f.name) + ".xlsx", blob: new Blob([out as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) });
      }
    } else if (toolId === "doc-json") {
      const mode = String(params.mode ?? "format"), indent = Number(params.indent ?? 2);
      const text = await f.text();
      if (mode === "format") {
        const obj = JSON.parse(text);
        outs.push({ name: baseName(f.name) + "_formatted.json", blob: new Blob([JSON.stringify(obj, null, indent)], { type: "application/json" }) });
      } else {
        let obj: unknown;
        if (f.name.endsWith(".json")) obj = JSON.parse(text); else { const wb = XLSX.read(text, { type: "string" }); obj = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]); }
        if (mode === "toCsv") {
          const arr = Array.isArray(obj) ? obj : [obj];
          const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(arr as Record<string, unknown>[]), "Sheet1");
          const csv = XLSX.utils.sheet_to_csv(wb.Sheets["Sheet1"]);
          outs.push({ name: baseName(f.name) + ".csv", blob: new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }) });
        } else {
          const arr = Array.isArray(obj) ? obj : [obj];
          const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(arr as Record<string, unknown>[]), "Sheet1");
          const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
          outs.push({ name: baseName(f.name) + ".xlsx", blob: new Blob([out as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) });
        }
      }
    } else if (toolId === "doc-xml") {
      const mode = String(params.mode ?? "format");
      const text = await f.text();
      const doc = new DOMParser().parseFromString(text, "text/xml");
      if (doc.querySelector("parsererror")) throw new Error("XML 格式錯誤");
      if (mode === "format") {
        // L-10: 真正縮排美化（舊版只在 >< 間插換行，沒有縮排）
        const formatted = prettyXml(doc.documentElement, 0);
        outs.push({ name: baseName(f.name) + "_formatted.xml", blob: new Blob([formatted], { type: "application/xml" }) });
      } else {
        function toObj(node: Element): Record<string, unknown> {
          const o: Record<string, unknown> = {};
          if (node.attributes.length) { o["@attributes"] = {}; for (const a of Array.from(node.attributes)) (o["@attributes"] as Record<string, string>)[a.name] = a.value; }
          if (node.childNodes.length === 1 && node.childNodes[0].nodeType === 3) o["#text"] = node.textContent;
          else for (const child of Array.from(node.children)) { const v = toObj(child as Element); const k = child.tagName; if (o[k]) { if (!Array.isArray(o[k])) o[k] = [o[k]]; (o[k] as unknown[]).push(v); } else o[k] = v; }
          return o;
        }
        const obj = toObj(doc.documentElement);
        outs.push({ name: baseName(f.name) + ".json", blob: new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }) });
      }
    } else if (toolId === "doc-txt") {
      const mode = String(params.mode ?? "txt2csv"), delim = String(params.delimiter ?? ",");
      const text = await f.text();
      if (mode === "txt2csv") {
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        const rows = lines.map((l) => l.split(delim));
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
        const csv = XLSX.utils.sheet_to_csv(wb.Sheets["Sheet1"]);
        outs.push({ name: baseName(f.name) + ".csv", blob: new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }) });
      } else if (mode === "csv2txt") {
        const wb = XLSX.read(text, { type: "string" });
        const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
        const txt = rows.map((r) => (r as unknown[]).join(delim)).join("\n");
        outs.push({ name: baseName(f.name) + ".txt", blob: new Blob([txt], { type: "text/plain;charset=utf-8" }) });
      } else {
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        const rows = lines.map((l) => l.split(delim));
        const header = rows[0] ?? [];
        const arr = rows.slice(1).map((r) => Object.fromEntries(header.map((h, idx) => [h, r[idx] ?? ""])));
        outs.push({ name: baseName(f.name) + ".json", blob: new Blob([JSON.stringify(arr, null, 2)], { type: "application/json" }) });
      }
    } else if (toolId === "doc-media-compress") {
      // 文件圖片壓縮：docx/pptx/xlsx 本身就是 ZIP 容器，重新壓縮 ZIP 是 no-op；
      // 真正能縮小的做法是把內嵌的大照片降尺寸、重新編碼再打包回去。
      // 只處理 JPEG／PNG（保持原副檔名，[Content_Types] 與文字、表格、排版完全不動）；
      // 沒有內嵌圖片、或圖片已經夠小時誠實失敗，不扣點。
      const maxDim = Math.min(4000, Math.max(200, Number(params.maxWidth ?? 1280) || 1280));
      const quality = Math.min(0.95, Math.max(0.5, Number(params.quality ?? 82) / 100 || 0.82));
      const lower = f.name.toLowerCase();
      const ext = lower.endsWith(".pptx") ? "pptx" : lower.endsWith(".xlsx") ? "xlsx" : "docx";
      const mediaDir = ext === "pptx" ? "ppt/media/" : ext === "xlsx" ? "xl/media/" : "word/media/";
      const mime = ext === "pptx" ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : ext === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const zip = await JSZip.loadAsync(await f.arrayBuffer());
      const entries = Object.keys(zip.files).filter((n) => n.startsWith(mediaDir) && /\.(jpe?g|png)$/i.test(n) && !zip.files[n].dir);
      if (!entries.length) throw new Error("這個檔案裡沒有可壓縮的內嵌圖片（只處理 JPEG／PNG 照片）");
      let shrunk = 0;
      for (const name of entries) {
        const orig = await zip.files[name].async("uint8array");
        const isPng = /\.png$/i.test(name);
        let bmp: ImageBitmap;
        try { bmp = await createImageBitmap(new Blob([orig as BlobPart], { type: isPng ? "image/png" : "image/jpeg" })); } catch { continue; }
        const longest = Math.max(bmp.width, bmp.height);
        if (longest <= maxDim) { bmp.close(); continue; }
        const scale = maxDim / longest;
        const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
        bmp.close();
        const outType = isPng ? "image/png" : "image/jpeg";
        const outBlob: Blob | null = await new Promise((res) => c.toBlob((b) => res(b), outType, isPng ? undefined : quality));
        if (!outBlob || outBlob.size >= orig.length) continue;
        zip.file(name, await outBlob.arrayBuffer());
        shrunk++;
      }
      if (shrunk === 0) throw new Error("內嵌圖片已經夠小，壓縮後沒有變小（本次不扣點）");
      const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
      outs.push({ name: f.name, blob: new Blob([out as BlobPart], { type: mime }) });
    } else throw new Error("不支援的文件工具：" + toolId);
    onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${f.name}`);
  }
  return outs;
}
