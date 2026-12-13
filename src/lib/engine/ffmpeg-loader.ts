// FFmpeg.wasm 載入器：透過 CDN 動態 import，避免 Turbopack/webpack 打包 worker 問題
// L-16: 改由兩個 CDN 依序嘗試（unpkg 失敗時改用 jsDelivr）
// 關鍵修正：ff.load() 必須傳入 blob: classWorkerURL。舊版只傳 core/wasm 的 blob URL，
// FFmpeg 類別便改用 new Worker(new URL("./worker.js", import.meta.url))，
// import.meta.url 是 CDN 網址，跨域 Worker 會被瀏覽器阻擋
// （Failed to construct 'Worker': Script at 'https://unpkg.com/.../worker.js'
// cannot be accessed from origin ...），導致所有影片工具在正式站完全無法使用。
// 因此 worker.js 也要從「同一個 CDN」下載成 blob URL 再傳入；取不到就換下一個 CDN。
const FFMPEG_ESM_BASES = [
  "https://unpkg.com/@ffmpeg/ffmpeg@0.12.15/dist/esm",
  "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm",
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
// 成功載入 ESM 的 CDN（決定 worker.js / core 優先用哪一組配對）
let ffmpegEsmBase: string | null = null;

async function loadFfmpegClass(): Promise<any> {
  for (const base of FFMPEG_ESM_BASES) {
    try {
      const mod = await (new Function("u", "return import(u)") as (u: string) => Promise<any>)(`${base}/index.js`);
      ffmpegEsmBase = base;
      return mod.FFmpeg;
    } catch {
      // 換下一個 CDN
    }
  }
  throw new Error("影片處理引擎載入失敗，請檢查網路後重試");
}

/**
 * 載入 FFmpeg 核心。ff.load() 一定帶上 blob: classWorkerURL，
 * 絕不讓它退回 CDN 跨域的 worker.js。worker 與 core 必須來自同一組 CDN；
 * 任一檔案取不到就整組換下一個 CDN。
 *
 * 關鍵：worker.js 是 ESM，開頭 import "./const.js" / "./errors.js"。
 * 直接把 worker.js 做成 blob URL 當 classWorkerURL 時，相對匯入會對著
 * blob: 解析成 blob:<origin>/const.js——不存在的 blob——worker 啟動即
 * onerror，ff.load() 永遠不 resolve（卡在 5%「下載中…」），且 FFmpeg
 * 類別不會把這個失敗 reject 出來。實測：原版 worker blob 25ms 內
 * onerror、ff.load() 90 秒逾時；改寫後 <1 秒載入完成。
 * 因此先把 const.js / errors.js 也做成 blob URL，再把 worker.js 原始碼
 * 裡的兩個相對匯入改寫成 blob URL，worker 就不再有相對匯入。
 * 改寫不到（上游改了匯入路徑）就丟錯，讓外層換下一個 CDN / 報錯，
 * 絕不靜默用壞掉的 worker。
 */
/** 純函式：把 worker.js 裡的相對匯入改寫成 blob URL（可單元測試）。 */
export function rewriteWorkerImports(src: string, constURL: string, errorsURL: string): string {
  if (!src.includes("./const.js") || !src.includes("./errors.js")) {
    throw new Error("worker.js 匯入路徑已變更，無法修補");
  }
  return src
    .replaceAll(`"./const.js"`, `"${constURL}"`)
    .replaceAll(`'./const.js'`, `'${constURL}'`)
    .replaceAll(`"./errors.js"`, `"${errorsURL}"`)
    .replaceAll(`'./errors.js'`, `'${errorsURL}'`);
}

async function buildWorkerURL(base: string): Promise<string> {
  const constURL = await toBlobURL(`${base}/const.js`, "text/javascript");
  const errorsURL = await toBlobURL(`${base}/errors.js`, "text/javascript");
  const res = await fetch(`${base}/worker.js`);
  if (!res.ok) throw new Error(`worker.js 下載失敗 (${res.status})`);
  const fixed = rewriteWorkerImports(await res.text(), constURL, errorsURL);
  return URL.createObjectURL(new Blob([fixed], { type: "text/javascript" }));
}

export async function loadCore(ff: any): Promise<void> {
  const order = ffmpegEsmBase === FFMPEG_ESM_BASES[1] ? [1, 0] : [0, 1];
  let lastErr: unknown = null;
  for (const i of order) {
    try {
      const classWorkerURL = await buildWorkerURL(FFMPEG_ESM_BASES[i]);
      await ff.load({
        classWorkerURL,
        coreURL: await toBlobURL(`${CORE_BASES[i]}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${CORE_BASES[i]}/ffmpeg-core.wasm`, "application/wasm"),
      });
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("影片處理引擎載入失敗，請檢查網路後重試");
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
    onProgress(3, "準備中…");
    FFmpegClass = await loadFfmpegClass();
  }
  if (!ffmpegInstance) ffmpegInstance = new FFmpegClass();
  if (!loaded) {
    onProgress(5, "下載中…");
    await loadCore(ffmpegInstance);
    loaded = true;
  }
  // L-16: progress 監聽器只註冊一次（舊版每次呼叫都重複註冊，進度回呼越積越多）；
  // 每次呼叫更新 currentOnProgress，讓進度回報給當次任務。
  // FFmpeg 回報的 progress 是 0–1 小數，乘 100 才是百分比（與字幕辨識的
  // 0–100 百分比來源不同，這裡的 *100 是正確的，不要「修正」它）。
  currentOnProgress = onProgress;
  if (!progressBound) {
    ffmpegInstance.on("progress", ({ progress }: { progress: number }) => currentOnProgress?.(Math.round(progress * 100), "處理中…"));
    progressBound = true;
  }
  return ffmpegInstance;
}
