// 影片自動字幕引擎（瀏覽器端，vid-subtitles 專用）：解碼音訊 → 辨識 → FFmpeg 燒錄/內嵌字幕
// 影片與音訊絕不上傳：辨識在瀏覽器端執行，燒錄用 FFmpeg.wasm。
// 本工具只做字幕：匯出維持原片解析度，不升頻、不去噪、不銳化（畫質提升是
// 另一個工具 vid-enhance）。重編碼用 libx264 CRF 18，避免畫質損失。
// 燒錄濾鏡檢查：@ffmpeg/core 0.12.10 的建置設定含 --enable-libass，
// 且 wasm 內含 subtitles/ass 濾鏡（"Render text subtitles onto input video
// using the libass library."）。若執行期燒錄仍失敗（例如字體載入問題），
// 自動退回 mov_text 軟字幕 MP4，絕不假裝燒錄成功；呼叫端以 burnInUsed
// 判斷並如實告知使用者。
// 進度一律 0–100：worker 回報已正規化，這裡再以 mapWorkerStageProgress 對應
// 階段區間並夾限；進度訊息只用純文字，絕不在字串裡放百分比數字。

import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
import { fetchCjkFontBytes } from "./cjk-font";
import {
  toASS,
  toSRT,
  clampProgress,
  mapWorkerStageProgress,
  mergeSegments,
  resolveWhisperLanguage,
  needsTraditionalConversion,
  convertSegmentsToTraditional,
  subtitleTrackLanguage,
  SUBTITLE_SIZE_PX,
  type SubtitleSegment,
  type SubtitlePosition,
  type SubtitleSizeKey,
} from "@/lib/subtitles";
import type { OutFile, ProgressFn } from "./image";

const SAMPLE_RATE = 16000;

export interface TranscribeOptions {
  model: "tiny" | "base";
  /** 介面語言碼（zh-TW/zh-CN/en/ja/ko/yue/fr/de/es/it/pt/ru）；必須明確指定，不會自動偵測語言 */
  language: string;
  /** 錯誤訊息裡的檔案稱呼：影片字幕用「影片」（預設），音檔逐字稿用「音檔」 */
  mediaLabel?: "影片" | "音檔";
}

// 繁體轉換（OpenCC cn → tw，台灣標準）：辨識輸出通常是簡體，選繁體中文時
// 在顯示前逐句轉換。CDN 動態載入（jsDelivr → unpkg），與 Transformers.js /
// FFmpeg 相同慣例，不加 npm 依賴。實測驗證：opencc-js@1.4.2 dist/esm/full.js，
// 預設匯出含 Converter；学习→學習、头发→頭髮、简体中文→簡體中文、已是繁體不變。
const OPENCC_URLS = [
  "https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/esm/full.js",
  "https://unpkg.com/opencc-js@1.4.2/dist/esm/full.js",
];

let traditionalConverterPromise: Promise<(text: string) => string> | null = null;

export function loadTraditionalConverter(): Promise<(text: string) => string> {
  if (!traditionalConverterPromise) {
    traditionalConverterPromise = (async () => {
      for (const url of OPENCC_URLS) {
        try {
          const mod = await (new Function("u", "return import(u)") as (u: string) => Promise<any>)(url);
          const OpenCC = mod?.default ?? mod;
          const convert = OpenCC?.Converter?.({ from: "cn", to: "tw" });
          if (typeof convert === "function") return convert as (text: string) => string;
        } catch {
          // 換下一個 CDN
        }
      }
      throw new Error("繁體轉換載入失敗，請重試或先用簡體");
    })();
  }
  return traditionalConverterPromise;
}

export interface BurnOptions {
  subtitleSize: SubtitleSizeKey;
  subtitlePosition: SubtitlePosition;
  /** 字幕文字顏色（#RRGGBB）；未設定 = 白色 */
  subtitleColour?: string;
  /** true：燒錄進畫面；false：mov_text 軟字幕軌（播放器可開關） */
  burnIn: boolean;
  /** 字幕軌語言代碼（僅軟字幕 metadata 用） */
  language: string;
}

export interface BurnResult {
  outs: OutFile[];
  /** 燒錄是否真的成功；false 表示已退回軟字幕 */
  burnInUsed: boolean;
}

