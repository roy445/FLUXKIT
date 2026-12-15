// CDP verification for image-tools batch 1 (2026-12-15):
// img-outpaint (AI), img-id-photo, img-qr, img-palette, img-text.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on :3105
// (e.g. `DATABASE_URL=postgresql://fluxkit:fluxkit@localhost:5432/fluxkit npx next start -p 3105`).
// Usage: node scripts/cdp-image-tools-batch1.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing, outpaint,
//   idphoto, qr, palette, text, mobile. Example: ... http://127.0.0.1:3105 qr,text
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres / no AI key, so /api/auth/me,
// /api/features/public, /api/jobs and /api/ai/run are mocked with the same
// shapes the real APIs return. The /api/ai/run mock returns a REAL wider PNG
// generated in-page (different dimensions than the padded canvas, to prove
// the composite scales + pastes the original back). Live AI generation and
// real charging still need Wei on the live site.
// Fixtures are REAL PNG files generated below (gradient portrait with a solid
// center block, white-background ID photo, known-color palette blocks) —
// never empty fixtures.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const BASE = process.argv[2] ?? "http://127.0.0.1:3105";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9231;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch1`;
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

// 直式照片 300×450：漸層底 + 中央實心紅方塊（擴圖後中央像素應原樣保留）。
const portraitPng = makePng(300, 450, (x, y) => {
  if (x >= 100 && x < 200 && y >= 175 && y < 275) return [200, 30, 30];
  return [40 + Math.round((x / 300) * 80), 90, 160 - Math.round((y / 450) * 60)];
});
writeFileSync(`${TEST_DIR}/portrait.png`, portraitPng);
// 證件照來源 600×800：白底 + 中央人物色塊（換藍底後四角應變藍）。
const idPhotoPng = makePng(600, 800, (x, y) => {
  if (x >= 200 && x < 400 && y >= 180 && y < 620) return y < 260 ? [40, 32, 28] : [232, 184, 138];
  if (x >= 150 && x < 450 && y >= 620) return [60, 80, 140];
  return [255, 255, 255];
});
writeFileSync(`${TEST_DIR}/idphoto-src.png`, idPhotoPng);
// 取色來源 400×300：左半紅、右上藍、右下綠（已知主色與覆蓋率）。
const palettePng = makePng(400, 300, (x, y) => {
  if (x < 200) return [255, 0, 0];
  return y < 150 ? [0, 128, 255] : [0, 200, 0];
});
writeFileSync(`${TEST_DIR}/palette-src.png`, palettePng);
// 加字來源 800×600：深藍底（白色文字像素可數）。
writeFileSync(`${TEST_DIR}/text-src.png`, makePng(800, 600, () => [34, 68, 102]));
// 非 QR 圖片：漸層（辨識應失敗且不扣點）。
writeFileSync(
  `${TEST_DIR}/nonqr.png`,
  makePng(400, 400, (x, y) => [Math.round((x / 400) * 255), Math.round((y / 400) * 255), 128]),
);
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
    idPhoto: { enabled: true, pricePoints: 15 },
    qrCode: { enabled: true, pricePoints: 5 },
    palette: { enabled: true, pricePoints: 5 },
    imageText: { enabled: true, pricePoints: 8 },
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

