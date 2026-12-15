// CDP verification for AI image tools batch 5 (2026-12-15):
// img-object-remove, img-colorize, img-style (all AI, 50 pts).
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on :3105
// Usage: node scripts/cdp-ai-image-batch5.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing, remove,
//   colorize, style, failure, studio, mobile.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres / no AI key, so /api/auth/me,
// /api/features/public, /api/jobs and /api/ai/run are mocked with the same
// shapes the real APIs return. The /api/ai/run mock records the request
// (toolId/option/prompt/image) and returns a REAL PNG generated in-page,
// so marker painting, composite and slider behavior are genuinely
// exercised; live AI generation quality and real charging/refund still
// need Wei on the live site.
// Fixtures are REAL PNG files generated below (scene with a red block
// "object", grayscale photo, color photo) — never empty fixtures.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const BASE = process.argv[2] ?? "http://127.0.0.1:3105";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9235;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch5`;
mkdirSync(TEST_DIR, { recursive: true });

// ---------- 真實 PNG fixture 產生器（純 JS，無外部相依） ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function makePng(w, h, pixelAt) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const row = y * (1 + w * 4);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixelAt(x, y);
      const i = row + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// 場景照 600x450：藍綠漸層背景 + 中央紅色方塊（要移除的「物件」x250-350 y175-275）。
const scenePng = makePng(600, 450, (x, y) => {
  if (x >= 250 && x < 350 && y >= 175 && y < 275) return [210, 30, 30];
  return [50 + Math.round((x / 600) * 40), 120, 170 - Math.round((y / 450) * 50)];
});
writeFileSync(`${TEST_DIR}/scene.png`, scenePng);
// 黑白老照片 600x450：灰階漸層 + 中央深色人物塊。
const bwPng = makePng(600, 450, (x, y) => {
  if (x >= 250 && x < 350 && y >= 120 && y < 380) return [60, 60, 60];
  const g = 90 + Math.round((y / 450) * 120);
  return [g, g, g];
});
writeFileSync(`${TEST_DIR}/bw.png`, bwPng);
console.log(`fixtures in ${TEST_DIR}`);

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
    aiOutpaint: { enabled: true, pricePoints: 50 },
    aiObjectRemove: { enabled: true, pricePoints: 50 },
    aiColorize: { enabled: true, pricePoints: 50 },
    aiStyle: { enabled: true, pricePoints: 50 },
  } },
  "/api/campaigns": { body: { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } } },
  "/api/festival": { body: FESTIVAL },
  "/api/schedules/active": { body: { banners: [], announcements: [], featuredCode: null, themeSchedule: null } },
  "/api/tools/popular": { body: { tools: [] } },
  "/api/jobs": { body: { jobs: [] } },
  "/api/plans": { body: { plans: [] } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
};