function baseName(name: string) {
  return name.replace(/\.[^.]+$/, "");
}

/** 以 Web Audio API 把影片音軌解碼為 16kHz 單聲道（辨識模型要求的輸入格式） */
export async function decodeAudio16kMono(file: File): Promise<Float32Array> {
  if (typeof window === "undefined" || typeof AudioContext === "undefined") {
    throw new Error("語音辨識需要在瀏覽器中執行");
  }
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const buf = await file.arrayBuffer();
    let audio: AudioBuffer;
    try {
      audio = await ctx.decodeAudioData(buf);
    } catch {
      throw new Error(`「${file.name}」無法讀取，請換一個可以正常播放的檔案再試，沒有扣點`);
    }
    const out = new Float32Array(audio.length);
    if (audio.numberOfChannels === 1) {
      out.set(audio.getChannelData(0));
    } else {
      const channels: Float32Array[] = [];
      for (let c = 0; c < audio.numberOfChannels; c++) channels.push(audio.getChannelData(c));
      for (let i = 0; i < audio.length; i++) {
        let sum = 0;
        for (const ch of channels) sum += ch[i];
        out[i] = sum / channels.length;
      }
    }
    return out;
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** 在 Web Worker 執行語音辨識；回傳整理過的時間軸片段 */
export async function transcribeVideo(
  file: File,
  opts: TranscribeOptions,
  onProgress: ProgressFn
): Promise<SubtitleSegment[]> {
  // 先驗證語言（不支援的語言直接拒絕，不下載模型）
  resolveWhisperLanguage(opts.language);
  onProgress(2, "準備中…");
  const samples = await decodeAudio16kMono(file);
  if (samples.length < SAMPLE_RATE) {
    throw new Error(`音訊太短或沒有聲音：請確認${opts.mediaLabel ?? "影片"}有說話的聲音，沒有扣點`);
  }
  const worker = new Worker("/whisper-worker.mjs", { type: "module" });
  const jobId = Math.random().toString(36).slice(2);
  try {
    const segments = await new Promise<SubtitleSegment[]>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent) => {
        const data = event.data ?? {};
        if (data.jobId !== jobId) return;
        if (data.type === "status") {
          // worker 進度已正規化為 0–100；這裡只做階段對應與夾限，
          // 訊息一律用純文字，不採用 worker 傳來的字串（防禦：絕不顯示百分比數字）。
          const pct = mapWorkerStageProgress(String(data.stage ?? ""), typeof data.progress === "number" ? data.progress : 0);
          onProgress(clampProgress(pct), data.stage === "loading-model" ? "下載中…" : "辨識中…");
        } else if (data.type === "done") {
          resolve(Array.isArray(data.segments) ? data.segments : []);
        } else if (data.type === "error") {
          reject(new Error(String(data.message ?? "語音辨識失敗")));
        }
      };
      worker.onerror = () => reject(new Error("語音辨識啟動失敗，請檢查網路後重試"));
      onProgress(5, "下載中…");
      worker.postMessage({ type: "transcribe", jobId, model: opts.model, language: opts.language, samples }, [samples.buffer]);
    });
    onProgress(96, "辨識中…");
    const merged = mergeSegments(segments);
    if (merged.length === 0) {
      throw new Error(`沒有辨識出語音：請確認${opts.mediaLabel ?? "影片"}音量與說話內容，或改選正確的語言後重試，沒有扣點`);
    }
    // 繁體中文：辨識輸出通常是簡體，在顯示前逐句轉為繁體。
    // 轉換載入失敗時直接拋錯，絕不默默輸出簡體。
    let finalSegments = merged;
    if (needsTraditionalConversion(opts.language)) {
      onProgress(97, "辨識中…");
      const convert = await loadTraditionalConverter();
      finalSegments = convertSegmentsToTraditional(merged, convert);
    }
    onProgress(100, "完成");
    return finalSegments;
  } finally {
    worker.terminate();
  }
}

