import JSZip from "jszip";
import type { OutFile, ProgressFn } from "./image";

function baseName(n: string) { return n.replace(/\.[^.]+$/, ""); }
function ext(n: string) { const i = n.lastIndexOf("."); return i >= 0 ? n.slice(i + 1) : ""; }

export async function processFileTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const outs: OutFile[] = [];
  if (toolId === "file-zip") {
    const mode = String(params.mode ?? "zip"), level = Number(params.level ?? 6);
    if (mode === "zip") {
      const zip = new JSZip();
      for (let i = 0; i < files.length; i++) { zip.file(files[i].name, files[i]); onProgress(Math.round(((i + 1) / files.length) * 50), `加入 ${files[i].name}`); }
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level } }, (meta) => onProgress(50 + Math.round(meta.percent / 2), `壓縮中 ${Math.round(meta.percent)}%`));
      outs.push({ name: "fluxkit_archive.zip", blob });
    } else {
      const zip = await JSZip.loadAsync(files[0]);
      // L-11: 不同資料夾的同名檔案以前會互相覆蓋；重複時加編號區分
      const used = new Map<string, number>();
      for (const [path, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue;
        const blob = await entry.async("blob");
        let name = path.split("/").pop() ?? path;
        const count = used.get(name) ?? 0;
        used.set(name, count + 1);
        if (count > 0) {
          const dot = name.lastIndexOf(".");
          name = dot > 0 ? `${name.slice(0, dot)} (${count + 1})${name.slice(dot)}` : `${name} (${count + 1})`;
        }
        outs.push({ name, blob });
      }
      onProgress(100, `解壓完成，共 ${outs.length} 個檔案`);
    }
    return outs;
  }
  if (toolId === "file-hash") {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const buf = await f.arrayBuffer();
      const hash = await crypto.subtle.digest("SHA-256", buf);
      const hex = Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
      const data = { fileName: f.name, size: f.size, type: f.type, sha256: hex, extension: ext(f.name) };
      outs.push({ name: baseName(f.name) + "_hash.json", blob: new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }) });
      onProgress(Math.round(((i + 1) / files.length) * 100), `雜湊 ${f.name}`);
    }
    return outs;
  }
  if (toolId === "file-split") {
    const mode = String(params.mode ?? "split");
    if (mode === "split") {
      const f = files[0]; const chunkMb = Number(params.chunkMb ?? 5); const chunkSize = chunkMb * 1024 * 1024;
      const total = Math.ceil(f.size / chunkSize);
      for (let i = 0; i < total; i++) {
        const slice = f.slice(i * chunkSize, (i + 1) * chunkSize);
        outs.push({ name: `${f.name}.part${String(i + 1).padStart(3, "0")}`, blob: slice });
        onProgress(Math.round(((i + 1) / total) * 100), `拆分 ${i + 1}/${total}`);
      }
    } else {
      const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
      const blob = new Blob(sorted as Blob[]);
      outs.push({ name: String(params.outputName ?? "merged.bin"), blob });
      onProgress(100, "合併完成");
    }
    return outs;
  }
  if (toolId === "file-rename") {
    const prefix = String(params.prefix ?? "fluxkit_"), suffix = String(params.suffix ?? ""), startNum = Number(params.startNum ?? 1), pad = Number(params.pad ?? 3);
    const zip = new JSZip();
    files.forEach((f, i) => { const num = String(startNum + i).padStart(pad, "0"); const e = ext(f.name); zip.file(`${prefix}${num}${suffix}${e ? "." + e : ""}`, f); });
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    outs.push({ name: "renamed_files.zip", blob });
    onProgress(100, "重新命名完成");
    return outs;
  }
  if (toolId === "file-base64") {
    const mode = String(params.mode ?? "encode");
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      onProgress(Math.round(((i + 1) / files.length) * 50), `Base64 處理 ${f.name}…`);
      if (mode === "encode") {
        // L-13: 逐字串接 binary 字串在大檔上極慢；改用 FileReader.readAsDataURL
        const mime = f.type || "application/octet-stream";
        let dataUri = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result));
          r.onerror = () => rej(new Error("檔案讀取失敗"));
          r.readAsDataURL(f);
        });
        if (dataUri.startsWith("data:;base64,")) dataUri = dataUri.replace("data:;base64,", `data:${mime};base64,`);
        outs.push({ name: `${baseName(f.name)}_base64.txt`, blob: new Blob([dataUri], { type: "text/plain;charset=utf-8" }) });
      } else {
        const text = (await f.text()).trim();
        const raw = text.includes(",") ? text.split(",")[1] : text;
        const binary = atob(raw.replace(/\s+/g, ""));
        const bytes = new Uint8Array(binary.length);
        for (let b = 0; b < binary.length; b++) bytes[b] = binary.charCodeAt(b);
        outs.push({ name: `${baseName(f.name)}_decoded.bin`, blob: new Blob([bytes], { type: "application/octet-stream" }) });
      }
      onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${f.name}`);
    }
    return outs;
  }
  if (toolId === "file-cleanup") {
    const trim = Boolean(params.trim !== false);
    const removeEmpty = Boolean(params.removeEmpty !== false);
    const dedupe = Boolean(params.dedupe === true);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      onProgress(30, `讀取與整理 ${f.name}…`);
      const text = await f.text();
      let lines = text.split(/\r?\n/);
      if (trim) lines = lines.map((l) => l.trimEnd());
      if (removeEmpty) lines = lines.filter((l) => l.trim().length > 0);
      if (dedupe) lines = Array.from(new Set(lines));
      onProgress(80, "重組文字檔…");
      const result = lines.join("\n");
      outs.push({ name: `${baseName(f.name)}_cleaned.txt`, blob: new Blob([result], { type: "text/plain;charset=utf-8" }) });
      onProgress(100, `完成 ${f.name}`);
    }
    return outs;
  }
  throw new Error("不支援的檔案工具：" + toolId);
}
