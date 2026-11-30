// FFmpeg.wasm 載入器：透過 CDN 動態 import，避免 Turbopack/webpack 打包 worker 問題
/* eslint-disable @typescript-eslint/no-explicit-any */
// L-16: 改由兩個 CDN 依序嘗試（unpkg 失敗時改用 jsDelivr）
const FFMPEG_ESM_URLS = [
  "https://unpkg.com/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js",
  "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js",
];
const CORE_BASES = [
  "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm",
  "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm",
];

let FFmpegClass: any = null;
let ffmpegInstance: any = null;
let loaded = false;
let progressBound = false;
let currentOnProgress: ((pct: number, msg: string) => void) | null = null;

async function loadFfmpegClass(): Promise<any> {
  for (const u of FFMPEG_ESM_URLS) {
    try {
      const mod = await (new Function("u", "return import(u)") as (u: string) => Promise<any>)(u);
      return mod.FFmpeg;
    } catch {
      // 換下一個 CDN
    }
  }
  throw new Error("FFmpeg.wasm 載入失敗（CDN 無法連線，請檢查網路後重試）");
}

async function loadCore(ff: any): Promise<void> {
  let lastErr: unknown = null;
  for (const base of CORE_BASES) {
    try {
      await ff.load({
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
      });
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("FFmpeg 核心載入失敗");
}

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
    FFmpegClass = await loadFfmpegClass();
  }
  if (!ffmpegInstance) ffmpegInstance = new FFmpegClass();
  if (!loaded) {
    onProgress(5, "載入 FFmpeg 核心（約 30MB，首次較慢）…");
    await loadCore(ffmpegInstance);
    loaded = true;
  }
  // L-16: progress 監聽器只註冊一次（舊版每次呼叫都重複註冊，進度回呼越積越多）；
  // 每次呼叫更新 currentOnProgress，讓進度回報給當次任務。
  currentOnProgress = onProgress;
  if (!progressBound) {
    ffmpegInstance.on("progress", ({ progress }: { progress: number }) => currentOnProgress?.(Math.round(progress * 100), "FFmpeg 編碼中…"));
    progressBound = true;
  }
  return ffmpegInstance;
}
