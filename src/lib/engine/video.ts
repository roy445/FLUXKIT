import type { OutFile, ProgressFn } from "./image";

import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FFmpeg = any;

function baseName(name: string) { return name.replace(/\.[^.]+$/, ""); }

async function runSingle(ff: FFmpeg, file: File, args: string[], outName: string, mime: string): Promise<OutFile> {
  const inputName = "input" + (file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : ".mp4");
  await ff.writeFile(inputName, await fetchFile(file));
  const exit = await ff.exec(["-i", inputName, ...args, outName]);
  if (exit !== 0) throw new Error("FFmpeg 處理失敗（exit code " + exit + "），請確認檔案格式與參數");
  const data = await ff.readFile(outName);
  const blob = new Blob([data as BlobPart], { type: mime });
  await ff.deleteFile(inputName).catch(() => {}); await ff.deleteFile(outName).catch(() => {});
  return { name: outName, blob };
}

export async function processVideoTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  const ff = await getFFmpeg(onProgress);
  const outs: OutFile[] = [];
  const fmt = String(params.format ?? "mp4");
  const crf = String(params.crf ?? 23), preset = String(params.preset ?? "fast");
  const width = Number(params.width ?? 0), fps = Number(params.fps ?? 0);
  const vbitrate = Number(params.vbitrate ?? 0), abitrate = Number(params.abitrate ?? 128);
  const scaleFilter = width > 0 ? `scale=${width}:-2` : "scale=-2:-2";
  const fpsFilter = fps > 0 ? `fps=${fps},` : "";

  if (toolId === "vid-info") {
    for (const f of files) {
      const inputName = "probe" + (f.name.includes(".") ? f.name.slice(f.name.lastIndexOf(".")) : ".mp4");
      await ff.writeFile(inputName, await fetchFile(f));
      // ffprobe via ffmpeg -i prints to stderr; use exec with -hide_banner and capture via log? FFmpeg class doesn't expose stderr easily.
      // Fallback: use HTMLVideoElement metadata + file info
      const url = URL.createObjectURL(f);
      const meta = await new Promise<{ duration: number; videoWidth: number; videoHeight: number }>((res) => {
        const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => res({ duration: v.duration, videoWidth: v.videoWidth, videoHeight: v.videoHeight }); v.onerror = () => res({ duration: 0, videoWidth: 0, videoHeight: 0 }); v.src = url;
      });
      URL.revokeObjectURL(url);
      await ff.deleteFile(inputName).catch(() => {});
      const data = { fileName: f.name, size: f.size, type: f.type, durationSeconds: meta.duration, width: meta.videoWidth, height: meta.videoHeight, engine: "HTMLVideoElement + FFmpeg.wasm" };
      outs.push({ name: baseName(f.name) + "_video_info.json", blob: new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }) });
    }
    return outs;
  }

  if (toolId === "vid-merge") {
    const names: string[] = [];
    for (let i = 0; i < files.length; i++) { const n = `in${i}.mp4`; await ff.writeFile(n, await fetchFile(files[i])); names.push(n); }
    const list = names.map((n) => `file '${n}'`).join("\n");
    await ff.writeFile("list.txt", new TextEncoder().encode(list));
    const exit = await ff.exec(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "merged.mp4"]);
    if (exit !== 0) {
      // fallback re-encode
      const exit2 = await ff.exec(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c:v", "libx264", "-c:a", "aac", "-crf", crf, "merged.mp4"]);
      if (exit2 !== 0) throw new Error("合併失敗，請確認影片編碼參數一致");
    }
    const data = await ff.readFile("merged.mp4");
    outs.push({ name: "merged.mp4", blob: new Blob([data as BlobPart], { type: "video/mp4" }) });
    for (const n of names) await ff.deleteFile(n).catch(() => {});
    await ff.deleteFile("list.txt").catch(() => {}); await ff.deleteFile("merged.mp4").catch(() => {});
    return outs;
  }

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress(Math.round((i / files.length) * 20), `準備 ${f.name}`);
    if (toolId === "vid-convert" || toolId === "vid-compress") {
      const out = `out.${fmt}`;
      const args: string[] = ["-vf", `${fpsFilter}${scaleFilter}`, "-c:v", String(params.vcodec ?? "libx264"), "-preset", preset, "-crf", crf];
      if (vbitrate > 0) args.push("-b:v", `${vbitrate}k`);
      args.push("-c:a", "aac", "-b:a", `${abitrate}k`);
      if (params.keepMeta) args.push("-map_metadata", "0");
      outs.push(await runSingle(ff, f, args, out, fmt === "webm" ? "video/webm" : "video/mp4"));
    } else if (toolId === "vid-trim") {
      const start = String(params.start ?? 0), dur = String(params.duration ?? 10);
      outs.push(await runSingle(ff, f, ["-ss", start, "-t", dur, "-c:v", "libx264", "-preset", preset, "-crf", crf, "-c:a", "aac"], `trimmed.${fmt}`, fmt === "webm" ? "video/webm" : "video/mp4"));
    } else if (toolId === "vid-rotate") {
      const angle = Number(params.angle ?? 90), flip = String(params.flip ?? "none");
      let vf = "";
      if (angle === 90) vf = "transpose=1"; else if (angle === 180) vf = "hflip,vflip"; else if (angle === 270) vf = "transpose=2";
      if (flip === "h") vf = vf ? vf + ",hflip" : "hflip"; if (flip === "v") vf = vf ? vf + ",vflip" : "vflip";
      outs.push(await runSingle(ff, f, ["-vf", vf || "null", "-c:v", "libx264", "-crf", crf, "-c:a", "copy"], "rotated.mp4", "video/mp4"));
    } else if (toolId === "vid-gif") {
      const start = String(params.start ?? 0), dur = String(params.duration ?? 5), w = String(params.width ?? 480), gf = String(params.fps ?? 15);
      outs.push(await runSingle(ff, f, ["-ss", start, "-t", dur, "-vf", `fps=${gf},scale=${w}:-1:flags=lanczos`, "out.gif"], "out.gif", "image/gif"));
    } else if (toolId === "vid-audio") {
      const mode = String(params.mode ?? "extract");
      if (mode === "mute") outs.push(await runSingle(ff, f, ["-an", "-c:v", "libx264", "-crf", crf], "muted.mp4", "video/mp4"));
      else if (mode === "extract_wav") outs.push(await runSingle(ff, f, ["-vn", "-c:a", "pcm_s16le", "-ar", String(params.sampleRate ?? 44100), "audio.wav"], "audio.wav", "audio/wav"));
      else outs.push(await runSingle(ff, f, ["-vn", "-c:a", "libmp3lame", "-b:a", `${Number(params.abitrate ?? 192)}k`, "-ar", String(params.sampleRate ?? 44100), "audio.mp3"], "audio.mp3", "audio/mpeg"));
    } else if (toolId === "vid-shot") {
      const t = String(params.time ?? 1), of = String(params.format ?? "jpg"), w = Number(params.width ?? 0);
      const vf = w > 0 ? `scale=${w}:-2` : "null";
      outs.push(await runSingle(ff, f, ["-ss", t, "-frames:v", "1", "-vf", vf, `shot.${of}`], `shot.${of}`, of === "png" ? "image/png" : "image/jpeg"));
    } else if (toolId === "vid-speed") {
      const speed = Number(params.speed ?? 2);
      const atempo = speed > 2 ? "atempo=2.0,atempo=" + (speed / 2).toFixed(3) : `atempo=${speed}`;
      outs.push(await runSingle(ff, f, ["-filter_complex", `[0:v]setpts=PTS/${speed}[v];[0:a]${atempo}[a]`, "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", crf], "speed.mp4", "video/mp4"));
    } else if (toolId === "vid-4k") {
      const resMode = String(params.resolution ?? "4k");
      const targetW = resMode === "2k" ? 2560 : 3840;
      // Lanczos 高品質插值重採樣 + 高清 CRF 18
      const vf = `scale=${targetW}:-2:flags=lanczos`;
      outs.push(await runSingle(ff, f, ["-vf", vf, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "copy"], "video_4K.mp4", "video/mp4"));
    } else {
      throw new Error("不支援的影片工具：" + toolId);
    }
    onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${f.name}`);
  }
  return outs;
}
