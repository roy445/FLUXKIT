// CDP verification for video-tools batch 6 (2026-12-15):
// vid-chromakey, vid-stabilize, vid-frames.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on :3111
// (e.g. `DATABASE_URL=postgres://invalid:5432/x npx next start -p 3111`).
// Usage: node scripts/cdp-video-tools-batch6.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing,
//   chromakey, chromakey390, chromakey-image, stabilize, stabilize390, frames,
//   frames-count, frames-overcap, frames390.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked with the same shapes the real APIs return; real
// charging still needs Wei on the live site. FFmpeg.wasm CDN requests are
// intercepted and served from local copies of the same CDN bytes (sandbox
// Chromium has no egress; encoding behaviour is identical — this is also
// how deshake/chromakey presence in the real engine is proven: the tools
// actually encode with them below).
// Fixtures are REAL media generated with the ffmpeg CLI below: a green-
// screen clip (green bg + moving red subject + tone), a shaky clip
// (moving crop window over a larger test scene), a 6s colour clip for
// frame extraction and a 160s clip for the 300-frame cap.
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3111";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9241;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch6`;
mkdirSync(TEST_DIR, { recursive: true });

// ---------- 真實 fixture（ffmpeg CLI 產生） ----------
const GREEN = `${TEST_DIR}/green.mp4`;
if (!existsSync(GREEN)) {
  execFileSync("ffmpeg", ["-y",
    "-f", "lavfi", "-i", "color=0x00B140:s=640x360:r=30:d=3",
    "-f", "lavfi", "-i", "color=red:s=200x200:r=30:d=3",
    "-f", "lavfi", "-i", "sine=frequency=440:d=3",
    "-filter_complex", "[0][1]overlay=x='100+50*t':y=80[v]",
    "-map", "[v]", "-map", "2:a",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-c:a", "aac", "-shortest",
    GREEN,
  ], { stdio: "ignore" });
}
const SHAKY = `${TEST_DIR}/shaky.mp4`;
if (!existsSync(SHAKY)) {
  execFileSync("ffmpeg", ["-y",
    "-f", "lavfi", "-i", "testsrc2=s=800x450:r=30:d=4",
    "-f", "lavfi", "-i", "sine=frequency=330:d=4",
    "-filter_complex", "[0:v]crop=640:360:x='80+40*sin(2*PI*t*2)':y='45+25*cos(2*PI*t*3)'[v]",
    "-map", "[v]", "-map", "1:a",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-c:a", "aac", "-shortest",
    SHAKY,
  ], { stdio: "ignore" });
}
const CLIP6 = `${TEST_DIR}/clip6.mp4`;
if (!existsSync(CLIP6)) {
  execFileSync("ffmpeg", ["-y",
    "-f", "lavfi", "-i", "color=red:s=640x360:r=30:d=2",
    "-f", "lavfi", "-i", "color=green:s=640x360:r=30:d=2",
    "-f", "lavfi", "-i", "color=blue:s=640x360:r=30:d=2",
    "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0[v]",
    "-map", "[v]",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
    CLIP6,
  ], { stdio: "ignore" });
}
const BGIMG = `${TEST_DIR}/bg.png`;
if (!existsSync(BGIMG)) {
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=0xF59E0B:s=320x320", "-frames:v", "1", BGIMG], { stdio: "ignore" });
}
const LONG = `${TEST_DIR}/long160.mp4`;
if (!existsSync(LONG)) {
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=gray:s=320x180:r=5:d=160",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", LONG], { stdio: "ignore" });
}
console.log(`fixtures in ${TEST_DIR}`);

