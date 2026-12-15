// CDP verification for video-tools batch 2 (2026-12-15):
// vid-crop, vid-reverse, vid-subtitle-burn, vid-thumbnail.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on :3106
// (e.g. `DATABASE_URL=postgres://dummy:dummy@127.0.0.1:5432/dummy npx next start -p 3106`).
// Usage: node scripts/cdp-video-tools-batch2.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing, crop,
//   crop390, reverse, reverse-long, burn, thumbnail.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked with the same shapes the real APIs return; real
// charging still needs Wei on the live site. FFmpeg.wasm + CJK font CDN
// requests are intercepted and served from local copies of the same CDN
// bytes (sandbox Chromium has no egress; encoding behaviour is identical).
// Fixtures are REAL media generated with the ffmpeg CLI below: a 6s
// red→green→blue clip with tone audio, a 181s clip (reverse limit), a CJK
// SRT and a garbage SRT — never empty fixtures.
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3106";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9233;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch2`;
mkdirSync(TEST_DIR, { recursive: true });

// ---------- 真實 fixture（ffmpeg CLI 產生） ----------
const CLIP = `${TEST_DIR}/clip.mp4`;
if (!existsSync(CLIP)) {
  execFileSync("ffmpeg", ["-y",
    "-f", "lavfi", "-i", "color=red:s=640x360:r=30:d=2",
    "-f", "lavfi", "-i", "color=green:s=640x360:r=30:d=2",
    "-f", "lavfi", "-i", "color=blue:s=640x360:r=30:d=2",
    "-f", "lavfi", "-i", "sine=frequency=440:d=6",
    "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0[v]",
    "-map", "[v]", "-map", "3:a",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-c:a", "aac", "-shortest",
    CLIP,
  ], { stdio: "ignore" });
}
const LONG = `${TEST_DIR}/long.mp4`;
if (!existsSync(LONG)) {
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=gray:s=320x180:r=5:d=181",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", LONG], { stdio: "ignore" });
}
writeFileSync(`${TEST_DIR}/subs.srt`,
  "1\n00:00:00,500 --> 00:00:05,500\n你好世界字幕燒錄測試\n");
writeFileSync(`${TEST_DIR}/bad.srt`, "這不是字幕檔\n隨便寫寫沒有時間軸\n");
console.log(`fixtures in ${TEST_DIR}`);

