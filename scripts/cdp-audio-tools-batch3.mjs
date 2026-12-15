// CDP verification for audio-tools batch 3 (2026-12-15):
// aud-transcript, aud-denoise, aud-voice, aud-waveform.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on :3107
// (e.g. `DATABASE_URL=<dummy> npx next start -p 3107` after `npm run build`).
// Usage: node scripts/cdp-audio-tools-batch3.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing, denoise,
//   denoise390, voice, waveform, waveform390, transcript, transcript390,
//   reject.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked with the same shapes the real APIs return; real
// charging still needs Wei on the live site. FFmpeg.wasm CDN requests are
// intercepted and served from local copies of the same CDN bytes (sandbox
// Chromium has no egress; encoding behaviour is identical).
// Transcript: the speech-recognition worker itself is MOCKED (the sandbox
// cannot download the recognition model) — it returns fixed segments, and
// the Traditional-Chinese converter CDN module is served a tiny local stub.
// Everything else is real: upload validation, duration limit, language
// selection, progress/job flow, editable transcript, timestamp toggle,
// TXT/SRT download contents, and exactly-one-jobs-POST charging path.
// Fixtures are REAL audio generated with the ffmpeg CLI below: sine+noise
// (denoise), a 220Hz tone (voice pitch measurement), a >30min clip
// (transcript limit) and a garbage .txt — never empty fixtures.
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3107";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9234;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch3`;
mkdirSync(TEST_DIR, { recursive: true });

// ---------- 真實 fixture（ffmpeg CLI 產生） ----------
const NOISY = `${TEST_DIR}/noisy.wav`;
if (!existsSync(NOISY)) {
  execFileSync("ffmpeg", ["-y", "-v", "error",
    "-f", "lavfi", "-i", "sine=frequency=440:d=4",
    "-f", "lavfi", "-i", "anoisesrc=d=4:c=white:a=0.25",
    "-filter_complex", "[0]volume=0.5[s];[s][1]amix=inputs=2:normalize=0",
    "-ar", "44100", "-ac", "1", NOISY,
  ], { stdio: "ignore" });
}
const TONE = `${TEST_DIR}/tone220.wav`;
if (!existsSync(TONE)) {
  execFileSync("ffmpeg", ["-y", "-v", "error",
    "-f", "lavfi", "-i", "sine=frequency=220:d=3",
    "-af", "volume=0.7", "-ar", "44100", "-ac", "1", TONE,
  ], { stdio: "ignore" });
}
const LONG = `${TEST_DIR}/long.mp3`;
if (!existsSync(LONG)) {
  execFileSync("ffmpeg", ["-y", "-v", "error",
    "-f", "lavfi", "-i", "sine=frequency=440:d=1805",
    "-ar", "8000", "-ac", "1", "-b:a", "16k", LONG,
  ], { stdio: "ignore" });
}
writeFileSync(`${TEST_DIR}/bad.txt`, "這不是音檔\n隨便寫寫\n");
console.log(`fixtures in ${TEST_DIR}`);

// ---------- FFmpeg CDN 本地攔截 + 逐字稿轉換模組 stub ----------
const FFMPEG_LOCAL_DIR = process.env.FFMPEG_LOCAL_DIR ?? `${process.env.HOME}/workspace/fluxkit-cdp/ffmpeg-local`;
const FFMPEG_LOCAL_FILES = ["index.js", "classes.js", "const.js", "errors.js", "types.js", "utils.js", "worker.js", "ffmpeg-core.js", "ffmpeg-core.wasm"];
const FFMPEG_LOCAL = new Map();
for (const f of FFMPEG_LOCAL_FILES) {
  const full = `${FFMPEG_LOCAL_DIR}/${f}`;
  if (existsSync(full)) FFMPEG_LOCAL.set(f, full);
}
console.log(`ffmpeg local cache: ${FFMPEG_LOCAL.size}/${FFMPEG_LOCAL_FILES.length} files`);
const OPENCC_STUB = `export default { Converter: () => (t) => t.replaceAll("这", "這").replaceAll("话", "話") .replaceAll("测试", "測試").replaceAll("里", "裡") };`;
function localFor(url) {
  try {
    const base = new URL(url).pathname.split("/").pop() ?? "";
    return FFMPEG_LOCAL.get(base) ?? null;
  } catch { return null; }
}
function mimeFor(file) {
  if (file.endsWith(".wasm")) return "application/wasm";
  return "text/javascript";
}

