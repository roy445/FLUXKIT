// CDP verification for batch 9 (2026-12-15): vid-subtitle-translate,
// aud-loudnorm. Drives the cached headless Chromium over CDP with Node's
// built-in WebSocket — no external deps.
// Expects the production server already running on :3111.
// Usage: node scripts/cdp-subtitle-loudnorm-batch9.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing,
//   subtitle, subtitle390, subtitle-reject, loudnorm, loudnorm390,
//   loudnorm-video, loudnorm-reject.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres and no AI key, so /api/auth/me,
// /api/features/public, /api/jobs and /api/subtitles/translate-file are
// mocked with the same shapes the real APIs return (the translate mock
// returns per-cue translated text with timings untouched, exactly the
// contract the real route enforces; real AI translation + charging still
// needs Wei on the live site). Sandbox Chromium has no egress, so
// FFmpeg.wasm CDN requests are intercepted and served from local copies
// of the SAME CDN bytes in ~/workspace/fluxkit-cdp/ffmpeg-local.
// Fixtures are REAL files in ~/workspace/fluxkit-cdp/fixtures-batch9:
// sample.srt/sample.vtt/bad.srt, quiet.wav (~-52 LUFS sine),
// quiet-video.mp4 (quiet audio track), no-audio.mp4.
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3111";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9244;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch9`;
mkdirSync(TEST_DIR, { recursive: true });

const SAMPLE_SRT = `${TEST_DIR}/sample.srt`;
const SAMPLE_VTT = `${TEST_DIR}/sample.vtt`;
const BAD_SRT = `${TEST_DIR}/bad.srt`;
const QUIET_WAV = `${TEST_DIR}/quiet.wav`;
const QUIET_VIDEO = `${TEST_DIR}/quiet-video.mp4`;
const NO_AUDIO = `${TEST_DIR}/no-audio.mp4`;
for (const f of [SAMPLE_SRT, SAMPLE_VTT, BAD_SRT, QUIET_WAV, QUIET_VIDEO, NO_AUDIO]) {
  if (!existsSync(f)) {
    console.error(`missing fixture ${f} — real fixtures live in ~/workspace/fluxkit-cdp/fixtures-batch9`);
    process.exit(1);
  }
}
console.log(`fixtures in ${TEST_DIR}`);

