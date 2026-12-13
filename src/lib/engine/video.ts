import type { OutFile, ProgressFn } from "./image";

import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
import { buildEnhanceFilter, type EnhanceResolution } from "@/lib/subtitles";
type FFmpeg = any;

function baseName(name: string) { return name.replace(/\.[^.]+$/, ""); }

// 容器對應的輸出 MIME：MOV 必須是 video/quicktime（舊版一律回 video/mp4 是錯的）。
function videoMime(fmt: string) { return fmt === "webm" ? "video/webm" : fmt === "mov" ? "video/quicktime" : "video/mp4"; }

// M-2: atempo 只接受 0.5–2.0；把倍率拆成多個合法因子相乘（0.25x = 0.5 × 0.5，4x = 2 × 2）
export function atempoChain(speed: number): string {
  if (!Number.isFinite(speed) || speed <= 0) throw new Error("速度倍率無效");
  const factors: number[] = [];
  let s = speed;
  while (s > 2) { factors.push(2); s /= 2; }
  while (s < 0.5) { factors.push(0.5); s /= 0.5; }
  factors.push(Number(s.toFixed(3)));
  return factors.map((f) => `atempo=${f}`).join(",");
}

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
  // M-10: 影片資訊只用瀏覽器 metadata，不需載入 FFmpeg；誠實標示引擎與欄位限制
  if (toolId === "vid-info") {
    const outs: OutFile[] = [];
    for (const f of files) {
      const url = URL.createObjectURL(f);
      const meta = await new Promise<{ duration: number; videoWidth: number; videoHeight: number }>((res) => {
        const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => res({ duration: v.duration, videoWidth: v.videoWidth, videoHeight: v.videoHeight }); v.onerror = () => res({ duration: 0, videoWidth: 0, videoHeight: 0 }); v.src = url;
      });
      URL.revokeObjectURL(url);
      const data = { fileName: f.name, size: f.size, type: f.type, durationSeconds: meta.duration, width: meta.videoWidth, height: meta.videoHeight, engine: "HTMLVideoElement (browser metadata)", note: "僅含檔名、大小、時長與解析度；不含編碼格式、FPS 與碼率" };
      outs.push({ name: baseName(f.name) + "_video_info.json", blob: new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }) });
    }
    return outs;
  }
  const ff = await getFFmpeg(onProgress);
  const outs: OutFile[] = [];
  const fmt = String(params.format ?? "mp4");
  const crf = String(params.crf ?? 23), preset = String(params.preset ?? "fast");
  const width = Number(params.width ?? 0), fps = Number(params.fps ?? 0);
  const vbitrate = Number(params.vbitrate ?? 0), abitrate = Number(params.abitrate ?? 128);
  const scaleFilter = width > 0 ? `scale=${width}:-2` : "scale=-2:-2";
  const fpsFilter = fps > 0 ? `fps=${fps},` : "";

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
      if (fmt === "webm") {
        // WebM 只接受 VP8/VP9 + Vorbis/Opus：H.264 與 AAC 裝進 WebM 會被 muxer 拒絕，
        // 所以 WebM 一律強制 VP8 + Vorbis（也順手修好 vid-convert 選 WebM 配 H.264 會失敗的問題）。
        // VP8（不是 VP9）：此 FFmpeg.wasm 版本的 libvpx-vp9 編碼會觸發 wasm
        // 記憶體越界而整段崩掉（實測各種參數組合皆 crash，連 video-only 都跑不完）；
        // VP8 實測正常，5 秒 360p 約 9 秒完成，且比 MP4 小約 68%。
        // VP8 用 -b:v 0 + -crf 恆定品質；瀏覽器端編碼比 H.264 慢，工具頁已有說明。
        // cpu-used 5（不是 2）：瀏覽器端 VP8 必須夠快才實用；cpu-used 2 在本機
        // 實測 5 秒 360p 影片 300 秒才跑 15%，等於不可用。
        // 音訊用 Vorbis（WebM 原生支援、立體聲正常）：此 FFmpeg.wasm 版本的
        // libopus 立體聲編碼會觸發 wasm 記憶體越界而整段崩掉，絕不能用在 WebM；
        // Vorbis 實測立體聲正常，且 WebM 容器本就支援 Vorbis。
        const webmArgs: string[] = ["-vf", `${fpsFilter}${scaleFilter}`, "-c:v", "libvpx", "-b:v", "0", "-crf", crf, "-deadline", "good", "-cpu-used", "5", "-c:a", "libvorbis", "-b:a", `${abitrate}k`];
        if (params.keepMeta) webmArgs.push("-map_metadata", "0");
        outs.push(await runSingle(ff, f, webmArgs, out, videoMime(fmt)));
      } else {
        // MOV 容器只接受 H.264（VP9 裝進 MOV 幾乎沒有播放器認得）：選 MOV 時強制 libx264。
        const vcodec = fmt === "mov" ? "libx264" : String(params.vcodec ?? "libx264");
        const args: string[] = ["-vf", `${fpsFilter}${scaleFilter}`, "-c:v", vcodec, "-preset", preset, "-crf", crf];
        if (vbitrate > 0) args.push("-b:v", `${vbitrate}k`);
        args.push("-c:a", "aac", "-b:a", `${abitrate}k`);
        if (params.keepMeta) args.push("-map_metadata", "0");
        outs.push(await runSingle(ff, f, args, out, videoMime(fmt)));
      }
    } else if (toolId === "vid-trim") {
      const start = String(params.start ?? 0), dur = String(params.duration ?? 10);
      outs.push(await runSingle(ff, f, ["-ss", start, "-t", dur, "-c:v", "libx264", "-preset", preset, "-crf", crf, "-c:a", "aac"], `trimmed.${fmt}`, videoMime(fmt)));
    } else if (toolId === "vid-rotate") {
      const angle = Number(params.angle ?? 90), flip = String(params.flip ?? "none");
      // M-3: 只支援 90/180/270；任意角度以前會用 "null" 濾鏡靜默輸出「未旋轉」的影片還照常扣點
      if (![90, 180, 270].includes(angle)) throw new Error("影片旋轉僅支援 90° / 180° / 270°");
      let vf = "";
      if (angle === 90) vf = "transpose=1"; else if (angle === 180) vf = "hflip,vflip"; else if (angle === 270) vf = "transpose=2";
      if (flip === "h") vf = vf ? vf + ",hflip" : "hflip"; if (flip === "v") vf = vf ? vf + ",vflip" : "vflip";
      outs.push(await runSingle(ff, f, ["-vf", vf, "-c:v", "libx264", "-crf", crf, "-c:a", "copy"], "rotated.mp4", "video/mp4"));
    } else if (toolId === "vid-gif") {
      const start = String(params.start ?? 0), dur = String(params.duration ?? 5), w = String(params.width ?? 480), gf = String(params.fps ?? 15);
      // L-7: 兩階段調色盤（palettegen/paletteuse）提升 GIF 色彩品質，避免直接編碼的色帶與抖動
      outs.push(await runSingle(ff, f, ["-ss", start, "-t", dur, "-filter_complex", `[0:v]fps=${gf},scale=${w}:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`, "out.gif"], "out.gif", "image/gif"));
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
      const atempo = atempoChain(speed);
      outs.push(await runSingle(ff, f, ["-filter_complex", `[0:v]setpts=PTS/${speed}[v];[0:a]${atempo}[a]`, "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", crf], "speed.mp4", "video/mp4"));
    } else if (toolId === "vid-enhance") {
      // 影片畫質提升（vid-enhance）：插值升頻 + 去噪 + 銳化，不是 AI 重建。
      // 與 vid-subtitles 已分開：本工具不處理字幕。
      const res = String(params.resolution ?? "1080p") as EnhanceResolution;
      const denoise = params.denoise !== false;
      const sharpen = Number(params.sharpen ?? 0.8);
      const vf = buildEnhanceFilter({ resolution: res, denoise, sharpen });
      if (!vf) {
        // 原尺寸 + 不去噪 + 不銳化：沒有任何濾鏡可套，直接複製串流
        outs.push(await runSingle(ff, f, ["-c:v", "copy", "-c:a", "copy"], "enhanced.mp4", "video/mp4"));
      } else {
        outs.push(await runSingle(ff, f, ["-vf", vf, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac", "-b:a", "128k"], "enhanced.mp4", "video/mp4"));
      }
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
