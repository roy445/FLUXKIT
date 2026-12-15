import type { OutFile, ProgressFn } from "./image";

import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
import { denoiseFilter, voiceFilterChain, type DenoiseStrength, type VoicePreset } from "@/lib/audio-tools";
async function getFF(onProgress: ProgressFn) { return getFFmpeg(onProgress); }
function baseName(n: string) { return n.replace(/\.[^.]+$/, ""); }

export async function processAudioTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile[]> {
  if (toolId === "aud-info") {
    const outs: OutFile[] = [];
    const ctx = new AudioContext();
    for (const f of files) {
      let info: Record<string, unknown> = { fileName: f.name, size: f.size, type: f.type };
      try { const buf = await ctx.decodeAudioData(await f.arrayBuffer()); info = { ...info, durationSeconds: buf.duration, sampleRate: buf.sampleRate, channels: buf.numberOfChannels, length: buf.length }; } catch { info = { ...info, note: "瀏覽器無法解碼此格式（可能為 FLAC/OGG），請使用轉換工具" }; }
      outs.push({ name: baseName(f.name) + "_audio_info.json", blob: new Blob([JSON.stringify(info, null, 2)], { type: "application/json" }) });
    }
    await ctx.close().catch(() => {});
    return outs;
  }
  const ff = await getFF(onProgress);
  const outs: OutFile[] = [];
  if (toolId === "aud-trim" && String(params.mode ?? "trim") === "merge") {
    const names: string[] = [];
    for (let i = 0; i < files.length; i++) { const n = `a${i}.mp3`; await ff.writeFile(n, await fetchFile(files[i])); names.push(n); }
    await ff.writeFile("list.txt", new TextEncoder().encode(names.map((n) => `file '${n}'`).join("\n")));
    const fmt = String(params.format ?? "mp3");
    let exit = await ff.exec(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", `merged.${fmt}`]);
    if (exit !== 0) {
      // L-8: 直接串接失敗（編碼參數不一致）時改用重新編碼合併
      const codec = fmt === "wav" ? ["-c:a", "pcm_s16le"] : ["-c:a", "libmp3lame", "-b:a", "192k"];
      exit = await ff.exec(["-f", "concat", "-safe", "0", "-i", "list.txt", ...codec, `merged.${fmt}`]);
      if (exit !== 0) throw new Error("合併失敗，請確認音訊格式一致");
    }
    const data = await ff.readFile(`merged.${fmt}`);
    outs.push({ name: `merged.${fmt}`, blob: new Blob([data as BlobPart], { type: fmt === "wav" ? "audio/wav" : "audio/mpeg" }) });
    for (const n of names) await ff.deleteFile(n).catch(() => {});
    return outs;
  }
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const inputName = "in" + (f.name.includes(".") ? f.name.slice(f.name.lastIndexOf(".")) : ".mp3");
    await ff.writeFile(inputName, await fetchFile(f));
    if (toolId === "aud-convert") {
      const fmt = String(params.format ?? "mp3"), abitrate = Number(params.abitrate ?? 192), sr = Number(params.sampleRate ?? 44100), ch = String(params.channels ?? "2"), vol = Number(params.volume ?? 1), fi = Number(params.fadeIn ?? 0), fo = Number(params.fadeOut ?? 0);
      const filters: string[] = [];
      if (vol !== 1) filters.push(`volume=${vol}`);
      if (fi > 0) filters.push(`afade=t=in:st=0:d=${fi}`);
      // M-1: afade=t=out 需要音訊總長才能算出 st；改用「反轉→淡入→反轉回來」，
      // 不需事先知道長度，淡出位置一定落在音訊結尾
      if (fo > 0) filters.push(`areverse,afade=t=in:st=0:d=${fo},areverse`);
      const args: string[] = ["-i", inputName];
      if (filters.length) args.push("-af", filters.join(","));
      if (fmt === "wav") args.push("-c:a", "pcm_s16le");
      else if (fmt === "ogg") args.push("-c:a", "libvorbis", "-q:a", "5");
      else if (fmt === "flac") args.push("-c:a", "flac"); // 無損，不吃 bitrate
      else if (fmt === "m4a") args.push("-c:a", "aac", "-b:a", `${abitrate}k`);
      else args.push("-c:a", "libmp3lame", "-b:a", `${abitrate}k`);
      args.push("-ar", String(sr), "-ac", ch, `out.${fmt}`);
      const exit = await ff.exec(args);
      if (exit !== 0) throw new Error("音訊轉換失敗");
      const data = await ff.readFile(`out.${fmt}`);
      const outMime = fmt === "wav" ? "audio/wav" : fmt === "ogg" ? "audio/ogg" : fmt === "flac" ? "audio/flac" : fmt === "m4a" ? "audio/mp4" : "audio/mpeg";
      outs.push({ name: `${baseName(f.name)}.${fmt}`, blob: new Blob([data as BlobPart], { type: outMime }) });
      await ff.deleteFile(`out.${fmt}`).catch(() => {});
    } else if (toolId === "aud-compress") {
      // 音檔壓縮：重新編碼成較低碼率。FLAC/WAV 是無損／未壓縮，不列為輸出格式
      // （選了等於沒壓縮）；輸出只給 MP3 / AAC / Opus / M4A / OGG。
      // Opus 語音在低碼率最省；AAC 通用音質較好；OGG 是 Vorbis。
      const fmt = String(params.format ?? "mp3");
      const bitrate = Math.min(320, Math.max(16, Number(params.bitrate ?? 128) || 128));
      const sr = Math.min(48000, Math.max(8000, Number(params.sampleRate ?? 44100) || 44100));
      const mono = params.mono === true || params.mono === "true" || String(params.channels ?? "2") === "1";
      // Opus 只接受 8000/12000/16000/24000/48000 Hz；44.1kHz 會讓 libopus
      // 初始化失敗（exit=1）。使用者選了無效取樣率時改用 48000（音質最好），
      // 合法的低取樣率（如語音 16000）則保留。
      const OPUS_RATES = [8000, 12000, 16000, 24000, 48000];
      const outSr = fmt === "opus" ? (OPUS_RATES.includes(sr) ? sr : 48000) : sr;
      // 此 FFmpeg.wasm 版本的 libopus 立體聲編碼會觸發 wasm 記憶體越界而
      // 整個崩掉（實測：立體聲必 crash、單聲道正常）。Opus 一律強制單聲道，
      // 介面文案已註明；語音為主的 Opus 用途不受影響。
      const ch = fmt === "opus" ? "1" : mono ? "1" : "2";
      onProgress(30, `音檔壓縮中（${fmt.toUpperCase()} ${bitrate} kbps）…`);
      const args: string[] = ["-i", inputName];
      if (fmt === "opus") args.push("-c:a", "libopus", "-b:a", `${bitrate}k`);
      else if (fmt === "ogg") args.push("-c:a", "libvorbis", "-b:a", `${bitrate}k`);
      else if (fmt === "aac") args.push("-c:a", "aac", "-b:a", `${bitrate}k`);
      else if (fmt === "m4a") args.push("-c:a", "aac", "-b:a", `${bitrate}k`);
      else args.push("-c:a", "libmp3lame", "-b:a", `${bitrate}k`);
      args.push("-ar", String(outSr), "-ac", ch, `out.${fmt}`);
      const exit = await ff.exec(args);
      if (exit !== 0) throw new Error("音檔壓縮失敗，請確認檔案格式");
      const data = await ff.readFile(`out.${fmt}`);
      const outMime = fmt === "opus" || fmt === "ogg" ? "audio/ogg" : fmt === "aac" ? "audio/aac" : fmt === "m4a" ? "audio/mp4" : "audio/mpeg";
      outs.push({ name: `${baseName(f.name)}_compressed.${fmt}`, blob: new Blob([data as BlobPart], { type: outMime }) });
      await ff.deleteFile(`out.${fmt}`).catch(() => {});
    } else if (toolId === "aud-volume") {
      const gain = Number(params.gain ?? 2.0);
      onProgress(30, `音訊增益處理中 (${gain}x)…`);
      const exit = await ff.exec(["-i", inputName, "-af", `volume=${gain}`, "-c:a", "libmp3lame", "-b:a", "192k", "boosted.mp3"]);
      if (exit !== 0) throw new Error("音量增益處理失敗");
      const data = await ff.readFile("boosted.mp3");
      outs.push({ name: `${baseName(f.name)}_boosted.mp3`, blob: new Blob([data as BlobPart], { type: "audio/mpeg" }) });
      await ff.deleteFile("boosted.mp3").catch(() => {});
    } else if (toolId === "aud-trim") {
      const start = String(params.start ?? 0), dur = String(params.duration ?? 30), fmt = String(params.format ?? "mp3");
      const exit = await ff.exec(["-i", inputName, "-ss", start, "-t", dur, "-c:a", fmt === "wav" ? "pcm_s16le" : "libmp3lame", `out.${fmt}`]);
      if (exit !== 0) throw new Error("裁切失敗");
      const data = await ff.readFile(`out.${fmt}`);
      outs.push({ name: `${baseName(f.name)}_trimmed.${fmt}`, blob: new Blob([data as BlobPart], { type: fmt === "wav" ? "audio/wav" : "audio/mpeg" }) });
      await ff.deleteFile(`out.${fmt}`).catch(() => {});
    } else throw new Error("不支援的音訊工具：" + toolId);
    await ff.deleteFile(inputName).catch(() => {});
    onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${f.name}`);
  }
  return outs;
}

// ---------- 音訊工具批次 3（2026-12-15）：降噪、變聲 ----------
// 全部 FFmpeg.wasm 瀏覽器端處理，不使用 AI；失敗丟白話錯誤，
// 工作區 render-before-charge，失敗不扣點。

async function runAudioFilter(
  file: File,
  filter: string,
  outSuffix: string,
  failMessage: string,
  onProgress: ProgressFn,
): Promise<OutFile> {
  const ff = await getFF(onProgress);
  const inputName = "in" + (file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : ".mp3");
  const outName = "out.mp3";
  try {
    onProgress(10, "準備中…");
    await ff.writeFile(inputName, await fetchFile(file));
    onProgress(30, "處理中…");
    const exit = await ff.exec(["-i", inputName, "-af", filter, "-c:a", "libmp3lame", "-b:a", "192k", outName]);
    if (exit !== 0) throw new Error(failMessage);
    const data = await ff.readFile(outName);
    onProgress(100, "完成");
    return { name: `${baseName(file.name)}_${outSuffix}.mp3`, blob: new Blob([data as BlobPart], { type: "audio/mpeg" }) };
  } finally {
    await ff.deleteFile(inputName).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}

/** 音訊降噪：傳統頻譜演算法（afftdn），不是 AI。輸出 MP3。 */
export async function denoiseAudio(
  file: File,
  strength: DenoiseStrength,
  onProgress: ProgressFn,
): Promise<OutFile> {
  return runAudioFilter(
    file,
    denoiseFilter(strength),
    "denoised",
    "降噪失敗，請確認這段音檔可以正常播放，或換一個 MP3、WAV、M4A、OGG 音檔再試。沒有扣點。",
    onProgress,
  );
}

/** 變聲：音高位移（長度不變）或機器人電子音效。輸出 MP3。 */
export async function voiceChangeAudio(
  file: File,
  preset: VoicePreset,
  customSemitones: number,
  onProgress: ProgressFn,
): Promise<OutFile> {
  return runAudioFilter(
    file,
    voiceFilterChain(preset, customSemitones),
    "voice",
    "變聲失敗，請確認這段音檔可以正常播放，或換一個 MP3、WAV、M4A、OGG 音檔再試。沒有扣點。",
    onProgress,
  );
}

// ---------- 響度正規化（批次 9，2026-12-15） ----------
// FFmpeg loudnorm 兩段式（量測 → 套用實測值），傳統演算法、不是 AI。
// 音檔輸出 MP3；影片保留畫面（優先直接複製影像串流，失敗才重編碼）、
// 只正規化音軌，輸出 MP4。處理後再量測一次，回報真實的處理前/後響度。
// 沒有音軌、量不到響度（例如全靜音）一律丟白話錯誤，工作區
// render-before-charge，失敗不扣點。

import {
  loudnormMeasureFilter,
  loudnormApplyFilter,
  parseLoudnormMeasured,
  probeStreams,
  validateLoudnormTarget,
  type LoudnormMeasured,
} from "@/lib/audio-tools";

export interface LoudnormResult {
  out: OutFile;
  isVideo: boolean;
  target: number;
  before: LoudnormMeasured;
  after: LoudnormMeasured;
}

async function execCaptureLog(ff: any, args: string[]): Promise<{ exit: number; log: string }> {
  let log = "";
  const handler = ({ message }: { message: string }) => {
    log += message + "\n";
  };
  ff.on("log", handler);
  try {
    const exit = await ff.exec(args);
    return { exit, log };
  } finally {
    ff.off("log", handler);
  }
}

async function measureLoudness(
  ff: any,
  inputName: string,
  target: number,
): Promise<LoudnormMeasured | null> {
  const { log } = await execCaptureLog(ff, [
    "-i", inputName,
    "-map", "0:a:0",
    "-af", loudnormMeasureFilter(target),
    "-f", "null", "-",
  ]);
  return parseLoudnormMeasured(log);
}

export async function loudnormMedia(
  file: File,
  targetInput: number,
  onProgress: ProgressFn,
): Promise<LoudnormResult> {
  const target = validateLoudnormTarget(targetInput);
  const ff = await getFF(onProgress);
  const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : ".mp3";
  const inputName = `loudnorm-in${ext}`;
  const outName = "loudnorm-out.mp3";
  const videoOutName = "loudnorm-out.mp4";
  try {
    onProgress(5, "準備中…");
    await ff.writeFile(inputName, await fetchFile(file));

    // 先探測串流：沒有音軌就擋下（不扣點），有影像串流就走影片模式。
    const probe = await execCaptureLog(ff, ["-i", inputName]);
    const { hasAudio, hasVideo } = probeStreams(probe.log);
    if (!hasAudio) {
      throw new Error(
        hasVideo
          ? "這支影片沒有音軌，無法做響度正規化，請換一支有聲音的影片（沒有扣點）"
          : "讀不到這個檔案的音軌，請換一個 MP3、WAV、M4A、OGG 音檔或有聲音的影片再試（沒有扣點）",
      );
    }

    onProgress(15, "量測原始響度…");
    const before = await measureLoudness(ff, inputName, target);
    if (!before) {
      throw new Error("量不到這段聲音的響度（可能是全靜音），無法正規化，請換一個檔案再試（沒有扣點）");
    }

    onProgress(40, "正規化處理中…");
    const apply = loudnormApplyFilter(target, before);
    let finalName: string;
    let finalMime: string;
    if (hasVideo) {
      // 保留畫面：影像串流直接複製（不重編碼、不掉畫質），只換音軌。
      let exit = await ff.exec([
        "-i", inputName,
        "-map", "0:v:0", "-map", "0:a:0",
        "-c:v", "copy",
        "-af", apply, "-ar", "48000",
        "-c:a", "aac", "-b:a", "192k",
        videoOutName,
      ]);
      if (exit !== 0) {
        // 影像編碼塞不進 MP4 時改重編碼（畫面內容不變，編碼換成通用格式）。
        await ff.deleteFile(videoOutName).catch(() => {});
        exit = await ff.exec([
          "-i", inputName,
          "-map", "0:v:0", "-map", "0:a:0",
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
          "-af", apply, "-ar", "48000",
          "-c:a", "aac", "-b:a", "192k",
          videoOutName,
        ]);
      }
      if (exit !== 0) throw new Error("響度正規化失敗，請確認這支影片可以正常播放，或換一個檔案再試（沒有扣點）");
      finalName = videoOutName;
      finalMime = "video/mp4";
    } else {
      const exit = await ff.exec([
        "-i", inputName,
        "-map", "0:a:0",
        "-af", apply, "-ar", "48000",
        "-c:a", "libmp3lame", "-b:a", "192k",
        outName,
      ]);
      if (exit !== 0) throw new Error("響度正規化失敗，請確認這個音檔可以正常播放，或換一個檔案再試（沒有扣點）");
      finalName = outName;
      finalMime = "audio/mpeg";
    }

    onProgress(80, "量測處理後響度…");
    const after = await measureLoudness(ff, finalName, target);
    if (!after) {
      throw new Error("處理後量不到響度，結果不可靠，請換一個檔案再試（沒有扣點）");
    }

    const data = await ff.readFile(finalName);
    onProgress(100, "完成");
    return {
      out: {
        name: `${baseName(file.name)}_loudnorm.${hasVideo ? "mp4" : "mp3"}`,
        blob: new Blob([data as BlobPart], { type: finalMime }),
      },
      isVideo: hasVideo,
      target,
      before,
      after,
    };
  } finally {
    await ff.deleteFile(inputName).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
    await ff.deleteFile(videoOutName).catch(() => {});
  }
}
