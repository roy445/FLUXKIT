// CDP verification for AI model migration (2026-12-15): FLUX.1 下架後
// img-generate / img-style（編輯）/ img-ocr 在新模型回應形狀下仍可運作。
// /api/ai/run mock 回傳新形狀：kind=image、mime=image/jpeg、
// name=ai_*.jpg（FLUX.2 Klein 官方文件記載回傳 JPEG）；OCR 回 kind=text。
// Expects production server on :3105. Usage: node scripts/cdp-ai-model-fix.mjs [baseUrl]
// Limits (sandbox): no Postgres / no AI key — auth/features/jobs/ai-run
// mocked with real API shapes; live endpoint call unverified until Wei tests.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const BASE = process.argv[2] ?? "http://127.0.0.1:3105";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9236;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-model-fix`;
mkdirSync(TEST_DIR, { recursive: true });

// 真實 PNG fixture（純 JS）
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function makePng(w, h, pixelAt) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) { const row = y * (1 + w * 4); raw[row] = 0;
    for (let x = 0; x < w; x++) { const [r, g, b] = pixelAt(x, y); const i = row + 1 + x * 4; raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))]);
}
writeFileSync(`${TEST_DIR}/scene.png`, makePng(320, 240, (x, y) => [x % 256, y % 256, 160]));

