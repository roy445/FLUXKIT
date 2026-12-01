// 影片自動字幕引擎（瀏覽器端）：解碼音訊 → Whisper 辨識 → FFmpeg 燒錄/內嵌字幕
// 影片與音訊絕不上傳：辨識在瀏覽器端執行，燒錄用 FFmpeg.wasm。
// 畫質提升是 Lanczos 插值升頻 + hqdn3d 去噪 + unsharp 銳化 + CRF 18，
// 不是 AI 超解析度（見 src/lib/subtitles.ts 的誠實說明）。
// 燒錄濾鏡檢查：@ffmpeg/core 0.12.10 的建置設定含 --enable-libass，
// 且 wasm 內含 subtitles/ass 濾鏡（"Render text subtitles onto input video
// using the libass library."）。若執行期燒錄仍失敗（例如字體載入問題），
// 自動退回 mov_text 軟字幕 MP4，絕不假裝燒錄成功；呼叫端以 burnInUsed
// 判斷並如實告知使用者。

import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
import { fetchCjkFontBytes } from "./cjk-font";
import {
  toASS,
  toSRT,
  buildEnhanceFilter,
  mergeSegments,
  SUBTITLE_SIZE_PX,
  type SubtitleSegment,
  type EnhanceResolution,
  type SubtitlePosition,
  type SubtitleSizeKey,
} from "@/lib/subtitles";
import type { OutFile, ProgressFn } from "./image";

const SAMPLE_RATE = 16000;

export interface TranscribeOptions {
  model: "tiny" | "base";
  /** 必須明確指定（zh/en/ja/ko/yue）；Transformers.js 不會自動偵測語言 */
  language: string;
}

export interface BurnOptions {
  resolution: EnhanceResolution;
  denoise: boolean;
  /** 銳化強度 0–1.5 */
  sharpen: number;
  subtitleSize: SubtitleSizeKey;
  subtitlePosition: SubtitlePosition;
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

/** 以 Web Audio API 把影片音軌解碼為 16kHz 單聲道（Whisper 要求的輸入格式） */
export async function decodeAudio16kMono(file: File): Promise<Float32Array> {
  if (typeof window === "undefined" || typeof AudioContext === "undefined") {
    throw new Error("語音辨識需要在瀏覽器中執行");
  }
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const buf = await file.arrayBuffer();
    const audio = await ctx.decodeAudioData(buf);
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

/** 在 Web Worker 執行 Whisper 辨識；回傳整理過的時間軸片段 */
export async function transcribeVideo(
  file: File,
  opts: TranscribeOptions,
  onProgress: ProgressFn
): Promise<SubtitleSegment[]> {
  onProgress(2, "解碼影片音軌（16kHz 單聲道）…");
  const samples = await decodeAudio16kMono(file);
  if (samples.length < SAMPLE_RATE) {
    throw new Error("音訊太短或沒有聲音：請確認影片有說話的音軌");
  }
  const worker = new Worker("/whisper-worker.mjs", { type: "module" });
  const jobId = Math.random().toString(36).slice(2);
  try {
    const segments = await new Promise<SubtitleSegment[]>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent) => {
        const data = event.data ?? {};
        if (data.jobId !== jobId) return;
        if (data.type === "status") {
          const p = typeof data.progress === "number" ? data.progress : 0;
          const pct = data.stage === "loading-model" ? 5 + Math.round(p * 20) : 25 + Math.round(p * 65);
          onProgress(Math.min(95, pct), String(data.message ?? "辨識中…"));
        } else if (data.type === "done") {
          resolve(Array.isArray(data.segments) ? data.segments : []);
        } else if (data.type === "error") {
          reject(new Error(String(data.message ?? "語音辨識失敗")));
        }
      };
      worker.onerror = () => reject(new Error("Whisper Worker 啟動失敗（瀏覽器不支援 Module Worker 或模型 CDN 無法連線）"));
      onProgress(5, "載入 Whisper 模型（首次需下載，之後快取）…");
      worker.postMessage({ type: "transcribe", jobId, model: opts.model, language: opts.language, samples }, [samples.buffer]);
    });
    onProgress(96, "整理字幕時間軸…");
    const merged = mergeSegments(segments);
    if (merged.length === 0) {
      throw new Error("沒有辨識出語音：請確認影片音量與說話內容，或改選正確的語言後重試");
    }
    onProgress(100, `辨識完成，共 ${merged.length} 句字幕`);
    return merged;
  } finally {
    worker.terminate();
  }
}