// 注入頁面的 fetch mock：記錄 ai/run 請求（toolId/option/prompt/圖片），
// 回傳一張真的 PNG（480x360 青綠漸層，頁內 canvas 產生，尺寸刻意與原圖
// 不同以證明合成有縮放）；window.__AI_FAIL__ 時回傳白話錯誤（模擬伺服器
// 失敗退款的錯誤形狀）。
const MOCK_SCRIPT = `(() => {
  window.__CALLS__ = { jobsPost: {}, aiRun: 0 };
  window.__AI_LAST__ = null;
  const REAL = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = (init.method || "GET").toUpperCase();
    if (url.includes("/api/ai/run") && method === "POST") {
      window.__CALLS__.aiRun++;
      try { window.__AI_LAST__ = JSON.parse(init.body || "{}"); } catch {}
      if (window.__AI_FAIL__) {
        return new Response(JSON.stringify({ error: "AI 服務忙碌中，點數已退回，請稍後再試" }), { status: 503, headers: { "Content-Type": "application/json" } });
      }
      const c = document.createElement("canvas");
      c.width = 480; c.height = 360;
      const ctx = c.getContext("2d");
      const grad = ctx.createLinearGradient(0, 0, 480, 360);
      grad.addColorStop(0, "rgb(20,180,160)");
      grad.addColorStop(1, "rgb(10,140,120)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 480, 360);
      const base64 = c.toDataURL("image/png").split(",")[1];
      return new Response(JSON.stringify({ ok: true, jobId: "cdp-ai-job", kind: "image", mime: "image/png", base64, name: "ai_result.png", creditsCharged: 50 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/jobs") && method === "POST") {
      try {
        const body = JSON.parse(init.body || "{}");
        window.__CALLS__.jobsPost[body.toolId] = (window.__CALLS__.jobsPost[body.toolId] || 0) + 1;
      } catch {}
      return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 50 }), { status: 200, headers: { "Content-Type": "application/json" } });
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
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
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
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch5"),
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
    const cdp = new CDP(ws);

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
    async function waitForResult(sessionId, timeoutMs = 60000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `(() => { const img = document.querySelector('[data-testid="result-image"]'); return img && img.complete && img.naturalWidth > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : null; })()`);
        if (value) return value;
        await sleep(400);
      }
      return null;
    }
    async function uploadFile(sessionId, file) {
      const { root } = await cdp.send("DOM.getDocument", {}, sessionId);
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "input[type=file]" }, sessionId);
      if (!nodeId) throw new Error("找不到上傳 input");
      await cdp.send("DOM.setFileInputFiles", { nodeId, files: [file] }, sessionId);
    }
    async function clickButton(sessionId, text) {
      const { value } = await evaljs(sessionId, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView(); b.click(); return true; })()`);
      return value === true;
    }
    async function setField(sessionId, selector, value) {
      const { value: ok } = await evaljs(sessionId, `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      return ok === true;
    }
    async function sampleResultPixel(sessionId, x, y) {
      const { value } = await evaljs(sessionId, `(() => {
        const img = document.querySelector('[data-testid="result-image"]');
        if (!img) return null;
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(${x}, ${y}, 1, 1).data;
        return [d[0], d[1], d[2]];
      })()`);
      return value;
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
    const near = (px, rgb, tol = 12) => px && rgb.every((v, i) => Math.abs(px[i] - v) <= tol);

    async function sliderState(sessionId) {
      const { value } = await evaljs(sessionId, `(() => {
        const s = document.querySelector('[role="slider"][aria-label="前後比對滑桿"]');
        return s ? Number(s.getAttribute("aria-valuenow")) : null;
      })()`);
      return value;
    }
    async function moveSlider(sessionId) {
      const before = await sliderState(sessionId);
      await evaljs(sessionId, `(() => {
        const s = document.querySelector('[role="slider"][aria-label="前後比對滑桿"]');
        if (!s) return false;
        s.focus();
        s.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        s.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        return true;
      })()`);
      await sleep(300);
      const after = await sliderState(sessionId);
      return { before, after };
    }
    async function aiLast(sessionId) {
      const { value } = await evaljs(sessionId, `(() => {
        const b = window.__AI_LAST__;
        if (!b) return null;
        return { toolId: b.toolId, option: b.option ?? null, prompt: b.prompt ?? null, imageBytes: b.imageBase64 ? b.imageBase64.length : 0 };
      })()`);
      return value;
    }
    // 解碼送給 AI 的圖片，數洋紅標記像素並取中央像素（證明選取有塗進圖片）。
    async function markerStats(sessionId) {
      const { value } = await evaljs(sessionId, `(async () => {
        const b = window.__AI_LAST__;
        if (!b || !b.imageBase64) return null;
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = "data:" + (b.imageMime || "image/png") + ";base64," + b.imageBase64; });
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let magenta = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] > 240) magenta++;
        }
        const ci = (Math.floor(c.height / 2) * c.width + Math.floor(c.width / 2)) * 4;
        return { w: c.width, h: c.height, magenta, center: [d[ci], d[ci + 1], d[ci + 2]] };
      })()`);
      return value;
    }
    // 在選取畫布上用畫筆塗抹紅色方塊區域（x 250-350, y 175-275 / 600x450）。
    async function paintObject(sessionId) {
      const { value } = await evaljs(sessionId, `(() => {
        const canvases = [...document.querySelectorAll("canvas")];
        const c = canvases.find((x) => x.width === 600 && x.height === 450) || canvases[canvases.length - 1];
        if (!c) return false;
        c.scrollIntoView({ block: "center" });
        const rect = c.getBoundingClientRect();
        const pt = (fx, fy) => ({ clientX: rect.left + rect.width * fx, clientY: rect.top + rect.height * fy });
        const fire = (type, fx, fy) => {
          const { clientX, clientY } = pt(fx, fy);
          c.dispatchEvent(new PointerEvent(type, { clientX, clientY, bubbles: true, pointerId: 1, isPrimary: true }));
        };
        for (const fy of [0.42, 0.5, 0.58]) {
          fire("pointerdown", 0.43, fy);
          for (const fx of [0.46, 0.5, 0.54, 0.57]) fire("pointermove", fx, fy);
          fire("pointerup", 0.57, fy);
        }
        return true;
      })()`);
      return value === true;
    }

    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "AI 物件移除");
      const st = await pageState(p.sessionId);
      check("/tools：列出三個新工具", ready && ["老照片上色", "AI 風格轉換"].every((t) => st.text.includes(t)));
      check("/tools：總數顯示 90 個工具", st.text.includes("90 個真實處理工具") || st.text.includes("共 90 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- 物件移除 ----
    async function runRemove(width) {
      const p = await openPage("/tools/image/img-object-remove", width);
      try {
        if (!(await waitFor(p.sessionId, "上傳要移除物件的照片"))) return { p, ok: false, why: "PAGE_NOT_READY" };
        await uploadFile(p.sessionId, `${TEST_DIR}/scene.png`);
        if (!(await waitFor(p.sessionId, "確認圈選"))) return { p, ok: false, why: "NO_SELECTION_STEP" };
        await sleep(600);
        await setField(p.sessionId, "#object-remove-hint", "中央的紅色方塊");
        if (!(await paintObject(p.sessionId))) return { p, ok: false, why: "PAINT_FAILED" };
        await sleep(400);
        if (!(await clickButton(p.sessionId, "確認圈選，開始 AI 移除"))) return { p, ok: false, why: "NO_CONFIRM" };
        const dims = await waitForResult(p.sessionId);
        if (!dims) return { p, ok: false, why: "NO_RESULT" };
        const center = await sampleResultPixel(p.sessionId, 300, 225);
        const corner = await sampleResultPixel(p.sessionId, 6, 6);
        const marker = await markerStats(p.sessionId);
        const last = await aiLast(p.sessionId);
        const slider = await moveSlider(p.sessionId);
        const st = await pageState(p.sessionId);
        return { p, ok: true, dims, center, corner, marker, last, slider, st };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    function checkRemove(r, width) {
      const tag = `img-object-remove ${width}`;
      if (!r.ok) { check(`${tag}：圈選→移除完成`, false, r.why); return; }
      check(`${tag}：成品 = 原圖尺寸 600x450`, r.dims.w === 600 && r.dims.h === 450, JSON.stringify(r.dims));
      check(`${tag}：送 AI 的圖片含洋紅標記（選取真的進圖片）`,
        r.marker && r.marker.magenta > 2000 && near(r.marker.center, [255, 0, 255], 20),
        JSON.stringify(r.marker));
      check(`${tag}：請求 toolId/提示正確`, r.last?.toolId === "img-object-remove" && r.last?.prompt === "中央的紅色方塊", JSON.stringify(r.last));
      check(`${tag}：圈選區像素 = AI 填補（青綠，非原紅方塊）`,
        r.center && r.center[1] > 100 && r.center[0] < 80, JSON.stringify(r.center));
      check(`${tag}：未圈選角落 = 原圖像素`, near(r.corner, [50, 120, 170], 14), JSON.stringify(r.corner));
      check(`${tag}：前後比對滑桿存在且可移動`,
        r.slider.before !== null && r.slider.after > r.slider.before, JSON.stringify(r.slider));
      check(`${tag}：ai/run 只呼叫一次、無頁面錯誤、無水平溢出`,
        r.st.calls?.aiRun === 1 && r.st.errors === 0 && r.st.scrollW <= r.st.innerW + 1,
        `calls=${JSON.stringify(r.st.calls)} errors=${r.st.errors} scrollW=${r.st.scrollW} innerW=${r.st.innerW}`);
    }
    if (wanted("remove")) {
      const r = await runRemove(1440);
      checkRemove(r, 1440);
      await closePage(r.p);
    }

    // ---- 老照片上色 ----
    async function runColorize(width) {
      const p = await openPage("/tools/image/img-colorize", width);
      try {
        if (!(await waitFor(p.sessionId, "上傳黑白老照片"))) return { p, ok: false, why: "PAGE_NOT_READY" };
        // 先傳彩色照：應提醒已是彩色。
        await uploadFile(p.sessionId, `${TEST_DIR}/scene.png`);
        const warned = await waitFor(p.sessionId, "已經是彩色的", 15000);
        await clickButton(p.sessionId, "換一張照片");
        await sleep(400);
        await uploadFile(p.sessionId, `${TEST_DIR}/bw.png`);
        if (!(await waitFor(p.sessionId, "懷舊暖色"))) return { p, ok: false, why: "NO_CONTROLS" };
        await clickButton(p.sessionId, "懷舊暖色");
        await setField(p.sessionId, "#colorize-hint", "1960 年代的街道");
        await sleep(300);
        if (!(await clickButton(p.sessionId, "開始 AI 上色"))) return { p, ok: false, why: "NO_START" };
        const dims = await waitForResult(p.sessionId);
        if (!dims) return { p, ok: false, why: "NO_RESULT" };
        const last = await aiLast(p.sessionId);
        const slider = await moveSlider(p.sessionId);
        const st = await pageState(p.sessionId);
        return { p, ok: true, warned, dims, last, slider, st };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    function checkColorize(r, width) {
      const tag = `img-colorize ${width}`;
      if (!r.ok) { check(`${tag}：上色完成`, false, r.why); return; }
      check(`${tag}：彩色照有提醒`, r.warned === true);
      check(`${tag}：結果為 AI 回傳圖`, r.dims.w === 480 && r.dims.h === 360, JSON.stringify(r.dims));
      check(`${tag}：請求 option=warm、提示正確`,
        r.last?.toolId === "img-colorize" && r.last?.option === "warm" && r.last?.prompt === "1960 年代的街道",
        JSON.stringify(r.last));
      check(`${tag}：前後比對滑桿存在且可移動`,
        r.slider.before !== null && r.slider.after > r.slider.before, JSON.stringify(r.slider));
      check(`${tag}：ai/run 只呼叫一次、無頁面錯誤、無水平溢出`,
        r.st.calls?.aiRun === 1 && r.st.errors === 0 && r.st.scrollW <= r.st.innerW + 1,
        `calls=${JSON.stringify(r.st.calls)} errors=${r.st.errors} scrollW=${r.st.scrollW} innerW=${r.st.innerW}`);
    }
    if (wanted("colorize")) {
      const r = await runColorize(1440);
      checkColorize(r, 1440);
      await closePage(r.p);
    }

    // ---- AI 風格轉換 ----
    async function runStyle(width) {
      const p = await openPage("/tools/image/img-style", width);
      try {
        if (!(await waitFor(p.sessionId, "上傳要轉換風格的照片"))) return { p, ok: false, why: "PAGE_NOT_READY" };
        await uploadFile(p.sessionId, `${TEST_DIR}/scene.png`);
        if (!(await waitFor(p.sessionId, "水彩"))) return { p, ok: false, why: "NO_CONTROLS" };
        await clickButton(p.sessionId, "水彩");
        await sleep(300);
        if (!(await clickButton(p.sessionId, "開始 AI 水彩轉換"))) return { p, ok: false, why: "NO_START" };
        const dims = await waitForResult(p.sessionId);
        if (!dims) return { p, ok: false, why: "NO_RESULT" };
        const last = await aiLast(p.sessionId);
        const slider = await moveSlider(p.sessionId);
        const st = await pageState(p.sessionId);
        return { p, ok: true, dims, last, slider, st };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    function checkStyle(r, width) {
      const tag = `img-style ${width}`;
      if (!r.ok) { check(`${tag}：風格轉換完成`, false, r.why); return; }
      check(`${tag}：結果為 AI 回傳圖`, r.dims.w === 480 && r.dims.h === 360, JSON.stringify(r.dims));
      check(`${tag}：請求 option=watercolor`,
        r.last?.toolId === "img-style" && r.last?.option === "watercolor", JSON.stringify(r.last));
      check(`${tag}：前後比對滑桿存在且可移動`,
        r.slider.before !== null && r.slider.after > r.slider.before, JSON.stringify(r.slider));
      check(`${tag}：ai/run 只呼叫一次、無頁面錯誤、無水平溢出`,
        r.st.calls?.aiRun === 1 && r.st.errors === 0 && r.st.scrollW <= r.st.innerW + 1,
        `calls=${JSON.stringify(r.st.calls)} errors=${r.st.errors} scrollW=${r.st.scrollW} innerW=${r.st.innerW}`);
    }
    if (wanted("style")) {
      const r = await runStyle(1440);
      checkStyle(r, 1440);
      await closePage(r.p);
    }

    // ---- AI 失敗：白話錯誤、無結果、只呼叫一次 ----
    if (wanted("failure")) {
      const p = await openPage("/tools/image/img-style", 1440);
      try {
        await waitFor(p.sessionId, "上傳要轉換風格的照片");
        await uploadFile(p.sessionId, `${TEST_DIR}/scene.png`);
        await waitFor(p.sessionId, "開始 AI");
        await evaljs(p.sessionId, `window.__AI_FAIL__ = true`);
        await clickButton(p.sessionId, "開始 AI 動畫風轉換");
        const errOk = await waitFor(p.sessionId, "點數已退回", 20000);
        await sleep(600);
        const st = await pageState(p.sessionId);
        const hasResult = await evaljs(p.sessionId, `!!document.querySelector('[data-testid="result-image"]')`);
        check("AI 失敗：顯示白話錯誤（含點數已退回）", errOk);
        check("AI 失敗：無結果圖、ai/run 只呼叫一次、無頁面錯誤",
          hasResult.value === false && st.calls?.aiRun === 1 && st.errors === 0,
          `calls=${JSON.stringify(st.calls)} errors=${st.errors}`);
      } catch (e) {
        check("AI 失敗案例執行", false, String(e));
      }
      await closePage(p);
    }

    // ---- CategoryStudio 分類頁 ----
    if (wanted("studio")) {
      const p = await openPage("/tools/image", 1440);
      try {
        const ready = await waitFor(p.sessionId, "AI 物件移除");
        await clickButton(p.sessionId, "AI 物件移除");
        const ws = await waitFor(p.sessionId, "上傳要移除物件的照片", 15000);
        await clickButton(p.sessionId, "老照片上色");
        const ws2 = await waitFor(p.sessionId, "上傳黑白老照片", 15000);
        await clickButton(p.sessionId, "AI 風格轉換");
        const ws3 = await waitFor(p.sessionId, "上傳要轉換風格的照片", 15000);
        const st = await pageState(p.sessionId);
        check("CategoryStudio：三個工具直連客製化工作區", ready && ws && ws2 && ws3);
        check("CategoryStudio：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      } catch (e) {
        check("CategoryStudio 案例執行", false, String(e));
      }
      await closePage(p);
    }

    // ---- Mobile 390：三個工具完整流程 ----
    if (wanted("mobile")) {
      const r1 = await runRemove(390);
      checkRemove(r1, 390);
      await closePage(r1.p);
      const r2 = await runColorize(390);
      checkColorize(r2, 390);
      await closePage(r2.p);
      const r3 = await runStyle(390);
      checkStyle(r3, 390);
      await closePage(r3.p);
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\ncdp-ai-image-batch5: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