async function softSubtitle(
  ff: any,
  inputName: string,
  language: string,
  onProgress: ProgressFn
): Promise<{ name: string; blob: Blob }> {
  const outName = "subtitled_soft.mp4";
  // 軟字幕軌語言：用使用者選的語言變體對應的 ISO 代碼（繁體/簡體中文皆為 zho）
  const trackLang = subtitleTrackLanguage(language);
  // 先試 copy（最快，畫面完全不動）；copy 失敗才重編碼
  let exit = await ff.exec([
    "-i", inputName, "-i", "subs.srt",
    "-map", "0:v", "-map", "0:a", "-map", "1",
    "-c:v", "copy", "-c:a", "copy", "-c:s", "mov_text",
    "-metadata:s:s:0", `language=${trackLang}`,
    outName,
  ]);
  if (exit !== 0) {
    onProgress(85, "匯出中…");
    exit = await ff.exec([
      "-i", inputName, "-i", "subs.srt",
      "-map", "0:v", "-map", "0:a", "-map", "1",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-c:a", "aac", "-b:a", "128k", "-c:s", "mov_text",
      "-metadata:s:s:0", `language=${trackLang}`,
      outName,
    ]);
  }
  if (exit !== 0) throw new Error("FFmpeg 軟字幕匯出失敗（exit code " + exit + "）");
  const data = await ff.readFile(outName);
  return { name: outName, blob: new Blob([data as BlobPart], { type: "video/mp4" }) };
}

/**
 * 匯出：把編輯後的字幕燒錄進影片（主路徑）。只做字幕，不做畫質提升：
 * 解析度維持原片，燒錄重編碼用 libx264 CRF 18。
 * 燒錄失敗時自動退回 mov_text 軟字幕並回報 burnInUsed=false，絕不靜默假裝成功。
 */
export async function burnSubtitles(
  file: File,
  segments: SubtitleSegment[],
  opts: BurnOptions,
  onProgress: ProgressFn
): Promise<BurnResult> {
  if (!segments || segments.length === 0) throw new Error("沒有字幕可匯出：請先辨識或手動新增字幕");
  const ff = await getFFmpeg(onProgress);
  const inputName = "input" + (file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : ".mp4");
  const written: string[] = [];
  try {
    onProgress(5, "準備中…");
    await ff.writeFile(inputName, await fetchFile(file));
    written.push(inputName);
    const assText = toASS(segments, {
      fontSize: SUBTITLE_SIZE_PX[opts.subtitleSize],
      position: opts.subtitlePosition,
      fontName: "Noto Sans TC",
      primaryColour: opts.subtitleColour,
    });
    await ff.writeFile("subs.ass", new TextEncoder().encode(assText));
    written.push("subs.ass");
    await ff.writeFile("subs.srt", new TextEncoder().encode(toSRT(segments)));
    written.push("subs.srt");
    // 中文字體（OFL）：供字幕渲染中文使用
    onProgress(10, "下載中…");
    const fontBytes = await fetchCjkFontBytes();
    await ff.writeFile("NotoSansTC.ttf", fontBytes);
    written.push("NotoSansTC.ttf");

    if (opts.burnIn) {
      onProgress(20, "加入字幕中…");
      const vf = "ass=subs.ass:fontsdir=/";
      const outName = "subtitled.mp4";
      const exit = await ff.exec([
        "-i", inputName, "-vf", vf,
        "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-c:a", "aac", "-b:a", "128k",
        outName,
      ]);
      if (exit === 0) {
        const data = await ff.readFile(outName);
        written.push(outName);
        onProgress(100, "完成");
        return {
          outs: [{ name: `${baseName(file.name)}_subtitled.mp4`, blob: new Blob([data as BlobPart], { type: "video/mp4" }) }],
          burnInUsed: true,
        };
      }
      // 燒錄失敗：退回軟字幕，並如實回報（不拋錯掩蓋、不假裝燒錄成功）
      onProgress(70, "加入字幕中…");
      const soft = await softSubtitle(ff, inputName, opts.language, onProgress);
      written.push(soft.name);
      onProgress(100, "完成");
      return { outs: [{ name: `${baseName(file.name)}_subtitled_soft.mp4`, blob: soft.blob }], burnInUsed: false };
    }

    onProgress(20, "加入字幕中…");
    const soft = await softSubtitle(ff, inputName, opts.language, onProgress);
    written.push(soft.name);
    onProgress(100, "完成");
    return { outs: [{ name: `${baseName(file.name)}_subtitled_soft.mp4`, blob: soft.blob }], burnInUsed: false };
  } finally {
    for (const n of written) await ff.deleteFile(n).catch(() => {});
  }
}