const FESTIVAL = { config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 20, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {} };
const MOCKS = {
  "/api/auth/me": { body: { user: { id: "cdp-user", email: "cdp@test.local", name: "測試使用者", role: "user", status: "active", planId: null, planSlug: "professional", planName: "PRO", canProMode: true, canAdvanced: true, maxFileSizeMb: 500, maxBatch: 20, dailyLimit: 200, balance: 1000, planExpiresAt: null, birthMonth: null, birthDay: null, birthdaySetAt: null, isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0 } } },
  "/api/features/public": { body: {
    photoCollage: { enabled: true, basePricePoints: 12, perPhotoPoints: 2, templates: [] },
    photoTemplates: { enabled: true, pricePoints: 12, templates: [] },
    newToolLabel: { enabled: true, windowDays: 14 },
    aiOutpaint: { enabled: true, pricePoints: 50 }, aiObjectRemove: { enabled: true, pricePoints: 50 },
    aiColorize: { enabled: true, pricePoints: 50 }, aiStyle: { enabled: true, pricePoints: 50 },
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
  window.__CALLS__ = { aiRun: 0 };
  window.__AI_LAST__ = null;
  const REAL = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = (init.method || "GET").toUpperCase();
    if (url.includes("/api/ai/run") && method === "POST") {
      window.__CALLS__.aiRun++;
      let body = {};
      try { body = JSON.parse(init.body || "{}"); window.__AI_LAST__ = body; } catch {}
      if (body.toolId === "img-ocr") {
        return new Response(JSON.stringify({ ok: true, jobId: "cdp-ocr", kind: "text", text: "MOCK OCR：你好 Hello 123", creditsCharged: 30 }),
          { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const c = document.createElement("canvas");
      c.width = 480; c.height = 360;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "rgb(20,180,160)"; ctx.fillRect(0, 0, 480, 360);
      const base64 = c.toDataURL("image/jpeg", 0.9).split(",")[1];
      const name = body.toolId === "img-generate" ? "ai_generated.jpg" : "ai_style.jpg";
      return new Response(JSON.stringify({ ok: true, jobId: "cdp-ai", kind: "image", mime: "image/jpeg", base64, name, creditsCharged: 50 }),
        { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/jobs") && method === "POST") {
      return new Response(JSON.stringify({ job: { id: "cdp-job" }, creditsCharged: 50 }), { status: 200, headers: { "Content-Type": "application/json" } });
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
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } }; }
  send(method, params = {}, sessionId) { const id = ++this.id;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }); }
}

const results = [];
function check(name, ok, detail = "") { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); }

async function main() {
  const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox",
    "--disable-gpu", "--disable-dev-shm-usage",
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-model-fix")], { stdio: "ignore" });
  try {
    let wsUrl = "";
    for (let i = 0; i < 180; i++) {
      try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); wsUrl = (await r.json()).webSocketDebuggerUrl; break; }
      catch { await sleep(500); }
    }
    if (!wsUrl) throw new Error("devtools did not come up");
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("ws failed")); setTimeout(() => reject(new Error("ws timeout")), 10000); });
    const cdp = new CDP(ws);
    async function evaljs(sessionId, expression) {
      const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (r?.exceptionDetails) return { error: r.exceptionDetails.exception?.description || "evaluate error" };
      return { value: r?.result?.value };
    }
    async function openPage(url, width) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("DOM.enable", {}, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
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
    async function uploadFile(sessionId, file) {
      let nodeId = 0;
      for (let i = 0; i < 60 && !nodeId; i++) {
        const { root } = await cdp.send("DOM.getDocument", {}, sessionId);
        ({ nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "input[type=file]" }, sessionId));
        if (!nodeId) await sleep(500);
      }
      if (!nodeId) throw new Error("找不到上傳 input");
      await cdp.send("DOM.setFileInputFiles", { nodeId, files: [file] }, sessionId);
    }
    async function clickButton(sessionId, text) {
      const { value } = await evaljs(sessionId, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView(); b.click(); return true; })()`);
      return value === true;
    }
    async function pageState(sessionId) {
      const { value } = await evaljs(sessionId, `({
        errors: window.__PAGE_ERRORS__ ? window.__PAGE_ERRORS__.length : -1,
        scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
        calls: window.__CALLS__ || null,
        last: window.__AI_LAST__ ? { toolId: window.__AI_LAST__.toolId, prompt: window.__AI_LAST__.prompt ?? null, hasImage: !!window.__AI_LAST__.imageBase64 } : null,
        text: document.body ? document.body.innerText : "",
      })`);
      return value;
    }
    function checkCommon(tag, st) {
      check(`${tag}：ai/run 只呼叫一次、無頁面錯誤、無水平溢出`,
        st.calls?.aiRun === 1 && st.errors === 0 && st.scrollW <= st.innerW + 1,
        `calls=${JSON.stringify(st.calls)} errors=${st.errors} scrollW=${st.scrollW} innerW=${st.innerW}`);
      check(`${tag}：公開頁面無模型名`,
        !/FLUX\.|Klein|Nemotron|NVIDIA|Qwen/.test(st.text));
    }

    for (const width of [1440, 390]) {
      // img-generate
      {
        const p = await openPage("/tools/image/img-generate", width);
        const ready = await waitFor(p.sessionId, "開始生成圖片");
        check(`img-generate ${width}：頁面就緒`, ready);
        if (ready) {
          await evaljs(p.sessionId, `(() => {
            const el = document.querySelector("textarea, input[type=text]");
            if (!el) return false;
            const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, "value").set.call(el, "a cute orange cat");
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
          })()`);
          await sleep(300);
          await clickButton(p.sessionId, "開始生成圖片");
          const done = await waitFor(p.sessionId, "ai_generated.jpg", 60000);
          const st = await pageState(p.sessionId);
          check(`img-generate ${width}：JPEG 結果顯示（.jpg 檔名）`, done, st.last ? JSON.stringify(st.last) : "no call");
          check(`img-generate ${width}：請求 toolId/prompt 正確`, st.last?.toolId === "img-generate" && String(st.last?.prompt ?? "").includes("orange cat"));
          checkCommon(`img-generate ${width}`, st);
        }
        await closePage(p);
      }
      // img-style（編輯工具代表）
      {
        const p = await openPage("/tools/image/img-style", width);
        const ready = await waitFor(p.sessionId, "上傳要轉換風格的照片");
        check(`img-style ${width}：頁面就緒`, ready);
        if (ready) {
          await uploadFile(p.sessionId, `${TEST_DIR}/scene.png`);
          await waitFor(p.sessionId, "開始 AI");
          await sleep(800);
          for (let i = 0; i < 10; i++) {
            await clickButton(p.sessionId, "開始 AI");
            await sleep(600);
            const { value } = await evaljs(p.sessionId, `window.__CALLS__ ? window.__CALLS__.aiRun : 0`);
            if (value > 0) break;
          }
          let done = false;
          for (let i = 0; i < 120 && !done; i++) {
            const { value } = await evaljs(p.sessionId, `(() => { const img = document.querySelector('[data-testid="result-image"]'); return !!(img && img.complete && img.naturalWidth > 0); })()`);
            done = value === true;
            if (!done) await sleep(500);
          }
          const st = await pageState(p.sessionId);
          check(`img-style ${width}：JPEG 結果圖顯示`, done, st.last ? JSON.stringify(st.last) : "no call");
          check(`img-style ${width}：請求帶圖片`, st.last?.toolId === "img-style" && st.last?.hasImage === true);
          checkCommon(`img-style ${width}`, st);
        }
        await closePage(p);
      }
      // img-ocr AI 模式
      {
        const p = await openPage("/tools/image/img-ocr", width);
        const ready = await waitFor(p.sessionId, "AI 模式");
        check(`img-ocr ${width}：頁面就緒`, ready);
        if (ready) {
          await uploadFile(p.sessionId, `${TEST_DIR}/scene.png`);
          await sleep(500);
          await clickButton(p.sessionId, "AI 模式");
          await sleep(500);
          const started = await clickButton(p.sessionId, "開始處理") || await clickButton(p.sessionId, "開始");
          check(`img-ocr ${width}：可啟動 AI 模式`, started);
          const done = await waitFor(p.sessionId, "ai_ocr_result.txt", 60000);
          const st = await pageState(p.sessionId);
          check(`img-ocr ${width}：AI 辨識結果檔顯示`, done, st.last ? JSON.stringify(st.last) : "no call");
          check(`img-ocr ${width}：請求帶圖片`, st.last?.toolId === "img-ocr" && st.last?.hasImage === true);
          checkCommon(`img-ocr ${width}`, st);
        }
        await closePage(p);
      }
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nCDP ai-model-fix: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