// ---------- FFmpeg CDN 本地攔截（同一批 CDN bytes） ----------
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
const FETCH_PATTERNS = [
  { urlPattern: "*unpkg.com/@ffmpeg/*" },
  { urlPattern: "*cdn.jsdelivr.net/npm/@ffmpeg/*" },
];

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
    subtitleFileTranslate: { enabled: true, pricePoints: 15 },
    audioLoudnorm: { enabled: true, pricePoints: 10 },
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
  window.__CALLS__ = { jobsPost: {}, translatePost: 0 };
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
    if (url.includes("/api/subtitles/translate-file") && method === "POST") {
      window.__CALLS__.translatePost++;
      const body = JSON.parse(init.body || "{}");
      const dict = {
        "Hello, welcome to the show.": "大家好，歡迎收看節目。",
        "Today we talk about loudness.": "今天我們來談響度。",
        "Thanks for watching!": "感謝收看！",
      };
      const cues = (body.cues || []).map((c) => ({ ...c, text: dict[c.text] || ("譯：" + c.text) }));
      return new Response(JSON.stringify({ ok: true, jobId: "cdp-test-job", cues, creditsCharged: 15, balance: 985 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/jobs") && method === "POST") {
      try {
        const body = JSON.parse(init.body || "{}");
        window.__CALLS__.jobsPost[body.toolId] = (window.__CALLS__.jobsPost[body.toolId] || 0) + 1;
      } catch {}
      return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 10 }), { status: 200, headers: { "Content-Type": "application/json" } });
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
    "--disable-dev-shm-usage",
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch9"),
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
      // OCR worker 內的 CDN 請求也要攔截：自動 attach 後啟用 Fetch。
      if (method === "Target.attachedToTarget" && params?.sessionId) {
        await cdp.send("Fetch.enable", { patterns: FETCH_PATTERNS }, params.sessionId).catch(() => {});
        await cdp.send("Runtime.runIfWaitingForDebugger", {}, params.sessionId).catch(() => {});
        return;
      }
      if (method !== "Fetch.requestPaused" || !params) return;
      const { requestId, request } = params;
      const local = localFor(request.url);
      if (!local) {
        console.log(`  (unintercepted CDN request: ${request.url})`);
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
    async function openPage(url, width, height = 1100) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("DOM.enable", {}, sessionId);
      await cdp.send("Fetch.enable", { patterns: FETCH_PATTERNS }, sessionId);
      await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId).catch(() => {});
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(MOCKS)}; window.__PAGE_ERRORS__ = []; window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message)));`,
      }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: MOCK_SCRIPT }, sessionId);
      await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
      return { targetId, sessionId };
    }
    const closePage = (p) => cdp.send("Target.closeTarget", { targetId: p.targetId }).catch(() => {});
    async function waitFor(sessionId, text, timeoutMs = 60000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(text)}) : false`);
        if (value) return true;
        await sleep(400);
      }
      return false;
    }
    async function uploadFiles(sessionId, files, selector = "input[type=file]") {
      const { root } = await cdp.send("DOM.getDocument", {}, sessionId);
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector }, sessionId);
      if (!nodeId) throw new Error(`找不到上傳 input: ${selector}`);
      await cdp.send("DOM.setFileInputFiles", { nodeId, files }, sessionId);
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
    async function lastBlobBase64(sessionId, typePart) {
      const { value } = await evaljs(sessionId, `(async () => {
        const blobs = (window.__BLOBS__ || []).filter((b) => b.type.includes(${JSON.stringify(typePart)}));
        const last = blobs[blobs.length - 1];
        if (!last) return null;
        const buf = await (await fetch(last.url)).arrayBuffer();
        let bin = "";
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return { size: last.size, type: last.type, b64: btoa(bin) };
      })()`);
      return value;
    }
    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "字幕檔翻譯");
      const st = await pageState(p.sessionId);
      check("/tools：列出兩個新工具", ready && st.text.includes("響度正規化"));
      check("/tools：總數顯示 100 個工具", st.text.includes("100 個真實處理工具") || st.text.includes("共 100 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- 字幕檔翻譯 ----
    async function runSubtitle(width, key) {
      const p = await openPage("/tools/video/vid-subtitle-translate", width);
      await waitFor(p.sessionId, "上傳字幕檔", 60000);
      const st0 = await pageState(p.sessionId);
      check(`subtitle${key}：誠實文案（AI/上限 1000 條/時間軸不變/失敗不扣點）`,
        st0.text.includes("AI") && st0.text.includes("1000") &&
        st0.text.includes("時間軸") && st0.text.includes("失敗不扣點"));
      await uploadFiles(p.sessionId, [SAMPLE_SRT]);
      const preview = await waitFor(p.sessionId, "原文字幕預覽", 60000);
      const st1 = await pageState(p.sessionId);
      check(`subtitle${key}：免費預覽前幾條（原文+時間軸）`,
        preview && st1.text.includes("Hello, welcome to the show.") &&
        st1.text.includes("00:00:01,000") && st1.text.includes("共 3 條字幕"));
      check(`subtitle${key}：預覽階段零扣點（無翻譯請求）`, !st1.calls?.translatePost);
      const clicked = await clickButton(p.sessionId, "開始翻譯");
      const done = await waitFor(p.sessionId, "翻譯完成", 60000);
      const st2 = await pageState(p.sessionId);
      check(`subtitle${key}：翻譯完成並對照預覽譯文`,
        clicked && done && st2.text.includes("大家好，歡迎收看節目。") &&
        st2.text.includes("今天我們來談響度。") && st2.text.includes("感謝收看！"));
      check(`subtitle${key}：成功扣點一次（翻譯請求=1）`, st2.calls?.translatePost === 1);
      await clickButton(p.sessionId, "下載譯好的字幕檔");
      await sleep(600);
      const blob = await lastBlobBase64(p.sessionId, "text/plain");
      const downloaded = blob ? Buffer.from(blob.b64, "base64").toString("utf-8") : "";
      check(`subtitle${key}：下載 SRT 時間軸與條數完全不變、文字已譯`,
        downloaded.includes("1\n00:00:01,000 --> 00:00:03,500\n大家好，歡迎收看節目。") &&
        downloaded.includes("2\n00:00:04,250 --> 00:00:06,005\n今天我們來談響度。") &&
        downloaded.includes("3\n00:00:07,000 --> 00:00:09,999\n感謝收看！"),
        JSON.stringify(downloaded.slice(0, 200)));
      const st = await pageState(p.sessionId);
      check(`subtitle${key}：無頁面錯誤`, st.errors === 0, `errors=${st.errors}`);
      if (width < 500) {
        check(`subtitle${key}：390px 無水平溢出`, st.scrollW <= st.innerW + 1, `scrollW=${st.scrollW} innerW=${st.innerW}`);
      }
      await closePage(p);
    }
    if (wanted("subtitle")) await runSubtitle(1440, "");
    if (wanted("subtitle390")) await runSubtitle(390, "390");

    // ---- 字幕檔拒絕（壞檔零扣點）+ VTT 往返 ----
    if (wanted("subtitle-reject")) {
      const p = await openPage("/tools/video/vid-subtitle-translate", 1440);
      await waitFor(p.sessionId, "上傳字幕檔", 60000);
      await uploadFiles(p.sessionId, [BAD_SRT]);
      const rejected = await waitFor(p.sessionId, "第 2 條字幕的時間格式不對", 60000);
      let st = await pageState(p.sessionId);
      check("subtitle-reject：壞字幕檔指出第 2 條並明講沒有扣點",
        rejected && st.text.includes("沒有扣點"));
      check("subtitle-reject：壞檔零扣點（無翻譯請求）", !st.calls?.translatePost);
      await uploadFiles(p.sessionId, [SAMPLE_VTT]);
      const preview = await waitFor(p.sessionId, "共 2 條字幕", 60000);
      await clickButton(p.sessionId, "開始翻譯");
      const done = await waitFor(p.sessionId, "翻譯完成", 60000);
      await clickButton(p.sessionId, "下載譯好的字幕檔");
      await sleep(600);
      const blob = await lastBlobBase64(p.sessionId, "text/plain");
      const downloaded = blob ? Buffer.from(blob.b64, "base64").toString("utf-8") : "";
      check("subtitle-reject：VTT 下載保留 WEBVTT 頭與時間軸",
        preview && done && downloaded.startsWith("WEBVTT") &&
        downloaded.includes("00:00:01.000 --> 00:00:03.500\n大家好，歡迎收看節目。"),
        JSON.stringify(downloaded.slice(0, 160)));
      st = await pageState(p.sessionId);
      check("subtitle-reject：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- 響度正規化（音檔）----
    async function runLoudnorm(width, key) {
      const p = await openPage("/tools/audio/aud-loudnorm", width);
      await waitFor(p.sessionId, "上傳音檔或影片", 60000);
      const st0 = await pageState(p.sessionId);
      check(`loudnorm${key}：誠實文案（-14/-23 LUFS/接近目標/不是 AI）`,
        st0.text.includes("-14") && st0.text.includes("-23") &&
        st0.text.includes("接近目標") && st0.text.includes("不是 AI"));
      await uploadFiles(p.sessionId, [QUIET_WAV]);
      await waitFor(p.sessionId, "開始正規化到 -14 LUFS", 60000);
      const clicked = await clickButton(p.sessionId, "開始正規化");
      const done = await waitFor(p.sessionId, "正規化完成", 180000);
      const st = await pageState(p.sessionId);
      const measured = st.text.match(/處理前（實測）\s*(-?[\d.]+) LUFS[\s\S]*?處理後（實測）\s*(-?[\d.]+) LUFS/);
      const before = measured ? Number(measured[1]) : NaN;
      const after = measured ? Number(measured[2]) : NaN;
      check(`loudnorm${key}：完成並顯示實測前/後響度（安靜音檔變大聲、接近 -14）`,
        clicked && done && Number.isFinite(before) && Number.isFinite(after) &&
        before < -30 && after > before + 10 && Math.abs(after - -14) <= 2,
        `before=${before} after=${after}`);
      check(`loudnorm${key}：成功扣點一次（jobs POST=1）`, st.calls?.jobsPost?.["aud-loudnorm"] === 1);
      await clickButton(p.sessionId, "下載 quiet_loudnorm.mp3");
      await sleep(600);
      const blob = await lastBlobBase64(p.sessionId, "audio/mpeg");
      let verified = null;
      if (blob) {
        const outPath = `${TEST_DIR}/cdp-out-loudnorm.mp3`;
        writeFileSync(outPath, Buffer.from(blob.b64, "base64"));
        const r = spawnSync("ffmpeg", ["-i", outPath, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf-8" });
        verified = String(r.stderr ?? "");
      }
      const extI = verified?.match(/"input_i"\s*:\s*"(-?[\d.]+)"/);
      const extLufs = extI ? Number(extI[1]) : NaN;
      check(`loudnorm${key}：下載 MP3 以 ffmpeg CLI 複量接近 -14 LUFS`,
        !!blob && blob.size > 1000 && Math.abs(extLufs - -14) <= 2,
        `size=${blob?.size} cliLUFS=${extLufs}`);
      check(`loudnorm${key}：無頁面錯誤`, st.errors === 0, `errors=${st.errors}`);
      if (width < 500) {
        check(`loudnorm${key}：390px 無水平溢出`, st.scrollW <= st.innerW + 1, `scrollW=${st.scrollW} innerW=${st.innerW}`);
      }
      await closePage(p);
    }
    if (wanted("loudnorm")) await runLoudnorm(1440, "");
    if (wanted("loudnorm390")) await runLoudnorm(390, "390");

    // ---- 響度正規化（影片保留畫面）----
    if (wanted("loudnorm-video")) {
      const p = await openPage("/tools/audio/aud-loudnorm", 1440);
      await waitFor(p.sessionId, "上傳音檔或影片", 60000);
      await uploadFiles(p.sessionId, [QUIET_VIDEO]);
      await waitFor(p.sessionId, "開始正規化到 -14 LUFS", 60000);
      await clickButton(p.sessionId, "開始正規化");
      const done = await waitFor(p.sessionId, "正規化完成", 180000);
      const st = await pageState(p.sessionId);
      check("loudnorm-video：影片正規化完成並明講保留畫面",
        done && st.text.includes("保留畫面") && st.text.includes("輸出 MP4"));
      check("loudnorm-video：成功扣點一次（jobs POST=1）", st.calls?.jobsPost?.["aud-loudnorm"] === 1);
      await clickButton(p.sessionId, "下載 quiet-video_loudnorm.mp4");
      await sleep(600);
      const blob = await lastBlobBase64(p.sessionId, "video/mp4");
      let streams = "";
      if (blob) {
        const outPath = `${TEST_DIR}/cdp-out-loudnorm-video.mp4`;
        writeFileSync(outPath, Buffer.from(blob.b64, "base64"));
        try {
          execFileSync("ffmpeg", ["-i", outPath], { encoding: "utf-8" });
        } catch (e) {
          streams = String(e.stderr ?? "");
        }
      }
      check("loudnorm-video：下載 MP4 同時含影像與音訊串流",
        !!blob && /Stream.*Video:/.test(streams) && /Stream.*Audio:/.test(streams),
        streams.match(/Stream[^\n]*/g)?.join(" | ") ?? `size=${blob?.size}`);
      check("loudnorm-video：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- 響度正規化拒絕（無音軌零扣點）----
    if (wanted("loudnorm-reject")) {
      const p = await openPage("/tools/audio/aud-loudnorm", 390);
      await waitFor(p.sessionId, "上傳音檔或影片", 60000);
      await uploadFiles(p.sessionId, [NO_AUDIO]);
      await waitFor(p.sessionId, "開始正規化到 -14 LUFS", 60000);
      await clickButton(p.sessionId, "開始正規化");
      const rejected = await waitFor(p.sessionId, "這支影片沒有音軌", 180000);
      const st = await pageState(p.sessionId);
      check("loudnorm-reject：無音軌影片明講沒有音軌、沒有扣點",
        rejected && st.text.includes("沒有扣點"),
        st.text.slice(st.text.indexOf("沒有音軌") - 40, st.text.indexOf("沒有音軌") + 80));
      check("loudnorm-reject：零扣點（無 jobs POST）", !st.calls?.jobsPost?.["aud-loudnorm"]);
      check("loudnorm-reject：390px 無水平溢出", st.scrollW <= st.innerW + 1, `scrollW=${st.scrollW} innerW=${st.innerW}`);
      check("loudnorm-reject：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nCDP subtitle-loudnorm batch9: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