const FESTIVAL = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 20, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {},
};
const MOCKS = {
  "/api/auth/me": { body: { user: { id: "cdp-user", email: "cdp@test.local", name: "測試使用者", role: "user", status: "active", planId: null, planSlug: "professional", planName: "PRO", canProMode: true, canAdvanced: true, maxFileSizeMb: 500, maxBatch: 20, dailyLimit: 200, balance: 1000, planExpiresAt: null, birthMonth: null, birthDay: null, birthdaySetAt: null, isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0 } } },
  "/api/features/public": { body: {
    photoCollage: { enabled: true, basePricePoints: 12, perPhotoPoints: 2, templates: [] },
    photoTemplates: { enabled: true, pricePoints: 12, templates: [] },
    newToolLabel: { enabled: true, windowDays: 14 },
    idPhoto: { enabled: true, pricePoints: 15 },
    qrCode: { enabled: true, pricePoints: 5 },
    palette: { enabled: true, pricePoints: 5 },
    imageText: { enabled: true, pricePoints: 8 },
    videoCrop: { enabled: true, pricePoints: 20 },
    videoReverse: { enabled: true, pricePoints: 20 },
    subtitleBurn: { enabled: true, pricePoints: 25 },
    videoThumbnail: { enabled: true, pricePoints: 10 },
    audioTranscript: { enabled: true, pricePoints: 30 },
    audioDenoise: { enabled: true, pricePoints: 15 },
    voiceChange: { enabled: true, pricePoints: 10 },
    audioWaveform: { enabled: true, pricePoints: 8 },
    aiOutpaint: { enabled: true, pricePoints: 50 },
  } },
  "/api/campaigns": { body: { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } } },
  "/api/festival": { body: FESTIVAL },
  "/api/schedules/active": { body: { banners: [], announcements: [], featuredCode: null, themeSchedule: null } },
  "/api/tools/popular": { body: { tools: [] } },
  "/api/jobs": { body: { jobs: [] } },
  "/api/plans": { body: { plans: [] } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
};

const PRICES = { "aud-transcript": 30, "aud-denoise": 15, "aud-voice": 10, "aud-waveform": 8 };
const MOCK_SCRIPT = `(() => {
  window.__CALLS__ = { jobsPost: {} };
  window.__BLOBS__ = [];
  const realCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (obj) => { if (obj instanceof Blob) window.__BLOBS__.push(obj); return realCreate(obj); };
  // 辨識 worker mock（沙箱無法下載辨識模型）：回傳固定片段（簡體，驗證繁體轉換路徑）。
  const RealWorker = window.Worker;
  window.Worker = function (url, opts) {
    if (String(url).includes("whisper-worker")) {
      const fake = {
        onmessage: null,
        onerror: null,
        postMessage(data) {
          setTimeout(() => {
            if (fake.onmessage) fake.onmessage({ data: { jobId: data.jobId, type: "status", stage: "transcribing", progress: 50 } });
            setTimeout(() => {
              if (fake.onmessage) fake.onmessage({ data: { jobId: data.jobId, type: "done", segments: [
                { start: 0, end: 2, text: "你好世界这是逐字稿测试" },
                { start: 4, end: 6, text: "第二句话在这里" },
              ] } });
            }, 300);
          }, 300);
        },
        terminate() {},
      };
      return fake;
    }
    return new RealWorker(url, opts);
  };
  const PRICES = ${JSON.stringify(PRICES)};
  const REAL = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = (init.method || "GET").toUpperCase();
    if (url.includes("/api/jobs") && method === "POST") {
      let toolId = "";
      try {
        const body = JSON.parse(init.body || "{}");
        toolId = body.toolId;
        window.__CALLS__.jobsPost[toolId] = (window.__CALLS__.jobsPost[toolId] || 0) + 1;
      } catch {}
      return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: PRICES[toolId] ?? 10 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/jobs") && method === "PATCH") {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const mocks = window.__FLUXKIT_MOCKS__ || {};
    for (const prefix of Object.keys(mocks)) {
      if (url.includes(prefix)) {
        const m = mocks[prefix];
        return new Response(JSON.stringify(m.body), { status: m.status ?? 200, headers: { "Content-Type": "application/json" } });
      }
    }
    return REAL(input, init);
  };
})();`;