// ---------- FFmpeg / 字體 CDN 本地攔截 ----------
const FFMPEG_LOCAL_DIR = process.env.FFMPEG_LOCAL_DIR ?? `${process.env.HOME}/workspace/fluxkit-cdp/ffmpeg-local`;
const FFMPEG_LOCAL_FILES = ["index.js", "classes.js", "const.js", "errors.js", "types.js", "utils.js", "worker.js", "ffmpeg-core.js", "ffmpeg-core.wasm"];
const FFMPEG_LOCAL = new Map();
for (const f of FFMPEG_LOCAL_FILES) {
  const full = `${FFMPEG_LOCAL_DIR}/${f}`;
  if (existsSync(full)) FFMPEG_LOCAL.set(f, full);
}
const FONT_LOCAL = `${process.env.HOME}/workspace/fluxkit-cdp/NotoSansTC_400Regular.ttf`;
console.log(`ffmpeg local cache: ${FFMPEG_LOCAL.size}/${FFMPEG_LOCAL_FILES.length} files; font: ${existsSync(FONT_LOCAL)}`);
function localFor(url) {
  try {
    if (url.includes("noto-sans-tc") && existsSync(FONT_LOCAL)) return FONT_LOCAL;
    const base = new URL(url).pathname.split("/").pop() ?? "";
    return FFMPEG_LOCAL.get(base) ?? null;
  } catch { return null; }
}
function mimeFor(file) {
  if (file.endsWith(".wasm")) return "application/wasm";
  if (file.endsWith(".ttf")) return "font/ttf";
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
  const REAL = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = (init.method || "GET").toUpperCase();
    if (url.includes("/api/jobs") && method === "POST") {
      try {
        const body = JSON.parse(init.body || "{}");
        window.__CALLS__.jobsPost[body.toolId] = (window.__CALLS__.jobsPost[body.toolId] || 0) + 1;
      } catch {}
      return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 20 }), { status: 200, headers: { "Content-Type": "application/json" } });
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
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch2"),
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
        { urlPattern: "*noto-sans-tc*" },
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

    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "影片畫面裁切");
      const st = await pageState(p.sessionId);
      check("/tools：列出四個新工具", ready && ["影片倒放", "字幕燒錄", "影片封面製作"].every((t) => st.text.includes(t)));
      check("/tools：總數顯示 80 個工具", st.text.includes("80 個真實處理工具") || st.text.includes("共 80 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- crop ----
    async function runCrop(width, key) {
      const p = await openPage("/tools/video/vid-crop", width);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", CLIP);
      const boxed = await waitFor(p.sessionId, "輸出尺寸約 202×360");
      check(`crop${key}：上傳後 9:16 裁切框預覽（202×360）`, boxed);
      const clicked = await clickButton(p.sessionId, "開始裁切");
      check(`crop${key}：可開始裁切`, clicked);
      const meta = await waitResultVideo(p.sessionId);
      check(`crop${key}：輸出影片 202×360`, !!meta && meta.w === 202 && meta.h === 360, meta ? `${meta.w}x${meta.h} d=${meta.d?.toFixed(1)}` : "no result");
      const st = await pageState(p.sessionId);
      check(`crop${key}：jobs POST vid-crop ×1`, st.calls?.jobsPost?.["vid-crop"] === 1, JSON.stringify(st.calls));
      check(`crop${key}：無水平溢出、無頁面錯誤`, st.scrollW <= st.innerW + 1 && st.errors === 0, `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }
    if (wanted("crop")) await runCrop(1440, "");
    if (wanted("crop390")) await runCrop(390, "390");

    // ---- reverse ----
    if (wanted("reverse")) {
      const p = await openPage("/tools/video/vid-reverse", 1440);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", CLIP);
      await waitFor(p.sessionId, "開始倒放");
      const clicked = await clickButton(p.sessionId, "開始倒放");
      check("reverse：可開始倒放", clicked);
      const meta = await waitResultVideo(p.sessionId);
      check("reverse：輸出時長約 6 秒、640×360", !!meta && Math.abs(meta.d - 6) < 0.6 && meta.w === 640 && meta.h === 360, meta ? `${meta.w}x${meta.h} d=${meta.d?.toFixed(2)}` : "no result");
      const first = await sampleResultVideo(p.sessionId, 0.3, "center");
      const last = await sampleResultVideo(p.sessionId, 5.6, "center");
      check("reverse：開頭是原片結尾的藍色", dominant(first, 2), JSON.stringify(first));
      check("reverse：結尾是原片開頭的紅色", dominant(last, 0), JSON.stringify(last));
      const st = await pageState(p.sessionId);
      check("reverse：jobs POST vid-reverse ×1、無頁面錯誤", st.calls?.jobsPost?.["vid-reverse"] === 1 && st.errors === 0, JSON.stringify(st.calls));
      await closePage(p);
    }

    // ---- reverse too long ----
    if (wanted("reverse-long")) {
      const p = await openPage("/tools/video/vid-reverse", 1440);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", LONG);
      const warned = await waitFor(p.sessionId, "超過倒放支援的 3 分鐘上限");
      const st = await pageState(p.sessionId);
      check("reverse-long：超過 3 分鐘先擋下並明講不扣點", warned && st.text.includes("沒有扣點"));
      check("reverse-long：沒有建立任務（不扣點）", !st.calls?.jobsPost?.["vid-reverse"], JSON.stringify(st.calls));
      await closePage(p);
    }

    // ---- subtitle burn ----
    if (wanted("burn")) {
      const p = await openPage("/tools/video/vid-subtitle-burn", 1440);
      await waitFor(p.sessionId, "上傳字幕檔", 60000);
      await uploadFile(p.sessionId, 'input[accept*=".srt"]', `${TEST_DIR}/bad.srt`);
      const badWarned = await waitFor(p.sessionId, "讀不懂這個字幕檔");
      let st = await pageState(p.sessionId);
      check("burn：壞字幕檔先擋下、明講不扣點、無任務", badWarned && st.text.includes("沒有扣點") && !st.calls?.jobsPost?.["vid-subtitle-burn"]);
      await uploadFile(p.sessionId, 'input[accept="video/*"]', CLIP);
      await uploadFile(p.sessionId, 'input[accept*=".srt"]', `${TEST_DIR}/subs.srt`);
      const parsed = await waitFor(p.sessionId, "共 1 條字幕");
      check("burn：CJK SRT 解析成功顯示條數", parsed);
      await clickButton(p.sessionId, "黃色");
      await clickButton(p.sessionId, "大");
      const clicked = await clickButton(p.sessionId, "開始燒錄");
      check("burn：可開始燒錄", clicked);
      const meta = await waitResultVideo(p.sessionId);
      check("burn：輸出影片 640×360", !!meta && meta.w === 640 && meta.h === 360, meta ? `${meta.w}x${meta.h}` : "no result");
      st = await pageState(p.sessionId);
      check("burn：明講字幕已燒進畫面（非軟字幕冒充）", st.text.includes("字幕已燒進畫面"));
      const yellowPx = await sampleResultVideo(p.sessionId, 2, "subtitle-band");
      check("burn：字幕帶有黃色 CJK 字幕像素", typeof yellowPx === "number" && yellowPx > 120, `yellowPx=${yellowPx}`);
      check("burn：jobs POST vid-subtitle-burn ×1、無頁面錯誤", st.calls?.jobsPost?.["vid-subtitle-burn"] === 1 && st.errors === 0, JSON.stringify(st.calls));
      await closePage(p);
    }

    // ---- thumbnail ----
    if (wanted("thumbnail")) {
      const p = await openPage("/tools/video/vid-thumbnail", 1440);
      await waitFor(p.sessionId, "上傳影片", 60000);
      await uploadFile(p.sessionId, "input[type=file]", CLIP);
      await waitFor(p.sessionId, "封面預覽");
      await sleep(1200); // 等影格解碼 + 畫布繪製
      const { value: setOk } = await evaljs(p.sessionId, `(() => {
        const el = document.querySelector("#thumb-title");
        if (!el) return false;
        Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(el, "封面標題測試");
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      check("thumbnail：可輸入標題", setOk === true);
      await sleep(600);
      const clicked = await clickButton(p.sessionId, "匯出封面");
      check("thumbnail：可匯出", clicked);
      const deadline = Date.now() + 60000;
      let imgMeta = null;
      while (Date.now() < deadline) {
        const { value } = await evaljs(p.sessionId, `(() => { const img = document.querySelector('[data-testid="result-image"]'); return img && img.complete && img.naturalWidth > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : null; })()`);
        if (value) { imgMeta = value; break; }
        await sleep(500);
      }
      check("thumbnail：輸出 PNG 1280×720", !!imgMeta && imgMeta.w === 1280 && imgMeta.h === 720, imgMeta ? `${imgMeta.w}x${imgMeta.h}` : "no result");
      const { value: whitePx } = await evaljs(p.sessionId, `(() => {
        const img = document.querySelector('[data-testid="result-image"]');
        if (!img) return -1;
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const y0 = Math.floor(c.height * 0.55);
        const data = ctx.getImageData(0, y0, c.width, c.height - y0).data;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > 235 && data[i+1] > 235 && data[i+2] > 235) n++;
        }
        return n;
      })()`);
      check("thumbnail：標題白字像素存在", typeof whitePx === "number" && whitePx > 500, `whitePx=${whitePx}`);
      const st = await pageState(p.sessionId);
      check("thumbnail：jobs POST vid-thumbnail ×1、無溢出、無頁面錯誤",
        st.calls?.jobsPost?.["vid-thumbnail"] === 1 && st.scrollW <= st.innerW + 1 && st.errors === 0,
        JSON.stringify(st.calls));
      await closePage(p);
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\ncdp-video-tools-batch2: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
