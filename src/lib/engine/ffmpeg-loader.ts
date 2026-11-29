// FFmpeg.wasm 載入器：透過 CDN 動態 import，避免 Turbopack/webpack 打包 worker 問題
/* eslint-disable @typescript-eslint/no-explicit-any */
const FFMPEG_ESM = "https://unpkg.com/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js";
const CORE_BASE = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm";

let FFmpegClass: any = null;
let ffmpegInstance: any = null;
let loaded = false;

export async function fetchFile(file: File | string): Promise<Uint8Array> {
  if (typeof file === "string") {
    const res = await fetch(file);
    return new Uint8Array(await res.arrayBuffer());
  }
  return new Uint8Array(await file.arrayBuffer());
}

export async function toBlobURL(url: string, type: string): Promise<string> {
  const res = await fetch(url);
  const blob = await res.blob();
  return URL.createObjectURL(new Blob([blob], { type }));
}

export async function getFFmpeg(onProgress: (pct: number, msg: string) => void): Promise<any> {
  if (!FFmpegClass) {
    onProgress(3, "載入 FFmpeg.wasm（CDN）…");
    const mod = await (new Function("u", "return import(u)") as (u: string) => Promise<any>)(FFMPEG_ESM);
    FFmpegClass = mod.FFmpeg;
  }
  if (!ffmpegInstance) ffmpegInstance = new FFmpegClass();
  if (!loaded) {
    onProgress(5, "載入 FFmpeg 核心（約 30MB，首次較慢）…");
    await ffmpegInstance.load({
      coreURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, "application/wasm"),
    });
    loaded = true;
  }
  ffmpegInstance.on("progress", ({ progress }: { progress: number }) => onProgress(Math.round(progress * 100), "FFmpeg 編碼中…"));
  return ffmpegInstance;
}