// 注入頁面的 fetch mock：計數 jobs POST（依 toolId）與 ai/run；
// ai/run 回傳一張真的比較寬的 PNG（1600×900 綠色漸層，頁內 canvas 產生）。
const MOCK_SCRIPT = `(() => {
  window.__CALLS__ = { jobsPost: {}, aiRun: 0 };
  const REAL = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = (init.method || "GET").toUpperCase();
    if (url.includes("/api/ai/run") && method === "POST") {
      window.__CALLS__.aiRun++;
      const c = document.createElement("canvas");
      c.width = 1600; c.height = 900;
      const ctx = c.getContext("2d");
      const grad = ctx.createLinearGradient(0, 0, 1600, 0);
      grad.addColorStop(0, "rgb(30,160,80)");
      grad.addColorStop(1, "rgb(20,120,60)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1600, 900);
      const base64 = c.toDataURL("image/png").split(",")[1];
      return new Response(JSON.stringify({ ok: true, jobId: "cdp-ai-job", kind: "image", mime: "image/png", base64, name: "ai_outpaint.png", creditsCharged: 50 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/jobs") && method === "POST") {
      try {
        const body = JSON.parse(init.body || "{}");
        window.__CALLS__.jobsPost[body.toolId] = (window.__CALLS__.jobsPost[body.toolId] || 0) + 1;
      } catch {}
      return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 5 }), { status: 200, headers: { "Content-Type": "application/json" } });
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
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch1"),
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

    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "AI 圖片擴圖");
      const st = await pageState(p.sessionId);
      check("/tools：列出五個新工具", ready && ["證件照製作", "QR Code 產生 / 辨識", "圖片取色", "圖片加字"].every((t) => st.text.includes(t)));
      check("/tools：總數顯示 76 個工具", st.text.includes("76 個真實處理工具") || st.text.includes("共 76 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- outpaint 1440 ----
    async function runOutpaint(width) {
      const p = await openPage("/tools/image/img-outpaint", width);
      try {
        const ready = await waitFor(p.sessionId, "上傳要延伸的照片");
        if (!ready) return { p, ok: false, why: "PAGE_NOT_READY" };
        await uploadFile(p.sessionId, `${TEST_DIR}/portrait.png`);
        const preview = await waitFor(p.sessionId, "左右延伸 16:9");
        if (!preview) return { p, ok: false, why: "NO_PREVIEW" };
        await sleep(600);
        const started = await clickButton(p.sessionId, "開始 AI 擴圖");
        if (!started) return { p, ok: false, why: "NO_START_BUTTON" };
        const dims = await waitForResult(p.sessionId);
        if (!dims) return { p, ok: false, why: "NO_RESULT" };
        const center = await sampleResultPixel(p.sessionId, Math.floor(dims.w / 2), Math.floor(dims.h / 2));
        const edge = await sampleResultPixel(p.sessionId, 8, Math.floor(dims.h / 2));
        const st = await pageState(p.sessionId);
        return { p, ok: true, dims, center, edge, st };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    if (wanted("outpaint")) {
      const r = await runOutpaint(1440);
      if (!r.ok) check("img-outpaint 1440：直式→16:9 完成", false, r.why);
      else {
        check("img-outpaint 1440：結果更寬且為 16:9（800×450）", r.dims.w === 800 && r.dims.h === 450, JSON.stringify(r.dims));
        check("img-outpaint 1440：中央像素 = 原圖紅方塊（原圖原樣貼回）", near(r.center, [200, 30, 30]), JSON.stringify(r.center));
        check("img-outpaint 1440：邊緣像素 = AI 回傳內容（綠）", r.edge && r.edge[1] > 100 && r.edge[1] > r.edge[0], JSON.stringify(r.edge));
        check("img-outpaint 1440：ai/run 只呼叫一次、無頁面錯誤", r.st.calls?.aiRun === 1 && r.st.errors === 0, JSON.stringify(r.st.calls));
      }
      await closePage(r.p);
    }

    // ---- id-photo 1440 ----
    async function runIdPhoto(width) {
      const p = await openPage("/tools/image/img-id-photo", width);
      try {
        if (!(await waitFor(p.sessionId, "上傳你的照片"))) return { p, ok: false, why: "PAGE_NOT_READY" };
        await uploadFile(p.sessionId, `${TEST_DIR}/idphoto-src.png`);
        if (!(await waitFor(p.sessionId, "換藍底"))) return { p, ok: false, why: "NO_CONTROLS" };
        await clickButton(p.sessionId, "換藍底");
        await sleep(1500); // 色度鍵去背 debounce + 處理
        if (!(await clickButton(p.sessionId, "匯出單張 JPG"))) return { p, ok: false, why: "NO_EXPORT_SINGLE" };
        const single = await waitForResult(p.sessionId);
        if (!single) return { p, ok: false, why: "NO_SINGLE_RESULT" };
        const corner = await sampleResultPixel(p.sessionId, 4, 4);
        if (!(await clickButton(p.sessionId, "匯出 4×6 排版"))) return { p, ok: false, why: "NO_EXPORT_SHEET" };
        // 等結果圖換成排版尺寸
        let sheet = null;
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
          const d = await waitForResult(p.sessionId, 2000);
          if (d && d.w === 1800) { sheet = d; break; }
          await sleep(400);
        }
        const st = await pageState(p.sessionId);
        return { p, ok: true, single, corner, sheet, st };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    if (wanted("idphoto")) {
      const r = await runIdPhoto(1440);
      if (!r.ok) check("img-id-photo 1440：單張+排版完成", false, r.why);
      else {
        check("img-id-photo 1440：單張 = 295×413", r.single.w === 295 && r.single.h === 413, JSON.stringify(r.single));
        check("img-id-photo 1440：藍底角落像素是證件藍 #438EDB", near(r.corner, [0x43, 0x8e, 0xdb], 16), JSON.stringify(r.corner));
        check("img-id-photo 1440：4×6 排版 = 1800×1200", r.sheet && r.sheet.w === 1800 && r.sheet.h === 1200, JSON.stringify(r.sheet));
        check("img-id-photo 1440：兩次匯出 = 兩次 jobs POST、無頁面錯誤",
          r.st.calls?.jobsPost?.["img-id-photo"] === 2 && r.st.errors === 0, JSON.stringify(r.st.calls));
      }
      await closePage(r.p);
    }

    // ---- QR 1440 ----
    async function runQr(width) {
      const p = await openPage("/tools/image/img-qr", width);
      try {
        if (!(await waitFor(p.sessionId, "產生 QR Code"))) return { p, ok: false, why: "PAGE_NOT_READY" };
        const content = "https://example.com/fluxkit-test";
        await setField(p.sessionId, "#qr-text", content);
        await sleep(300);
        if (!(await clickButton(p.sessionId, "產生 QR Code（消耗"))) return { p, ok: false, why: "NO_GENERATE" };
        const dims = await waitForResult(p.sessionId);
        if (!dims) return { p, ok: false, why: "NO_QR_RESULT" };
        // 用 jsQR 在頁內解碼產生的 PNG（round-trip）。
        const jsqrSrc = readFileSync(new URL("../node_modules/jsqr/dist/jsQR.js", import.meta.url), "utf-8");
        await evaljs(p.sessionId, jsqrSrc);
        const { value: roundTrip } = await evaljs(p.sessionId, `(() => {
          const img = document.querySelector('[data-testid="result-image"]');
          const c = document.createElement("canvas");
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const d = ctx.getImageData(0, 0, c.width, c.height);
          const found = window.jsQR(d.data, c.width, c.height);
          return found ? found.data : null;
        })()`);
        // 把產生的 QR 存成檔案，餵給辨識分頁。
        const { value: b64 } = await evaljs(p.sessionId, `(async () => {
          const img = document.querySelector('[data-testid="result-image"]');
          const buf = await (await fetch(img.src)).arrayBuffer();
          let bin = "";
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          return btoa(bin);
        })()`);
        const qrFile = `${TEST_DIR}/generated-qr-${width}.png`;
        writeFileSync(qrFile, Buffer.from(b64, "base64"));
        await clickButton(p.sessionId, "辨識 QR Code");
        await sleep(500);
        await uploadFile(p.sessionId, qrFile);
        const decodedOk = await waitFor(p.sessionId, content, 20000);
        const st1 = await pageState(p.sessionId);
        const jobsBefore = st1.calls?.jobsPost?.["img-qr"] ?? 0;
        // 非 QR 圖片：應報錯且不新增 jobs POST。
        await uploadFile(p.sessionId, `${TEST_DIR}/nonqr.png`);
        const errOk = await waitFor(p.sessionId, "找不到 QR Code", 20000);
        await sleep(800);
        const st2 = await pageState(p.sessionId);
        const jobsAfter = st2.calls?.jobsPost?.["img-qr"] ?? 0;
        return { p, ok: true, dims, roundTrip, content, decodedOk, errOk, jobsBefore, jobsAfter, st: st2 };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    if (wanted("qr")) {
      const r = await runQr(1440);
      if (!r.ok) check("img-qr 1440：產生+辨識完成", false, r.why);
      else {
        check("img-qr 1440：產生 QR PNG（512×512）", r.dims.w === 512 && r.dims.h === 512, JSON.stringify(r.dims));
        check("img-qr 1440：jsQR 解碼產生的 PNG 內容 round-trip", r.roundTrip === r.content, String(r.roundTrip));
        check("img-qr 1440：辨識分頁解出同一內容", r.decodedOk === true);
        check("img-qr 1440：非 QR 圖片報錯且不扣點（jobs POST 不增加）",
          r.errOk === true && r.jobsAfter === r.jobsBefore, `before=${r.jobsBefore} after=${r.jobsAfter}`);
        check("img-qr 1440：無頁面錯誤", r.st.errors === 0, `errors=${r.st.errors}`);
      }
      await closePage(r.p);
    }

    // ---- palette 1440 ----
    async function runPalette(width) {
      const p = await openPage("/tools/image/img-palette", width);
      try {
        if (!(await waitFor(p.sessionId, "上傳要取色的圖片"))) return { p, ok: false, why: "PAGE_NOT_READY" };
        await uploadFile(p.sessionId, `${TEST_DIR}/palette-src.png`);
        if (!(await waitFor(p.sessionId, "開始取色"))) return { p, ok: false, why: "NO_CONTROLS" };
        await sleep(500);
        if (!(await clickButton(p.sessionId, "開始取色"))) return { p, ok: false, why: "NO_EXTRACT" };
        const ok = await waitFor(p.sessionId, "#FF0000", 20000);
        const st = await pageState(p.sessionId);
        return { p, ok: true, found: ok, st };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    if (wanted("palette")) {
      const r = await runPalette(1440);
      if (!r.ok) check("img-palette 1440：取色完成", false, r.why);
      else {
        check("img-palette 1440：主色含 #FF0000（50%）、#0080FF、#00C800",
          r.found && r.st.text.includes("#0080FF") && r.st.text.includes("#00C800") && /覆蓋率 50%/.test(r.st.text));
        check("img-palette 1440：一次 jobs POST、無頁面錯誤",
          r.st.calls?.jobsPost?.["img-palette"] === 1 && r.st.errors === 0, JSON.stringify(r.st.calls));
      }
      await closePage(r.p);
    }

    // ---- text 1440 ----
    async function runText(width) {
      const p = await openPage("/tools/image/img-text", width);
      try {
        if (!(await waitFor(p.sessionId, "上傳要加字的圖片"))) return { p, ok: false, why: "PAGE_NOT_READY" };
        await uploadFile(p.sessionId, `${TEST_DIR}/text-src.png`);
        if (!(await waitFor(p.sessionId, "文字內容"))) return { p, ok: false, why: "NO_CONTROLS" };
        await setField(p.sessionId, "#text-content", "HELLO FLUXKIT");
        await sleep(600);
        if (!(await clickButton(p.sessionId, "匯出圖片"))) return { p, ok: false, why: "NO_EXPORT" };
        const dims = await waitForResult(p.sessionId);
        if (!dims) return { p, ok: false, why: "NO_RESULT" };
        const { value: whitePixels } = await evaljs(p.sessionId, `(() => {
          const img = document.querySelector('[data-testid="result-image"]');
          const c = document.createElement("canvas");
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const d = ctx.getImageData(0, 0, c.width, c.height).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] > 220 && d[i+1] > 220 && d[i+2] > 220) n++;
          return n;
        })()`);
        const st = await pageState(p.sessionId);
        return { p, ok: true, dims, whitePixels, st };
      } catch (e) {
        return { p, ok: false, why: String(e) };
      }
    }
    if (wanted("text")) {
      const r = await runText(1440);
      if (!r.ok) check("img-text 1440：匯出完成", false, r.why);
      else {
        check("img-text 1440：匯出尺寸 = 原圖 800×600", r.dims.w === 800 && r.dims.h === 600, JSON.stringify(r.dims));
        check("img-text 1440：文字像素存在（白色像素 > 500）", r.whitePixels > 500, `white=${r.whitePixels}`);
        check("img-text 1440：一次 jobs POST、無頁面錯誤",
          r.st.calls?.jobsPost?.["img-text"] === 1 && r.st.errors === 0, JSON.stringify(r.st.calls));
      }
      await closePage(r.p);
    }

    // ---- 390px：每個工具完整流程 + 無水平溢出 ----
    if (wanted("mobile")) {
      const flows = [
        ["img-outpaint", runOutpaint, (r) => r.dims.w === 800],
        ["img-id-photo", runIdPhoto, (r) => r.sheet && r.sheet.w === 1800],
        ["img-qr", runQr, (r) => r.roundTrip === r.content && r.errOk],
        ["img-palette", runPalette, (r) => r.found],
        ["img-text", runText, (r) => r.dims.w === 800 && r.whitePixels > 500],
      ];
      for (const [id, fn, assertFn] of flows) {
        const r = await fn(390);
        if (!r.ok) {
          check(`${id} 390px：流程完成`, false, r.why);
        } else {
          const st = r.st;
          check(`${id} 390px：流程完成且結果正確`, Boolean(assertFn(r)));
          check(`${id} 390px：無水平溢出、無頁面錯誤`,
            st.scrollW <= st.innerW + 1 && st.errors === 0,
            `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`);
        }
        await closePage(r.p);
      }
    }

    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length) {
      console.log("FAILED:");
      for (const f of failed) console.log(` - ${f.name} — ${f.detail}`);
    }
    chrome.kill();
    process.exit(failed.length ? 1 : 0);
  } catch (e) {
    console.error("CDP fatal:", e);
    chrome.kill();
    process.exit(1);
  }
}

if (!existsSync(CHROME)) {
  console.error(`Chromium not found at ${CHROME}`);
  process.exit(1);
}
main();