// ---------- FFmpeg CDN 本地攔截 ----------
const FFMPEG_LOCAL_DIR = process.env.FFMPEG_LOCAL_DIR ?? `${process.env.HOME}/workspace/fluxkit-cdp/ffmpeg-local`;
const FFMPEG_LOCAL_FILES = ["index.js", "classes.js", "const.js", "errors.js", "types.js", "utils.js", "worker.js", "ffmpeg-core.js", "ffmpeg-core.wasm"];
const FFMPEG_LOCAL = new Map();
for (const f of FFMPEG_LOCAL_FILES) {
  const full = `${FFMPEG_LOCAL_DIR}/${f}`;
  if (existsSync(full)) FFMPEG_LOCAL.set(f, full);
}
console.log(`ffmpeg local cache: ${FFMPEG_LOCAL.size}/${FFMPEG_LOCAL_FILES.length} files`);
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
    videoChromakey: { enabled: true, pricePoints: 25 },
    videoStabilize: { enabled: true, pricePoints: 25 },
    videoFrames: { enabled: true, pricePoints: 15 },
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

const MOCK_SCRIPT = `(() => {
  window.__CALLS__ = { jobsPost: {} };
  window.__BLOBS__ = [];
  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (obj) => {
    const url = origCreate(obj);
    try { window.__BLOBS__.push({ type: obj.type || "", size: obj.size || 0, url }); } catch {}
    return url;
  };
  const REAL = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = (init.method || "GET").toUpperCase();
    if (url.includes("/api/jobs") && method === "POST") {
      try {
        const body = JSON.parse(init.body || "{}");
        window.__CALLS__.jobsPost[body.toolId] = (window.__CALLS__.jobsPost[body.toolId] || 0) + 1;
      } catch {}
      return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 25 }), { status: 200, headers: { "Content-Type": "application/json" } });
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
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch6"),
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
    // 等結果影片出現並回傳 metadata
    async function waitResultVideo(sessionId, timeoutMs = 240000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `(() => { const v = document.querySelector('[data-testid="result-video"]'); return v && v.videoWidth > 0 ? { w: v.videoWidth, h: v.videoHeight, d: v.duration } : null; })()`);
        if (value) return value;
        await sleep(600);
      }
      return null;
    }
    // 結果影片 seek 到 t 秒後取樣：回傳平均色與符合條件的像素數
    async function sampleResultVideo(sessionId, t, mode) {
      const { value, error } = await evaljs(sessionId, `(async () => {
        const v = document.querySelector('[data-testid="result-video"]');
        if (!v) return null;
        v.muted = true;
        await new Promise((res) => { v.onseeked = res; v.currentTime = ${t}; setTimeout(res, 4000); });
        const c = document.createElement("canvas");
        c.width = v.videoWidth; c.height = v.videoHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(v, 0, 0);
        const mode = ${JSON.stringify(mode)};
        if (mode === "center") {
          const d = ctx.getImageData(Math.floor(c.width/2), Math.floor(c.height/2), 1, 1).data;
          return [d[0], d[1], d[2]];
        }
        // subtitle-band: 底部 18% 區域內「黃色」像素數（R>180,G>150,B<110）
        const y0 = Math.floor(c.height * 0.82);
        const img = ctx.getImageData(0, y0, c.width, c.height - y0).data;
        let n = 0;
        for (let i = 0; i < img.length; i += 4) {
          if (img[i] > 180 && img[i+1] > 150 && img[i+2] < 110) n++;
        }
        return n;
      })()`);
      if (error) console.log(`sample error: ${error}`);
      return value;
    }
    const dominant = (px, ch) => px && px[ch] > 140 && px.every((v, i) => i === ch || v < 110);

    // 結果影片 seek 到 t 秒，取樣指定座標像素
    async function samplePoint(sessionId, t, x, y) {
      const { value, error } = await evaljs(sessionId, `(async () => {
        const v = document.querySelector('[data-testid="result-video"]');
        if (!v) return null;
        v.muted = true;
        await new Promise((res) => { v.onseeked = res; v.currentTime = ${t}; setTimeout(res, 4000); });
        const c = document.createElement("canvas");
        c.width = v.videoWidth; c.height = v.videoHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(v, 0, 0);
        const d = ctx.getImageData(${x}, ${y}, 1, 1).data;
        return [d[0], d[1], d[2]];
      })()`);
      if (error) console.log(`sample error: ${error}`);
      return value;
    }

    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "影片綠幕去背");
      const st = await pageState(p.sessionId);
      check("/tools：列出三個新工具", ready && ["影片畫面穩定", "影片抽幀打包"].every((t) => st.text.includes(t)));
      check("/tools：總數顯示 93 個工具", st.text.includes("93 個真實處理工具") || st.text.includes("共 93 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- chromakey ----
    async function runChromakey(width, key) {
      const p = await openPage("/tools/video/vid-chromakey", width);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", GREEN);
      const previewed = await waitFor(p.sessionId, "去背預覽（僅供參考");
      check(`chromakey${key}：上傳後出現標示僅供參考的去背預覽`, previewed);
      await sleep(1500); // 等影格擷取 + 預覽繪製
      const { value: previewPx } = await evaljs(p.sessionId, `(() => {
        const c = document.querySelector('[data-testid="chromakey-preview"]');
        if (!c || !c.width) return null;
        const ctx = c.getContext("2d");
        const corner = ctx.getImageData(5, 5, 1, 1).data;
        const fc = document.querySelector('[data-testid="chromakey-frame"]');
        const fctx = fc?.getContext("2d");
        const fcorner = fctx && fc.width ? [...fctx.getImageData(5, 5, 1, 1).data].slice(0, 3) : null;
        const v = document.querySelector("video");
        return { preview: [corner[0], corner[1], corner[2]], frame: fcorner, pw: c.width, fw: fc?.width, ready: v?.readyState, t: v?.currentTime };
      })()`);
      check(`chromakey${key}：預覽角落已換成藍色背景`, !!previewPx?.preview && previewPx.preview[2] > 140 && previewPx.preview[1] < 130, JSON.stringify(previewPx));
      const clicked = await clickButton(p.sessionId, "開始去背");
      check(`chromakey${key}：可開始去背`, clicked);
      const meta = await waitResultVideo(p.sessionId);
      check(`chromakey${key}：輸出影片 640×360、約 3 秒`, !!meta && meta.w === 640 && meta.h === 360 && Math.abs(meta.d - 3) < 0.6, meta ? `${meta.w}x${meta.h} d=${meta.d?.toFixed(2)}` : "no result");
      const corner = await samplePoint(p.sessionId, 1, 10, 10);
      const subject = await samplePoint(p.sessionId, 1, 250, 180);
      check(`chromakey${key}：輸出角落是新藍背景（綠幕已去掉）`, !!corner && corner[2] > 140 && corner[1] < 130, JSON.stringify(corner));
      check(`chromakey${key}：輸出主體保留紅色`, dominant(subject, 0), JSON.stringify(subject));
      const st = await pageState(p.sessionId);
      check(`chromakey${key}：jobs POST vid-chromakey ×1`, st.calls?.jobsPost?.["vid-chromakey"] === 1, JSON.stringify(st.calls));
      check(`chromakey${key}：無水平溢出、無頁面錯誤`, st.scrollW <= st.innerW + 1 && st.errors === 0, `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }
    if (wanted("chromakey")) await runChromakey(1440, "");
    if (wanted("chromakey390")) await runChromakey(390, "390");

    // ---- chromakey with uploaded image background ----
    if (wanted("chromakey-image")) {
      const p = await openPage("/tools/video/vid-chromakey", 1440);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", GREEN);
      await waitFor(p.sessionId, "去背預覽（僅供參考");
      await clickButton(p.sessionId, "上傳背景圖片");
      await sleep(400);
      await uploadFile(p.sessionId, 'input[accept="image/*"]', BGIMG);
      const bgReady = await waitFor(p.sessionId, "已選背景圖");
      check("chromakey-image：可上傳背景圖片", bgReady);
      await clickButton(p.sessionId, "開始去背");
      const meta = await waitResultVideo(p.sessionId);
      check("chromakey-image：輸出影片 640×360", !!meta && meta.w === 640 && meta.h === 360, meta ? `${meta.w}x${meta.h}` : "no result");
      const corner = await samplePoint(p.sessionId, 1, 10, 10);
      const subject = await samplePoint(p.sessionId, 1, 250, 180);
      check("chromakey-image：輸出角落是背景圖的橘色", !!corner && corner[0] > 200 && corner[1] > 110 && corner[1] < 200 && corner[2] < 60, JSON.stringify(corner));
      check("chromakey-image：輸出主體保留紅色", dominant(subject, 0), JSON.stringify(subject));
      const st = await pageState(p.sessionId);
      check("chromakey-image：jobs POST vid-chromakey ×1、無頁面錯誤", st.calls?.jobsPost?.["vid-chromakey"] === 1 && st.errors === 0, JSON.stringify(st.calls));
      await closePage(p);
    }

    // ---- stabilize ----
    async function runStabilize(width, key) {
      const p = await openPage("/tools/video/vid-stabilize", width);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", SHAKY);
      const ready = await waitFor(p.sessionId, "開始穩定");
      check(`stabilize${key}：上傳後可選強度並開始`, ready);
      const clicked = await clickButton(p.sessionId, "開始穩定");
      check(`stabilize${key}：可開始穩定`, clicked);
      const meta = await waitResultVideo(p.sessionId);
      check(`stabilize${key}：輸出有效影片 640×360、約 4 秒`, !!meta && meta.w === 640 && meta.h === 360 && Math.abs(meta.d - 4) < 0.6, meta ? `${meta.w}x${meta.h} d=${meta.d?.toFixed(2)}` : "no result");
      const center = await samplePoint(p.sessionId, 2, 320, 180);
      check(`stabilize${key}：輸出畫面有內容（非全黑）`, !!center && center.some((v) => v > 30), JSON.stringify(center));
      const st = await pageState(p.sessionId);
      check(`stabilize${key}：jobs POST vid-stabilize ×1`, st.calls?.jobsPost?.["vid-stabilize"] === 1, JSON.stringify(st.calls));
      check(`stabilize${key}：無水平溢出、無頁面錯誤`, st.scrollW <= st.innerW + 1 && st.errors === 0, `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }
    if (wanted("stabilize")) await runStabilize(1440, "");
    if (wanted("stabilize390")) await runStabilize(390, "390");

    // ---- frames ----
    async function waitFramesGrid(sessionId, timeoutMs = 240000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `(() => {
          const grid = document.querySelector('[data-testid="frames-grid"]');
          if (!grid) return null;
          const imgs = [...grid.querySelectorAll("img")];
          return { count: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length, w: imgs[0]?.naturalWidth ?? 0, h: imgs[0]?.naturalHeight ?? 0 };
        })()`);
        if (value && value.count > 0 && value.loaded === value.count) return value;
        await sleep(600);
      }
      return null;
    }
    async function zipEntries(sessionId) {
      const { value, error } = await evaljs(sessionId, `(async () => {
        const zipBlob = [...(window.__BLOBS__ || [])].reverse().find((b) => b.type.includes("zip"));
        if (!zipBlob) return null;
        const buf = new Uint8Array(await (await fetch(zipBlob.url)).arrayBuffer());
        // 掃 local file header 簽名 PK\\x03\\x04 並讀檔名
        const names = [];
        for (let i = 0; i + 30 < buf.length; i++) {
          if (buf[i] === 0x50 && buf[i+1] === 0x4b && buf[i+2] === 0x03 && buf[i+3] === 0x04) {
            const nameLen = buf[i+26] | (buf[i+27] << 8);
            const extraLen = buf[i+28] | (buf[i+29] << 8);
            const compSize = (buf[i+18] | (buf[i+19] << 8) | (buf[i+20] << 16) | (buf[i+21] << 24)) >>> 0;
            names.push(new TextDecoder().decode(buf.slice(i + 30, i + 30 + nameLen)));
            i += 30 + nameLen + extraLen + compSize - 1;
          }
        }
        // 第一張 JPG 的 magic bytes
        let jpgMagic = null;
        const firstJpg = [...(window.__BLOBS__ || [])].find((b) => b.type === "image/jpeg");
        if (firstJpg) {
          const head = new Uint8Array(await (await fetch(firstJpg.url)).arrayBuffer());
          jpgMagic = [head[0], head[1]];
        }
        return { names, zipSize: buf.length, jpgMagic };
      })()`);
      if (error) console.log(`zip inspect error: ${error}`);
      return value;
    }
    async function runFrames(width, key, mode, expected) {
      const p = await openPage("/tools/video/vid-frames", width);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", CLIP6);
      await waitFor(p.sessionId, "開始抽幀");
      if (mode === "count") {
        await clickButton(p.sessionId, "均勻抽指定張數");
        await sleep(400);
        const { value: setOk } = await evaljs(p.sessionId, `(() => {
          const el = document.querySelector('input[type="number"]');
          if (!el) return false;
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, "${expected}");
          el.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        })()`);
        check(`frames${key}：可設定總張數 ${expected}`, setOk === true);
        await sleep(400);
      }
      const planned = await waitFor(p.sessionId, `預計抽出 ${expected} 張`);
      check(`frames${key}：執行前顯示預計 ${expected} 張`, planned);
      const clicked = await clickButton(p.sessionId, "開始抽幀");
      check(`frames${key}：可開始抽幀`, clicked);
      const grid = await waitFramesGrid(p.sessionId);
      check(`frames${key}：縮圖格 ${expected} 張真實 JPG（640×360）`, !!grid && grid.count === expected && grid.w === 640 && grid.h === 360, JSON.stringify(grid));
      await clickButton(p.sessionId, "下載");
      await sleep(600);
      const zip = await zipEntries(p.sessionId);
      check(`frames${key}：ZIP 內恰好 ${expected} 個 JPG`, !!zip && zip.names.length === expected && zip.names.every((n) => n.endsWith(".jpg")), JSON.stringify(zip?.names));
      check(`frames${key}：JPG magic bytes 正確`, !!zip && zip.jpgMagic?.[0] === 0xff && zip.jpgMagic?.[1] === 0xd8, JSON.stringify(zip?.jpgMagic));
      const st = await pageState(p.sessionId);
      check(`frames${key}：jobs POST vid-frames ×1`, st.calls?.jobsPost?.["vid-frames"] === 1, JSON.stringify(st.calls));
      check(`frames${key}：無水平溢出、無頁面錯誤`, st.scrollW <= st.innerW + 1 && st.errors === 0, `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }
    if (wanted("frames")) await runFrames(1440, "", "interval", 6);
    if (wanted("frames-count")) await runFrames(1440, "-count", "count", 4);
    if (wanted("frames390")) await runFrames(390, "390", "interval", 6);

    // ---- frames over cap ----
    if (wanted("frames-overcap")) {
      const p = await openPage("/tools/video/vid-frames", 1440);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", LONG);
      await waitFor(p.sessionId, "抽幀方式");
      await clickButton(p.sessionId, "每 0.5 秒");
      const warned = await waitFor(p.sessionId, "超過一次最多 300 張的上限");
      const st = await pageState(p.sessionId);
      check("frames-overcap：超過 300 張先擋下並明講不扣點", warned && st.text.includes("沒有扣點"));
      check("frames-overcap：開始按鈕停用、沒有建立任務（不扣點）", st.text.includes("超過 300 張上限，無法抽幀") && !st.calls?.jobsPost?.["vid-frames"], JSON.stringify(st.calls));
      check("frames-overcap：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\ncdp-video-tools-batch6: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