class CDP {
  constructor(ws, onEvent) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      } else if (m.method && onEvent) {
        onEvent(m.method, m.params, m.sessionId).catch(() => {});
      }
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  const chrome = spawn(CHROME, [
    "--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox",
    "--disable-gpu", "--disable-dev-shm-usage",
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch3"),
  ], { stdio: "ignore" });
  try {
    let wsUrl = "";
    for (let i = 0; i < 180; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
        wsUrl = (await r.json()).webSocketDebuggerUrl;
        break;
      } catch { await sleep(500); }
    }
    if (!wsUrl) throw new Error("devtools did not come up");
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error("devtools websocket failed"));
      setTimeout(() => reject(new Error("websocket open timeout")), 10000);
    });
    const cdp = new CDP(ws, async (method, params, sessionId) => {
      if (method !== "Fetch.requestPaused" || !params) return;
      const { requestId, request } = params;
      if (request.url.includes("opencc-js")) {
        const buf = Buffer.from(OPENCC_STUB);
        await cdp.send("Fetch.fulfillRequest", {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: "Content-Type", value: "text/javascript" },
            { name: "Access-Control-Allow-Origin", value: "*" },
            { name: "Content-Length", value: String(buf.length) },
          ],
          body: buf.toString("base64"),
        }, sessionId).catch(() => {});
        return;
      }
      const local = localFor(request.url);
      if (!local) {
        await cdp.send("Fetch.continueRequest", { requestId }, sessionId).catch(() => {});
        return;
      }
      const buf = readFileSync(local);
      await cdp.send("Fetch.fulfillRequest", {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: "Content-Type", value: mimeFor(local) },
          { name: "Access-Control-Allow-Origin", value: "*" },
          { name: "Content-Length", value: String(buf.length) },
        ],
        body: buf.toString("base64"),
      }, sessionId).catch(() => {});
    });

    async function evaljs(sessionId, expression) {
      const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (r?.exceptionDetails) return { error: r.exceptionDetails.exception?.description || r.exceptionDetails.text || "evaluate error" };
      return { value: r?.result?.value };
    }
    async function openPage(url, width, height = 1000) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("DOM.enable", {}, sessionId);
      await cdp.send("Fetch.enable", { patterns: [
        { urlPattern: "*unpkg.com/@ffmpeg/*" },
        { urlPattern: "*cdn.jsdelivr.net/npm/@ffmpeg/*" },
        { urlPattern: "*opencc-js*" },
      ] }, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(MOCKS)}; window.__PAGE_ERRORS__ = []; window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message)));`,
      }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK_SCRIPT }, sessionId);
      await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
      return { targetId, sessionId };
    }
    const closePage = (p) => cdp.send("Target.closeTarget", { targetId: p.targetId }).catch(() => {});
    async function waitFor(sessionId, text, timeoutMs = 30000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(text)}) : false`);
        if (value) return true;
        await sleep(400);
      }
      return false;
    }
    async function uploadFile(sessionId, selector, file) {
      const { root } = await cdp.send("DOM.getDocument", {}, sessionId);
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector }, sessionId);
      if (!nodeId) throw new Error(`找不到上傳 input: ${selector}`);
      await cdp.send("DOM.setFileInputFiles", { nodeId, files: [file] }, sessionId);
    }
    async function clickButton(sessionId, text) {
      const { value } = await evaljs(sessionId, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView(); b.click(); return true; })()`);
      return value === true;
    }
    async function pageState(sessionId) {
      const { value } = await evaljs(sessionId, `({
        errors: window.__PAGE_ERRORS__ ? window.__PAGE_ERRORS__.length : -1,
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        calls: window.__CALLS__ || null,
        text: document.body ? document.body.innerText : "",
      })`);
      return value;
    }
    // 解碼頁面上的 <audio>（原音/結果）：回傳時長、RMS、過零率（≈2×基頻）、blob 大小
    async function analyzeAudio(sessionId, testId, timeoutMs = 240000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `(async () => {
          const a = document.querySelector('[data-testid="${testId}"]');
          if (!a || !a.src) return null;
          const buf = await (await fetch(a.src)).arrayBuffer();
          const ctx = new OfflineAudioContext(1, 44100, 44100);
          let decoded;
          try { decoded = await ctx.decodeAudioData(buf.slice(0)); } catch { return null; }
          const x = decoded.getChannelData(0);
          let sum = 0, zc = 0;
          for (let i = 0; i < x.length; i++) {
            sum += x[i] * x[i];
            if (i > 0 && (x[i - 1] < 0) !== (x[i] < 0)) zc++;
          }
          return {
            duration: decoded.duration,
            rms: Math.sqrt(sum / x.length),
            zcPerSec: zc / decoded.duration,
            bytes: buf.byteLength,
          };
        })()`);
        if (value) return value;
        await sleep(600);
      }
      return null;
    }

    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "音檔轉逐字稿");
      const st = await pageState(p.sessionId);
      check("/tools：列出四個新工具", ready && ["音訊降噪", "變聲", "波形圖產生"].every((t) => st.text.includes(t)));
      check("/tools：總數顯示 84 個工具", st.text.includes("84 個真實處理工具") || st.text.includes("共 84 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- denoise ----
    async function runDenoise(width, key) {
      const p = await openPage("/tools/audio/aud-denoise", width);
      await waitFor(p.sessionId, "上傳音檔", 60000);
      await uploadFile(p.sessionId, "input[type=file]", NOISY);
      const ready = await waitFor(p.sessionId, "原始音檔試聽");
      const before = await analyzeAudio(p.sessionId, "original-audio", 30000);
      await clickButton(p.sessionId, "強度");
      const clicked = await clickButton(p.sessionId, "開始降噪");
      check(`denoise${key}：可開始降噪（強度）`, ready && clicked);
      const after = await analyzeAudio(p.sessionId, "result-audio");
      check(`denoise${key}：輸出與輸入不同（bytes 不同）`,
        !!before && !!after && after.bytes !== before.bytes,
        before && after ? `in=${before.bytes}B out=${after.bytes}B` : "no result");
      check(`denoise${key}：噪音底降低（RMS 明顯下降）`,
        !!before && !!after && after.rms < before.rms * 0.85,
        before && after ? `rms ${before.rms.toFixed(4)} → ${after.rms.toFixed(4)}` : "no result");
      const st = await pageState(p.sessionId);
      check(`denoise${key}：前後兩個試聽播放器都在`, st.text.includes("原始音檔試聽") && st.text.includes("處理後試聽"));
      check(`denoise${key}：明講傳統演算法不是 AI`, st.text.includes("傳統演算法降噪，不是"));
      check(`denoise${key}：jobs POST aud-denoise ×1、無溢出、無頁面錯誤`,
        st.calls?.jobsPost?.["aud-denoise"] === 1 && st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors} ${JSON.stringify(st.calls)}`);
      await closePage(p);
    }
    if (wanted("denoise")) await runDenoise(1440, "");
    if (wanted("denoise390")) await runDenoise(390, "390");

    // ---- voice ----
    if (wanted("voice")) {
      const p = await openPage("/tools/audio/aud-voice", 1440);
      await waitFor(p.sessionId, "上傳音檔", 60000);
      await uploadFile(p.sessionId, "input[type=file]", TONE);
      await waitFor(p.sessionId, "原始音檔試聽");
      const before = await analyzeAudio(p.sessionId, "original-audio", 30000);
      // 自訂 0 半音：原聲擋下、不建立任務
      await clickButton(p.sessionId, "自訂音調");
      await evaljs(p.sessionId, `(() => {
        const el = document.querySelector("#voice-semitones");
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, "0");
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })()`);
      const zeroWarned = await waitFor(p.sessionId, "0 半音是原聲");
      let st = await pageState(p.sessionId);
      check("voice：自訂 0 半音擋下並明講原聲、無任務", zeroWarned && !st.calls?.jobsPost?.["aud-voice"], JSON.stringify(st.calls));
      // 花栗鼠 +7：220Hz → 約 330Hz，長度不變
      await clickButton(p.sessionId, "花栗鼠");
      const clicked = await clickButton(p.sessionId, "開始變聲");
      check("voice：可開始變聲（花栗鼠）", clicked);
      const after = await analyzeAudio(p.sessionId, "result-audio");
      check("voice：音高真的變高（過零率 ≈ 220×2 → 330×2）",
        !!before && !!after && after.zcPerSec > before.zcPerSec * 1.35 && after.zcPerSec < before.zcPerSec * 1.65,
        before && after ? `zc/s ${before.zcPerSec.toFixed(0)} → ${after.zcPerSec.toFixed(0)}` : "no result");
      check("voice：長度保留（約 3 秒）",
        !!after && Math.abs(after.duration - 3) < 0.35,
        after ? `d=${after.duration.toFixed(2)}` : "no result");
      // 機器人預設：afftfilt 電子音效真的執行、輸出與原聲不同
      await clickButton(p.sessionId, "機器人");
      await clickButton(p.sessionId, "開始變聲");
      // 等結果換成機器人輸出（RMS 與花栗鼠正弦明顯不同）再量測，避免量到舊結果
      let robot = null;
      for (let i = 0; i < 60 && !robot; i++) {
        const cur = await analyzeAudio(p.sessionId, "result-audio", 5000);
        if (cur && after && Math.abs(cur.rms - after.rms) > 0.01) robot = cur;
        else await sleep(500);
      }
      check("voice：機器人預設真的執行（輸出 bytes/RMS 與原聲不同、長度保留）",
        !!before && !!robot && Math.abs(robot.rms - before.rms) > 0.01 && Math.abs(robot.duration - 3) < 0.35,
        robot ? `bytes=${robot.bytes} rms=${robot.rms.toFixed(4)} d=${robot.duration.toFixed(2)}` : `no robot result; chipmunk rms=${after?.rms?.toFixed(4)} bytes=${after?.bytes}`);
      st = await pageState(p.sessionId);
      check("voice：jobs POST aud-voice ×2（花栗鼠+機器人各一）、無頁面錯誤",
        st.calls?.jobsPost?.["aud-voice"] === 2 && st.errors === 0, JSON.stringify(st.calls));
      await closePage(p);
    }

    // ---- waveform ----
    async function runWaveform(width, key) {
      const p = await openPage("/tools/audio/aud-waveform", width);
      await waitFor(p.sessionId, "上傳音檔", 60000);
      await uploadFile(p.sessionId, "input[type=file]", TONE);
      const ready = await waitFor(p.sessionId, "波形圖預覽");
      await sleep(800);
      const { value: preview } = await evaljs(p.sessionId, `(() => {
        const c = document.querySelector('[data-testid="waveform-preview"]');
        if (!c) return null;
        const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let painted = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted++;
        return { w: c.width, h: c.height, painted };
      })()`);
      check(`waveform${key}：預覽畫布 1200×400 且非空白`,
        ready && !!preview && preview.w === 1200 && preview.h === 400 && preview.painted > 5000,
        preview ? `${preview.w}x${preview.h} painted=${preview.painted}` : "no canvas");
      const clicked = await clickButton(p.sessionId, "匯出波形圖");
      check(`waveform${key}：可匯出`, clicked);
      const deadline = Date.now() + 60000;
      let imgMeta = null;
      while (Date.now() < deadline) {
        const { value } = await evaljs(p.sessionId, `(() => { const img = document.querySelector('[data-testid="result-image"]'); return img && img.complete && img.naturalWidth > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : null; })()`);
        if (value) { imgMeta = value; break; }
        await sleep(500);
      }
      check(`waveform${key}：輸出 PNG 1200×400`, !!imgMeta && imgMeta.w === 1200 && imgMeta.h === 400,
        imgMeta ? `${imgMeta.w}x${imgMeta.h}` : "no result");
      const st = await pageState(p.sessionId);
      check(`waveform${key}：jobs POST aud-waveform ×1、無溢出、無頁面錯誤`,
        st.calls?.jobsPost?.["aud-waveform"] === 1 && st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors} ${JSON.stringify(st.calls)}`);
      await closePage(p);
    }
    if (wanted("waveform")) await runWaveform(1440, "");
    if (wanted("waveform390")) await runWaveform(390, "390");

    // ---- transcript（辨識 worker mock，其餘全真） ----
    async function runTranscript(width, key) {
      const p = await openPage("/tools/audio/aud-transcript", width);
      await waitFor(p.sessionId, "上傳音檔", 60000);
      await uploadFile(p.sessionId, "input[type=file]", TONE);
      const ready = await waitFor(p.sessionId, "開始辨識逐字稿");
      const clicked = await clickButton(p.sessionId, "開始辨識逐字稿");
      check(`transcript${key}：可開始辨識（預設繁體中文）`, ready && clicked);
      const done = await waitFor(p.sessionId, "辨識完成，共 2 句", 60000);
      const { value: text1 } = await evaljs(p.sessionId,
        `document.querySelector('[data-testid="transcript-text"]')?.value ?? ""`);
      check(`transcript${key}：逐字稿顯示且已轉繁體`,
        done && typeof text1 === "string" && text1.includes("這是逐字稿測試") && text1.includes("第二句話在這裡"),
        JSON.stringify(text1));
      // 時間戳切換
      await evaljs(p.sessionId, `(() => {
        const box = [...document.querySelectorAll('input[type="checkbox"]')].find((x) => x.closest("label")?.textContent.includes("顯示時間戳"));
        if (box) box.click();
        return !!box;
      })()`);
      await sleep(400);
      const { value: text2 } = await evaljs(p.sessionId,
        `document.querySelector('[data-testid="transcript-text"]')?.value ?? ""`);
      check(`transcript${key}：時間戳切換顯示 [00:00] / [00:04]`,
        typeof text2 === "string" && text2.includes("[00:00]") && text2.includes("[00:04]"),
        JSON.stringify(text2));
      // 下載 TXT / SRT 內容
      await clickButton(p.sessionId, "下載逐字稿 TXT");
      await sleep(400);
      await clickButton(p.sessionId, "下載 SRT");
      await sleep(400);
      const { value: downloads } = await evaljs(p.sessionId, `(async () => {
        const texts = [];
        for (const b of window.__BLOBS__) {
          if (b.type.startsWith("text/plain")) texts.push(await b.text());
        }
        return texts;
      })()`);
      const txt = (downloads ?? []).find((t) => t.includes("[00:00]"));
      const srt = (downloads ?? []).find((t) => t.includes("-->"));
      check(`transcript${key}：TXT 下載內容正確`, !!txt && txt.includes("這是逐字稿測試"), JSON.stringify(txt ?? downloads));
      check(`transcript${key}：SRT 下載內容正確（時間軸+繁體）`,
        !!srt && srt.includes("00:00:00,000 --> 00:00:02,000") && srt.includes("這是逐字稿測試"),
        JSON.stringify(srt ?? downloads));
      const st = await pageState(p.sessionId);
      check(`transcript${key}：AI 標示與準確度提醒都在`,
        st.text.includes("AI") && st.text.includes("準確度視音質而定"));
      check(`transcript${key}：jobs POST aud-transcript ×1、無溢出、無頁面錯誤`,
        st.calls?.jobsPost?.["aud-transcript"] === 1 && st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors} ${JSON.stringify(st.calls)}`);
      await closePage(p);
    }
    if (wanted("transcript")) await runTranscript(1440, "");
    if (wanted("transcript390")) await runTranscript(390, "390");

    // ---- reject：壞檔與超過 30 分鐘都不建立任務 ----
    if (wanted("reject")) {
      const p = await openPage("/tools/audio/aud-transcript", 1440);
      await waitFor(p.sessionId, "上傳音檔", 60000);
      await uploadFile(p.sessionId, "input[type=file]", `${TEST_DIR}/bad.txt`);
      const badWarned = await waitFor(p.sessionId, "請選擇 MP3、WAV、M4A、OGG 或 FLAC 音檔");
      let st = await pageState(p.sessionId);
      check("reject：非音檔先擋下、明講不扣點、無任務",
        badWarned && st.text.includes("沒有扣點") && !st.calls?.jobsPost?.["aud-transcript"],
        JSON.stringify(st.calls));
      await uploadFile(p.sessionId, "input[type=file]", LONG);
      const longWarned = await waitFor(p.sessionId, "超過 30 分鐘", 60000);
      st = await pageState(p.sessionId);
      check("reject：超過 30 分鐘先擋下並明講上限、無任務",
        longWarned && st.text.includes("30 分鐘") && st.text.includes("沒有扣點") && !st.calls?.jobsPost?.["aud-transcript"],
        JSON.stringify(st.calls));
      check("reject：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\ncdp-audio-tools-batch3: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