async function softSubtitle(
  ff: any,
  inputName: string,
  enhanceFilter: string,
  language: string,
  onProgress: ProgressFn
): Promise<{ name: string; blob: Blob }> {
  const outName = "subtitled_soft.mp4";
  // 無畫質提升時先試 copy（最快）；需要升頻/去噪/銳化時必須重編碼，絕不能用 copy 偷跑
  let exit = -1;
  if (!enhanceFilter) {
    exit = await ff.exec([
      "-i", inputName, "-i", "subs.srt",
      "-map", "0:v", "-map", "0:a", "-map", "1",
      "-c:v", "copy", "-c:a", "copy", "-c:s", "mov_text",
      "-metadata:s:s:0", `language=${language}`,
      outName,
    ]);
  }
  if (exit !== 0) {
    onProgress(85, "軟字幕 copy 失敗，改用重編碼…");
    const args: string[] = ["-i", inputName, "-i", "subs.srt"];
    if (enhanceFilter) args.push("-vf", enhanceFilter);
    args.push(
      "-map", "0:v", "-map", "0:a", "-map", "1",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-c:a", "aac", "-b:a", "128k", "-c:s", "mov_text",
      "-metadata:s:s:0", `language=${language}`,
      outName
    );
    exit = await ff.exec(args);
  }
  if (exit !== 0) throw new Error("FFmpeg 軟字幕匯出失敗（exit code " + exit + "）");
  const data = await ff.readFile(outName);
  return { name: outName, blob: new Blob([data as BlobPart], { type: "video/mp4" }) };
}

/**
 * 匯出：把編輯後的字幕燒錄進影片（主路徑），同時做畫質提升。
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
  const enhanceFilter = buildEnhanceFilter({ resolution: opts.resolution, denoise: opts.denoise, sharpen: opts.sharpen });
  const written: string[] = [];
  try {
    onProgress(5, "準備影片與字幕檔…");
    await ff.writeFile(inputName, await fetchFile(file));
    written.push(inputName);
    const assText = toASS(segments, {
      fontSize: SUBTITLE_SIZE_PX[opts.subtitleSize],
      position: opts.subtitlePosition,
      fontName: "Noto Sans TC",
    });
    await ff.writeFile("subs.ass", new TextEncoder().encode(assText));
    written.push("subs.ass");
    await ff.writeFile("subs.srt", new TextEncoder().encode(toSRT(segments)));
    written.push("subs.srt");
    // 中文字體（Noto Sans TC，OFL）：供 libass 渲染中文使用
    onProgress(10, "下載中文字體（Noto Sans TC，首次較慢）…");
    const fontBytes = await fetchCjkFontBytes();
    await ff.writeFile("NotoSansTC.ttf", fontBytes);
    written.push("NotoSansTC.ttf");

    if (opts.burnIn) {
      onProgress(20, "燒錄字幕並提升畫質（Lanczos 插值 + 去噪 + 銳化）…");
      const vf = enhanceFilter ? `${enhanceFilter},ass=subs.ass:fontsdir=/` : "ass=subs.ass:fontsdir=/";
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
        onProgress(100, "匯出完成");
        return {
          outs: [{ name: `${baseName(file.name)}_subtitled.mp4`, blob: new Blob([data as BlobPart], { type: "video/mp4" }) }],
          burnInUsed: true,
        };
      }
      // 燒錄失敗：退回軟字幕，並如實回報（不拋錯掩蓋、不假裝燒錄成功）
      onProgress(70, "燒錄失敗，改用可開關的軟字幕匯出…");
      const soft = await softSubtitle(ff, inputName, enhanceFilter, opts.language, onProgress);
      written.push(soft.name);
      onProgress(100, "匯出完成（軟字幕）");
      return { outs: [{ name: `${baseName(file.name)}_subtitled_soft.mp4`, blob: soft.blob }], burnInUsed: false };
    }

    onProgress(20, "內嵌軟字幕並提升畫質…");
    const soft = await softSubtitle(ff, inputName, enhanceFilter, opts.language, onProgress);
    written.push(soft.name);
    onProgress(100, "匯出完成");
    return { outs: [{ name: `${baseName(file.name)}_subtitled_soft.mp4`, blob: soft.blob }], burnInUsed: false };
  } finally {
    for (const n of written) await ff.deleteFile(n).catch(() => {});
  }
}
