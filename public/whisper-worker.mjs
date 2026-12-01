// Whisper 語音辨識 Web Worker（module worker，由 src/lib/engine/subtitles.ts 呼叫）
// 影片與音訊絕不上傳：OpenAI Whisper（MIT）經 Transformers.js 在瀏覽器端執行，
// 模型檔（onnx-community/whisper-tiny 約 39MB、whisper-base 約 74MB）首次從
// Hugging Face Hub 下載後由瀏覽器快取。
//
// 重要：Transformers.js 沒有 Whisper 語言自動偵測。不指定語言時預設為英文，
// 非英文語音可能被翻成英文或辨識錯誤。因此主執行緒「必須」傳入明確語言
// （zh/en/ja/ko/yue），這裡不接受 "auto"，收到 auto 一律視為程式錯誤並回報。
//
// 通訊協定（postMessage）：
//   收到 { type: "transcribe", model: "tiny"|"base", language: "zh"|..., samples: Float32Array, jobId }
//   回傳 { type: "status", jobId, stage, message } / { type: "partial", jobId, segments }
//        / { type: "done", jobId, segments } / { type: "error", jobId, message }
// 長音訊以 90 秒為區塊分段辨識，時間戳加上區塊偏移，逐段回傳 partial。

const TRANSFORMERS_URLS = [
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.3",
  "https://unpkg.com/@huggingface/transformers@3.7.3",
];

const MODEL_IDS = {
  tiny: "onnx-community/whisper-tiny",
  base: "onnx-community/whisper-base",
};

const SAMPLE_RATE = 16000;
const BLOCK_SECONDS = 90;

let transformersPromise = null;
let transcriberPromise = null;
let transcriberModel = null;

async function loadTransformers() {
  if (!transformersPromise) {
    transformersPromise = (async () => {
      let lastErr = null;
      for (const url of TRANSFORMERS_URLS) {
        try {
          return await import(/* @vite-ignore */ url);
        } catch (e) {
          lastErr = e;
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error("Transformers.js 載入失敗（CDN 無法連線）");
    })();
  }
  return transformersPromise;
}

async function getTranscriber(model, onProgress) {
  if (transcriberPromise && transcriberModel === model) return transcriberPromise;
  transcriberModel = model;
  transcriberPromise = (async () => {
    const { pipeline, env } = await loadTransformers();
    // 模型只從遠端 Hub 載入，不讀取本機快取以外的來源
    env.allowLocalModels = false;
    // WebGPU 優先（支援時快數倍），不支援或失敗時退回 WASM
    let device = "wasm";
    try {
      if (typeof navigator !== "undefined" && navigator.gpu) {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) device = "webgpu";
      }
    } catch {
      device = "wasm";
    }
    try {
      return await pipeline("automatic-speech-recognition", MODEL_IDS[model], {
        device,
        progress_callback: (p) => {
          if (p && p.status === "progress" && typeof p.progress === "number") {
            onProgress({ stage: "loading-model", progress: p.progress, message: `下載 Whisper 模型中… ${Math.round(p.progress * 100)}%` });
          }
        },
      });
    } catch (e) {
      if (device === "webgpu") {
        return await pipeline("automatic-speech-recognition", MODEL_IDS[model], {
          device: "wasm",
          progress_callback: (p) => {
            if (p && p.status === "progress" && typeof p.progress === "number") {
              onProgress({ stage: "loading-model", progress: p.progress, message: `下載 Whisper 模型中… ${Math.round(p.progress * 100)}%` });
            }
          },
        });
      }
      throw e;
    }
  })();
  return transcriberPromise;
}

function toSegments(chunks, offsetSeconds) {
  const segments = [];
  for (const c of chunks ?? []) {
    const text = String(c.text ?? "").trim();
    if (!text) continue;
    const ts = c.timestamp ?? null;
    const start = Array.isArray(ts) ? Number(ts[0]) || 0 : 0;
    const end = Array.isArray(ts) ? Number(ts[1]) || start : start;
    segments.push({ start: start + offsetSeconds, end: end + offsetSeconds, text });
  }
  return segments;
}

self.onmessage = async (event) => {
  const data = event.data ?? {};
  const jobId = data.jobId ?? "";
  const post = (msg) => self.postMessage({ jobId, ...msg });
  try {
    if (data.type !== "transcribe") return;
    const model = data.model === "tiny" ? "tiny" : "base";
    const language = String(data.language ?? "");
    if (!["zh", "en", "ja", "ko", "yue"].includes(language)) {
      throw new Error("未指定辨識語言：請選擇影片說話的語言（中文/英文/日文/韓文/廣東話）");
    }
    const samples = data.samples;
    if (!(samples instanceof Float32Array) || samples.length === 0) {
      throw new Error("沒有可辨識的音訊：影片可能沒有音軌");
    }
    const transcriber = await getTranscriber(model, (p) => post({ type: "status", ...p }));
    const totalSeconds = samples.length / SAMPLE_RATE;
    const blockSamples = BLOCK_SECONDS * SAMPLE_RATE;
    const allSegments = [];
    const blocks = Math.max(1, Math.ceil(samples.length / blockSamples));
    for (let b = 0; b < blocks; b++) {
      const offset = b * BLOCK_SECONDS;
      const slice = samples.slice(b * blockSamples, Math.min(samples.length, (b + 1) * blockSamples));
      post({
        type: "status",
        stage: "transcribing",
        progress: blocks === 1 ? 0 : b / blocks,
        message: blocks > 1 ? `辨識中：第 ${b + 1}/${blocks} 段（共 ${Math.round(totalSeconds)} 秒）` : "辨識語音中…",
      });
      // 語言必須明確傳入（見檔頭說明）；task 固定 transcribe，絕不翻譯。
      const result = await transcriber(slice, {
        language,
        task: "transcribe",
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
      });
      const segments = toSegments(result.chunks, offset);
      allSegments.push(...segments);
      post({ type: "partial", segments: allSegments.slice() });
    }
    post({ type: "done", segments: allSegments });
  } catch (e) {
    post({ type: "error", message: e instanceof Error ? e.message : "語音辨識失敗" });
  }
};
