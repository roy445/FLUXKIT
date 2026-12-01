// Whisper 語音辨識 Web Worker（module worker，由 src/lib/engine/subtitles.ts 呼叫）
// 影片與音訊絕不上傳：OpenAI Whisper（MIT）經 Transformers.js 在瀏覽器端執行，
// 模型檔（onnx-community/whisper-tiny 約 39MB、whisper-base 約 74MB）首次從
// Hugging Face Hub 下載後由瀏覽器快取。
//
// 重要：Transformers.js 沒有 Whisper 語言自動偵測。不指定語言時預設為英文，
// 非英文語音可能被翻成英文或辨識錯誤。因此主執行緒「必須」傳入明確語言
// （zh-TW/zh-CN/en/ja/ko/yue/fr/de/es/it/pt/ru），這裡不接受 "auto"。
// 介面語言 → Whisper 語言碼：Whisper 只有一個中文碼 "zh"，繁體與簡體共用它
// （繁簡差異在辨識後由主執行緒轉換）；其餘皆為 Whisper 支援的語言碼。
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

// 進度正規化：Transformers.js 的 progress_callback 給的是 0–100 的百分比
// （例如 85.75），不是 0–1 小數。舊版在這裡又乘 100，得到 8575%。
// 一律在源頭轉成 0–100 整數；message 只寫純文字，絕不帶百分比數字。
function toPct(v) {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  const pct = v > 1 ? v : v * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

let transformersPromise = null;
let transcriberPromise = null;
let transcriberModel = null;

async function loadTransformers() {
  if (!transformersPromise) {
    transformersPromise = (async () => {
      for (const url of TRANSFORMERS_URLS) {
        try {
          return await import(/* @vite-ignore */ url);
        } catch {
          // 換下一個 CDN
        }
      }
      // 錯誤訊息會直接顯示給使用者，只寫白話，不帶技術細節
      throw new Error("下載失敗，請檢查網路後重試");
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
            onProgress({ stage: "loading-model", progress: toPct(p.progress), message: "下載中…" });
          }
        },
      });
    } catch (e) {
      if (device === "webgpu") {
        return await pipeline("automatic-speech-recognition", MODEL_IDS[model], {
          device: "wasm",
          progress_callback: (p) => {
            if (p && p.status === "progress" && typeof p.progress === "number") {
              onProgress({ stage: "loading-model", progress: toPct(p.progress), message: "下載中…" });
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
    const WHISPER_LANGUAGE_MAP = {
      "zh-TW": "zh", "zh-CN": "zh",
      en: "en", ja: "ja", ko: "ko", yue: "yue",
      fr: "fr", de: "de", es: "es", it: "it", pt: "pt", ru: "ru",
    };
    const language = WHISPER_LANGUAGE_MAP[String(data.language ?? "")];
    if (!language) {
      throw new Error("請選擇影片說話的語言");
    }
    const samples = data.samples;
    if (!(samples instanceof Float32Array) || samples.length === 0) {
      throw new Error("沒有可辨識的音訊：影片可能沒有音軌");
    }
    const transcriber = await getTranscriber(model, (p) => post({ type: "status", ...p }));
    const blockSamples = BLOCK_SECONDS * SAMPLE_RATE;
    const allSegments = [];
    const blocks = Math.max(1, Math.ceil(samples.length / blockSamples));
    for (let b = 0; b < blocks; b++) {
      const offset = b * BLOCK_SECONDS;
      const slice = samples.slice(b * blockSamples, Math.min(samples.length, (b + 1) * blockSamples));
      post({
        type: "status",
        stage: "transcribing",
        progress: toPct(blocks === 1 ? 0 : b / blocks),
        message: "辨識中…",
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
