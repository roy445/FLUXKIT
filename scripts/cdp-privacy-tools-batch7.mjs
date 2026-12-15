// CDP verification for privacy-tools batch 7 (2026-12-15):
// img-face-blur, img-similar, img-exif-strip.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on :3111
// (e.g. `DATABASE_URL=postgres://user:pass@127.0.0.1:5432/fluxkit npm run start -- -p 3111`).
// Usage: node scripts/cdp-privacy-tools-batch7.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing,
//   face, face390, face-reject, similar, similar390, similar-reject,
//   exif, exif-rotated, exif390, exif-clean.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked with the same shapes the real APIs return; real
// charging still needs Wei on the live site. Sandbox Chromium has no
// egress, so the face-detection CDN requests (bundle + wasm + model) are
// intercepted and served from local copies of the SAME CDN bytes in
// ~/workspace/fluxkit-cdp/mediapipe-local (downloaded with curl; same
// model, same code path as production). WebGL via SwiftShader flags —
// the detector needs WebGL even with the CPU delegate.
// Fixtures are REAL photos (Wikimedia Commons, in
// ~/workspace/fluxkit-cdp/fixtures-batch7): portrait.jpg (3 visible
// faces), selfie.jpg (1 face), group.jpg/group2.jpg (distinct scenes),
// portrait copies/resizes for duplicates; EXIF fixtures are those photos
// with a synthetic GPS/camera/time APP1 segment injected
// (scripts/exif-fixture.mjs).
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { injectExif } from "./exif-fixture.mjs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3111";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9242;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch7`;
mkdirSync(TEST_DIR, { recursive: true });

const PORTRAIT = `${TEST_DIR}/portrait.jpg`;
const SELFIE = `${TEST_DIR}/selfie.jpg`;
const GROUP = `${TEST_DIR}/group.jpg`;
const GROUP2 = `${TEST_DIR}/group2.jpg`;
const COPY = `${TEST_DIR}/portrait-copy.jpg`;
const SMALL = `${TEST_DIR}/portrait-small.jpg`;
const BRIGHT = `${TEST_DIR}/portrait-bright.jpg`;
for (const f of [PORTRAIT, SELFIE, GROUP, GROUP2, COPY, SMALL, BRIGHT]) {
  if (!existsSync(f)) {
    console.error(`missing fixture ${f} — real photos live in ~/workspace/fluxkit-cdp/fixtures-batch7`);
    process.exit(1);
  }
}
// EXIF fixtures: real photos + injected GPS/camera/time
const EXIF_PORTRAIT = `${TEST_DIR}/exif-portrait.jpg`;
const EXIF_SELFIE = `${TEST_DIR}/exif-selfie.jpg`;
writeFileSync(EXIF_PORTRAIT, injectExif(readFileSync(PORTRAIT)));
const EXIF_ROTATED = `${TEST_DIR}/exif-rotated-portrait.jpg`;
writeFileSync(EXIF_ROTATED, injectExif(readFileSync(PORTRAIT), 6));
writeFileSync(EXIF_SELFIE, injectExif(readFileSync(SELFIE)));
const NOT_IMAGE = `${TEST_DIR}/not-image.txt`;
writeFileSync(NOT_IMAGE, "this is not an image");
console.log(`fixtures in ${TEST_DIR}`);

// ---------- 人臉偵測 CDN 本地攔截（同一批 CDN bytes） ----------
const VISION_LOCAL_DIR = process.env.VISION_LOCAL_DIR ?? `${process.env.HOME}/workspace/fluxkit-cdp/mediapipe-local`;
const VISION_LOCAL_FILES = [
  "vision_bundle.mjs",
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm",
  "blaze_face_short_range.tflite",
];
const VISION_LOCAL = new Map();
for (const f of VISION_LOCAL_FILES) {
  const full = `${VISION_LOCAL_DIR}/${f}`;
  if (existsSync(full)) VISION_LOCAL.set(f, full);
}
console.log(`vision local cache: ${VISION_LOCAL.size}/${VISION_LOCAL_FILES.length} files`);
function localFor(url) {
  try {
    const base = new URL(url).pathname.split("/").pop() ?? "";
    return VISION_LOCAL.get(base) ?? null;
  } catch { return null; }
}
function mimeFor(file) {
  if (file.endsWith(".wasm")) return "application/wasm";
  if (file.endsWith(".tflite")) return "application/octet-stream";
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
    faceBlur: { enabled: true, pricePoints: 15 },
    similarPhotos: { enabled: true, pricePoints: 10 },
    exifStrip: { enabled: true, pricePoints: 5 },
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
      return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 15 }), { status: 200, headers: { "Content-Type": "application/json" } });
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
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--disable-dev-shm-usage",
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch7"),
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
    async function openPage(url, width, height = 1100) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("DOM.enable", {}, sessionId);
      await cdp.send("Fetch.enable", { patterns: [
        { urlPattern: "*cdn.jsdelivr.net/npm/@mediapipe/*" },
        { urlPattern: "*unpkg.com/@mediapipe/*" },
        { urlPattern: "*storage.googleapis.com/mediapipe-models/*" },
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
    async function waitFor(sessionId, text, timeoutMs = 60000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(text)}) : false`);
        if (value) return true;
        await sleep(400);
      }
      return false;
    }
    async function waitEval(sessionId, expression, timeoutMs = 60000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, expression);
        if (value) return value;
        await sleep(500);
      }
      return null;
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
    // 取頁面中最後一個指定型別 blob 的 base64（ZIP 驗證用）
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
      const ready = await waitFor(p.sessionId, "人臉自動馬賽克");
      const st = await pageState(p.sessionId);
      check("/tools：列出三個新工具", ready && ["相似照片查找", "照片去 EXIF"].every((t) => st.text.includes(t)));
      check("/tools：總數顯示 96 個工具", st.text.includes("96 個真實處理工具") || st.text.includes("共 96 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- face blur ----
    async function runFace(width, key, fixture, expectedFaces) {
      const p = await openPage("/tools/image/img-face-blur", width);
      await waitFor(p.sessionId, "上傳照片", 60000);
      const st0 = await pageState(p.sessionId);
      check(`face${key}：AI 偵測標示＋不上傳文案`, st0.text.includes("AI 偵測") && st0.text.includes("照片不會上傳"));
      await uploadFiles(p.sessionId, [fixture]);
      const detected = await waitEval(p.sessionId,
        `document.querySelectorAll('[data-testid="face-box"]').length >= ${expectedFaces} && document.body.innerText.includes("AI 偵測到")`,
        180000);
      const { value: boxInfo } = await evaljs(p.sessionId, `(() => {
        const boxes = [...document.querySelectorAll('[data-testid="face-box"]')];
        return {
          count: boxes.length,
          enabled: boxes.filter((b) => b.dataset.enabled === "true").length,
          first: boxes[0] ? { left: boxes[0].style.left, top: boxes[0].style.top, width: boxes[0].style.width, height: boxes[0].style.height } : null,
          status: document.querySelector('[data-testid="face-detect-status"]')?.innerText ?? "",
        };
      })()`);
      check(`face${key}：真照片 AI 偵測到 ${expectedFaces} 張臉`, !!detected && boxInfo?.count === expectedFaces,
        `boxes=${boxInfo?.count} status=${(boxInfo?.status ?? "").slice(0, 80)}`);
      return { p, boxInfo };
    }

    if (wanted("face")) {
      const { p, boxInfo } = await runFace(1440, "", PORTRAIT, 3);
      // 點框開關：關掉第一張 → 遮住 2/3，再點回來
      await evaljs(p.sessionId, `document.querySelector('[data-testid="face-box"]').click()`);
      await sleep(600);
      let st = await pageState(p.sessionId);
      check("face：點框取消遮罩（2/3）", st.text.includes("遮住 2 / 3"));
      await evaljs(p.sessionId, `document.querySelector('[data-testid="face-box"]').click()`);
      await sleep(600);
      st = await pageState(p.sessionId);
      check("face：再點框恢復遮罩（3/3）", st.text.includes("遮住 3 / 3"));

      // 手動補框：開啟手動模式，在舞台上拖曳
      await clickButton(p.sessionId, "手動補框");
      await sleep(300);
      const { value: stage } = await evaljs(p.sessionId, `(() => {
        const img = document.querySelector('[data-testid="face-preview"]');
        img.scrollIntoView({ block: "center" });
        const r = img.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      })()`);
      const x1 = stage.x + stage.w * 0.42, y1 = stage.y + stage.h * 0.55;
      const x2 = stage.x + stage.w * 0.55, y2 = stage.y + stage.h * 0.75;
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", clickCount: 1 }, p.sessionId);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: (x1 + x2) / 2, y: (y1 + y2) / 2, button: "left" }, p.sessionId);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x2, y: y2, button: "left" }, p.sessionId);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", clickCount: 1 }, p.sessionId);
      await sleep(600);
      const { value: afterManual } = await evaljs(p.sessionId,
        `document.querySelectorAll('[data-testid="face-box"]').length`);
      check("face：拖曳新增手動框（共 4 框）", afterManual === 4, `boxes=${afterManual}`);
      await clickButton(p.sessionId, "清除手動框");
      await sleep(400);

      // 輸出馬賽克
      const clicked = await clickButton(p.sessionId, "輸出遮罩照片");
      check("face：可輸出遮罩照片", clicked);
      const resultReady = await waitEval(p.sessionId,
        `(() => { const c = document.querySelector('[data-testid="result-image"]'); const imgs = c ? c.querySelectorAll("img") : []; return imgs.length >= 2 && [...imgs].every((i) => i.complete && i.naturalWidth > 0); })()`,
        120000);
      check("face：結果含前後比對滑桿（原圖＋遮罩後）", !!resultReady);
      // 像素驗證：第一張臉框內大幅改變、框外角落幾乎不變
      const first = boxInfo.first;
      const fx = parseFloat(first.left) / 100, fy = parseFloat(first.top) / 100;
      const fw = parseFloat(first.width) / 100, fh = parseFloat(first.height) / 100;
      const { value: diff } = await evaljs(p.sessionId, `(async () => {
        const imgs = document.querySelector('[data-testid="result-image"]').querySelectorAll("img");
        const [after, before] = [imgs[0], imgs[1]];
        const W = before.naturalWidth, H = before.naturalHeight;
        const mk = (img) => { const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d"); x.drawImage(img, 0, 0); return x.getImageData(0, 0, W, H).data; };
        const a = mk(after), b = mk(before);
        const regionDiff = (x0, y0, x1, y1) => {
          let sum = 0, n = 0;
          for (let y = Math.floor(y0 * H); y < y1 * H; y += 3)
            for (let x = Math.floor(x0 * W); x < x1 * W; x += 3) {
              const i = (y * W + x) * 4;
              sum += Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]);
              n++;
            }
          return n ? sum / n / 3 : 0;
        };
        return {
          inside: regionDiff(${fx + fw * 0.2}, ${fy + fh * 0.2}, ${fx + fw * 0.8}, ${fy + fh * 0.8}),
          outside: regionDiff(0.01, 0.01, 0.12, 0.12),
          w: W, h: H,
        };
      })()`);
      check("face：框內像素被馬賽克改變", !!diff && diff.inside > 8, JSON.stringify(diff));
      check("face：框外像素幾乎不變", !!diff && diff.outside < 4, JSON.stringify(diff));
      st = await pageState(p.sessionId);
      check("face：jobs POST img-face-blur ×1", st.calls?.jobsPost?.["img-face-blur"] === 1, JSON.stringify(st.calls));
      check("face：無水平溢出、無頁面錯誤", st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);

      // 模糊模式再輸出一次
      await clickButton(p.sessionId, "模糊");
      await sleep(800);
      await clickButton(p.sessionId, "輸出遮罩照片");
      const blurDone = await waitEval(p.sessionId,
        `window.__CALLS__?.jobsPost?.["img-face-blur"] === 2`, 120000);
      check("face：模糊模式輸出成功（第二次扣點）", !!blurDone);
      await closePage(p);
    }

    if (wanted("face390")) {
      const { p } = await runFace(390, "390", SELFIE, 1);
      await clickButton(p.sessionId, "輸出遮罩照片");
      const done = await waitEval(p.sessionId,
        `window.__CALLS__?.jobsPost?.["img-face-blur"] === 1`, 120000);
      const st = await pageState(p.sessionId);
      check("face390：輸出成功扣點 ×1", !!done, JSON.stringify(st.calls));
      check("face390：無水平溢出、無頁面錯誤", st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }

    if (wanted("face-reject")) {
      const p = await openPage("/tools/image/img-face-blur", 1440);
      await waitFor(p.sessionId, "上傳照片", 60000);
      await uploadFiles(p.sessionId, [NOT_IMAGE]);
      const errShown = await waitFor(p.sessionId, "無法讀取", 30000);
      const st = await pageState(p.sessionId);
      check("face-reject：非圖片顯示錯誤", errShown);
      check("face-reject：零 jobs（不扣點）", !st.calls?.jobsPost?.["img-face-blur"], JSON.stringify(st.calls));
      await closePage(p);
    }

    // ---- similar ----
    async function runSimilar(width, key) {
      const p = await openPage("/tools/image/img-similar", width);
      await waitFor(p.sessionId, "上傳多張照片", 60000);
      await uploadFiles(p.sessionId, [PORTRAIT, COPY, SMALL, BRIGHT, GROUP, GROUP2, SELFIE]);
      const done = await waitFor(p.sessionId, "找到 1 組相似照片", 120000);
      const st = await pageState(p.sessionId);
      check(`similar${key}：7 張中找出 1 組相似（重複+縮圖+調亮共 4 張）`, done && st.text.includes("共 4 張"),
        st.text.match(/共 7 張：[^\n]*/)?.[0] ?? "");
      check(`similar${key}：3 張不同照片列為無相似對象`, st.text.includes("3 張沒有相似對象"));
      const { value: groupCards } = await evaljs(p.sessionId,
        `document.querySelectorAll('[data-testid="similar-group"] label').length`);
      check(`similar${key}：相似組並排 4 張`, groupCards === 4, `cards=${groupCards}`);
      check(`similar${key}：顯示相似度百分比`, /相似 100%/.test(st.text));
      return p;
    }

    if (wanted("similar")) {
      const p = await runSimilar(1440, "");
      const clicked = await clickButton(p.sessionId, "打包下載保留的");
      check("similar：可打包保留照片", clicked);
      const done = await waitEval(p.sessionId,
        `window.__CALLS__?.jobsPost?.["img-similar"] === 1 && document.body.innerText.includes("打包完成")`,
        120000);
      check("similar：打包完成扣點 ×1", !!done);
      await clickButton(p.sessionId, "下載 fluxkit-kept-photos.zip");
      await sleep(800);
      const zip = await lastBlobBase64(p.sessionId, "zip");
      const zipText = zip ? Buffer.from(zip.b64, "base64").toString("latin1") : "";
      check("similar：ZIP 含保留的 4 張（基準+3 單張）、不含被淘汰的重複",
        !!zip && zipText.includes("portrait.jpg") && zipText.includes("group.jpg") &&
        zipText.includes("group2.jpg") && zipText.includes("selfie.jpg") &&
        !zipText.includes("portrait-copy.jpg") && !zipText.includes("portrait-small.jpg") &&
        !zipText.includes("portrait-bright.jpg"),
        zip ? `zip ${zip.size} bytes` : "no zip blob");
      const st = await pageState(p.sessionId);
      check("similar：無水平溢出、無頁面錯誤", st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }

    if (wanted("similar390")) {
      const p = await runSimilar(390, "390");
      const st = await pageState(p.sessionId);
      check("similar390：無水平溢出、無頁面錯誤", st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }

    if (wanted("similar-reject")) {
      const p = await openPage("/tools/image/img-similar", 1440);
      await waitFor(p.sessionId, "上傳多張照片", 60000);
      await uploadFiles(p.sessionId, [PORTRAIT]);
      const errShown = await waitFor(p.sessionId, "請至少上傳 2 張照片", 30000);
      const st = await pageState(p.sessionId);
      check("similar-reject：單張顯示錯誤", errShown);
      check("similar-reject：零 jobs（不扣點）", !st.calls?.jobsPost?.["img-similar"], JSON.stringify(st.calls));
      await closePage(p);
    }

    // ---- exif strip ----
    async function runExif(width, key) {
      const p = await openPage("/tools/image/img-exif-strip", width);
      await waitFor(p.sessionId, "上傳照片（可多選）", 60000);
      await uploadFiles(p.sessionId, [EXIF_PORTRAIT, EXIF_SELFIE]);
      const shown = await waitFor(p.sessionId, "2 張含有 GPS 拍攝位置", 60000);
      const st = await pageState(p.sessionId);
      check(`exif${key}：先顯示帶著的中繼資料（GPS/相機/時間）`,
        shown && st.text.includes("GPS 25.033") && st.text.includes("TestCam X100") && st.text.includes("2026-12-01"),
        st.text.match(/共 2 張：[^\n]*/)?.[0] ?? "");
      return p;
    }

    if (wanted("exif")) {
      const p = await runExif(1440, "");
      await clickButton(p.sessionId, "去除全部中繼資料");
      const done = await waitEval(p.sessionId,
        `window.__CALLS__?.jobsPost?.["img-exif-strip"] === 1 && document.body.innerText.includes("中繼資料 0 個欄位")`,
        120000);
      check("exif：去除完成並顯示驗證結果、扣點 ×1", !!done);
      if (!done) {
        const dbg = await pageState(p.sessionId);
        console.log("DEBUG exif page text:", dbg.text.slice(dbg.text.indexOf("照片去 EXIF"), dbg.text.indexOf("照片去 EXIF") + 1500));
        console.log("DEBUG calls:", JSON.stringify(dbg.calls));
      }
      await clickButton(p.sessionId, "下載 fluxkit-clean-photos.zip");
      await sleep(800);
      // 取 ZIP 回 node 端，用 exifr 重新解析每一張，確認零 EXIF/GPS
      const zip = await lastBlobBase64(p.sessionId, "zip");
      let verified = false;
      let detail = "no zip blob";
      if (zip) {
        const { execFileSync } = await import("node:child_process");
        const zipPath = `${TEST_DIR}/cdp-exif-out.zip`;
        writeFileSync(zipPath, Buffer.from(zip.b64, "base64"));
        const listing = execFileSync("python3", ["-c",
          `import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print("\\n".join(z.namelist())); [z.extract(n, sys.argv[2]) for n in z.namelist()]`,
          zipPath, `${TEST_DIR}/cdp-exif-out`], { encoding: "utf-8" });
        const names = listing.trim().split("\n").filter(Boolean);
        const exifr = (await import("exifr")).default;
        const checks = [];
        for (const name of names) {
          const bytes = readFileSync(`${TEST_DIR}/cdp-exif-out/${name}`);
          const parsed = await exifr.parse(bytes, { tiff: true, exif: true, gps: true, icc: false, jfif: false, ihdr: false }).catch(() => ({}));
          const fields = parsed ? Object.keys(parsed).filter((k) => parsed[k] !== undefined).length : 0;
          const hasMarker = bytes.includes(Buffer.from("Exif\0\0")) || bytes.includes(Buffer.from("eXIf"));
          checks.push(`${name}: fields=${fields} marker=${hasMarker}`);
          if (fields !== 0 || hasMarker) verified = false;
          else if (checks.length === 1) verified = true;
        }
        verified = verified && names.length === 2;
        detail = checks.join("; ");
      }
      check("exif：輸出 ZIP 內 2 張重新解析皆零 EXIF/GPS、無標記", verified, detail);
      const st = await pageState(p.sessionId);
      check("exif：無水平溢出、無頁面錯誤", st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }

    if (wanted("exif-rotated")) {
      const p = await openPage("/tools/image/img-exif-strip", 1440);
      await waitFor(p.sessionId, "上傳照片（可多選）", 60000);
      await uploadFiles(p.sessionId, [EXIF_ROTATED]);
      await waitFor(p.sessionId, "GPS 25.033", 60000);
      await clickButton(p.sessionId, "去除全部中繼資料");
      const done = await waitEval(p.sessionId,
        `window.__CALLS__?.jobsPost?.["img-exif-strip"] === 1`, 120000);
      await clickButton(p.sessionId, "下載 exif-rotated-portrait_clean.png");
      await sleep(800);
      const { value: dims } = await evaljs(p.sessionId, `(async () => {
        const blobs = (window.__BLOBS__ || []).filter((b) => b.type.includes("png"));
        const last = blobs[blobs.length - 1];
        if (!last) return null;
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = last.url; });
        return { w: img.naturalWidth, h: img.naturalHeight };
      })()`);
      check("exif-rotated：方向轉正後輸出（1280×927 → 927×1280）且扣點 ×1",
        !!done && dims?.w === 927 && dims?.h === 1280, JSON.stringify(dims));
      await closePage(p);
    }

    if (wanted("exif390")) {
      const p = await runExif(390, "390");
      const st = await pageState(p.sessionId);
      check("exif390：無水平溢出、無頁面錯誤", st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
      await closePage(p);
    }

    if (wanted("exif-clean")) {
      const p = await openPage("/tools/image/img-exif-strip", 1440);
      await waitFor(p.sessionId, "上傳照片（可多選）", 60000);
      await uploadFiles(p.sessionId, [SELFIE]);
      const clean = await waitFor(p.sessionId, "不需要處理", 60000);
      const st = await pageState(p.sessionId);
      check("exif-clean：本來無中繼資料時明講不需要處理", clean && st.text.includes("沒有扣點"));
      check("exif-clean：零 jobs（不扣點）", !st.calls?.jobsPost?.["img-exif-strip"], JSON.stringify(st.calls));
      await closePage(p);
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
