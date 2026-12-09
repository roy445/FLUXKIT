// CDP verification for the compareBeforeAfter opt-in flag (2026-12-09):
// BeforeAfter used to show for EVERY image tool (blanket `category === "image"`
// rule). Now only the 8 opted-in tools get it. Drives the cached headless
// Chromium over CDP with Node's built-in WebSocket — no external deps.
// Expects the production server already running on :3104
// (e.g. `DATABASE_URL=<redacted> node_modules/.bin/next start -p 3104`).
// Usage: node scripts/cdp-compare-flag.mjs [baseUrl]
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked (same shapes the real APIs return); the live
// end-to-end with a real account + real charge still needs Wei on the live
// site. Test photos are generated locally (solid colours).
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const BASE = process.argv[2] ?? "http://127.0.0.1:3104";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9228;
const TEST_DIR = "/tmp/compare-flag-test";

// ---------- 生成測試照片（純色 PNG） ----------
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
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function solidPng(r, g, b, w = 200, h = 150) {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (1 + w * 3) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}
mkdirSync(TEST_DIR, { recursive: true });
const TEST_FILES = [];
for (let i = 0; i < 4; i++) {
  const p = `${TEST_DIR}/photo-${i + 1}.png`;
  writeFileSync(p, solidPng((i * 67) % 256, (i * 131 + 40) % 256, (i * 197 + 90) % 256));
  TEST_FILES.push(p);
}

const FESTIVAL_CHRISTMAS = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 20, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {},
};
const MOCKS = {
  "/api/auth/me": { body: { user: { id: "cdp-user", email: "cdp@test.local", name: "測試使用者", role: "user", status: "active", planId: null, planSlug: "professional", planName: "PRO", canProMode: true, canAdvanced: true, maxFileSizeMb: 500, maxBatch: 20, dailyLimit: 200, balance: 1000, planExpiresAt: null, birthMonth: null, birthDay: null, birthdaySetAt: null, isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0 } } },
  "/api/features/public": { body: {
    photoCollage: { enabled: true, basePricePoints: 12, perPhotoPoints: 2, templates: [] },
    photoTemplates: { enabled: true, pricePoints: 12, templates: [] },
  } },
  "/api/campaigns": { body: { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } } },
  "/api/festival": { body: FESTIVAL_CHRISTMAS },
  "/api/schedules/active": { body: { banners: [], announcements: [], featuredCode: null, themeSchedule: null } },
  "/api/tools/popular": { body: { tools: [] } },
  "/api/jobs": { body: { jobs: [] } },
  "/api/plans": { body: { plans: [] } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
};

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
    "--disable-gpu", "--user-data-dir=/tmp/fluxkit-cdp-compare-flag",
  ], { stdio: "ignore" });
  try {
    let wsUrl = "";
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
        wsUrl = (await r.json()).webSocketDebuggerUrl;
        break;
      } catch { await sleep(250); }
    }
    if (!wsUrl) throw new Error("devtools did not come up");
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error("devtools websocket failed to open"));
      setTimeout(() => reject(new Error("devtools websocket open timed out")), 10000);
    });
    const cdp = new CDP(ws);

    async function evaljs(sessionId, expression) {
      const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (r?.exceptionDetails) return { error: r.exceptionDetails.text || "evaluate error" };
      return { value: r?.result?.value };
    }
    async function openPage(url, width, height) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("DOM.enable", {}, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(MOCKS)}; window.__PAGE_ERRORS__ = []; window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message)));`,
      }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(() => { const REAL = window.fetch.bind(window); window.fetch = async (input, init = {}) => { const url = typeof input === "string" ? input : (input && input.url) || ""; const method = (init.method || "GET").toUpperCase(); if (url.includes("/api/jobs") && method === "POST") { return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 0 }), { status: 200, headers: { "Content-Type": "application/json" } }); } if (url.includes("/api/jobs") && method === "PATCH") { return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }); } const mocks = window.__FLUXKIT_MOCKS__ || {}; for (const prefix of Object.keys(mocks)) { if (url.includes(prefix)) { const m = mocks[prefix]; return new Response(JSON.stringify(m.body), { status: m.status ?? 200, headers: { "Content-Type": "application/json" } }); } } return REAL(input, init); }; })();`,
      }, sessionId);
      await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
      return { targetId, sessionId };
    }
    async function closePage({ targetId }) {
      await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    }
    async function waitFor(sessionId, text, timeoutMs = 20000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(text)}) : false`);
        if (value) return true;
        await sleep(400);
      }
      return false;
    }
    async function uploadFiles(sessionId, files) {
      const { root } = await cdp.send("DOM.getDocument", {}, sessionId);
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "input[type=file]" }, sessionId);
      if (!nodeId) throw new Error("找不到上傳 input");
      await cdp.send("DOM.setFileInputFiles", { nodeId, files }, sessionId);
    }
    async function clickButton(sessionId, text) {
      const { value } = await evaljs(sessionId, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.click(); return true; })()`);
      return value === true;
    }
    // BeforeAfter 狀態：slider 個數、aria 值、原圖／處理後標籤。
    async function compareState(sessionId) {
      const { value } = await evaljs(sessionId, `(() => { const sliders = [...document.querySelectorAll('[role="slider"]')]; const txt = document.body.innerText; return { count: sliders.length, now: sliders.length ? Number(sliders[0].getAttribute("aria-valuenow")) : null, hasBeforeLabel: txt.includes("原圖"), hasAfterLabel: txt.includes("處理後") || txt.includes("修復後") || txt.includes("套版後") || txt.includes("拼貼後") }; })()`);
      return value;
    }
    // 滑桿真的能動：聚焦後按右鍵，aria-valuenow 應變大（等一個 tick 讓 React 重渲染）。
    async function sliderWorks(sessionId) {
      const { value } = await evaljs(sessionId, `(async () => { const s = document.querySelector('[role="slider"]'); if (!s) return { ok: false, why: "NO_SLIDER" }; const before = Number(s.getAttribute("aria-valuenow")); s.focus(); s.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); await new Promise((r) => setTimeout(r, 400)); const after = Number(s.getAttribute("aria-valuenow")); return { ok: after > before, before, after }; })()`);
      return value;
    }
    async function pageErrors(sessionId) {
      const { value } = await evaljs(sessionId, `window.__PAGE_ERRORS__.length`);
      return value;
    }

    // ---- 1. img-convert 1440：格式轉換完成後沒有滑桿 ----
    {
      const p = await openPage("/tools/image/img-convert", 1440, 900);
      const ready = await waitFor(p.sessionId, "開始處理");
      check("img-convert 1440：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 1));
      const started = await clickButton(p.sessionId, "開始處理");
      const done = await waitFor(p.sessionId, "處理完成", 30000);
      check("img-convert：上傳 1 張、處理完成", started === true && done);
      const st = await compareState(p.sessionId);
      check("img-convert：完成後沒有 BeforeAfter 滑桿", st.count === 0, JSON.stringify(st));
      const { value: hasDl } = await evaljs(p.sessionId, `document.body.innerText.includes("下載")`);
      check("img-convert：仍有下載按鈕", hasDl === true);
      const errors = await pageErrors(p.sessionId);
      check("img-convert 1440：無頁面錯誤", errors === 0, `errors=${errors}`);
      await closePage(p);
    }

    // ---- 2. img-upscale 1440：升頻完成後滑桿出現且能拖動 ----
    {
      const p = await openPage("/tools/image/img-upscale", 1440, 900);
      const ready = await waitFor(p.sessionId, "開始處理");
      check("img-upscale 1440：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 1));
      const started = await clickButton(p.sessionId, "開始處理");
      const done = await waitFor(p.sessionId, "處理完成", 60000);
      check("img-upscale：上傳 1 張、處理完成", started === true && done);
      const st = await compareState(p.sessionId);
      check("img-upscale：完成後出現 BeforeAfter 滑桿（原圖／處理後）", st.count >= 1 && st.hasBeforeLabel && st.hasAfterLabel, JSON.stringify(st));
      const works = await sliderWorks(p.sessionId);
      check("img-upscale：滑桿鍵盤右鍵可移動", works.ok === true, JSON.stringify(works));
      const errors = await pageErrors(p.sessionId);
      check("img-upscale 1440：無頁面錯誤", errors === 0, `errors=${errors}`);
      await closePage(p);
    }

    // ---- 3. img-template 1440：套版匯出後沒有滑桿 ----
    {
      const p = await openPage("/tools/image/img-template", 1440, 900);
      const ready = await waitFor(p.sessionId, "上傳照片");
      check("img-template 1440：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 1));
      await sleep(1200);
      const exported = await clickButton(p.sessionId, "匯出 PNG");
      const done = await waitFor(p.sessionId, "套版已匯出", 30000);
      check("img-template：上傳 1 張、匯出完成", exported === true && done);
      const st = await compareState(p.sessionId);
      check("img-template：匯出後沒有 BeforeAfter 滑桿", st.count === 0, JSON.stringify(st));
      const { value: hasDl } = await evaljs(p.sessionId, `document.body.innerText.includes("下載成品")`);
      check("img-template：仍有下載成品按鈕", hasDl === true);
      const errors = await pageErrors(p.sessionId);
      check("img-template 1440：無頁面錯誤", errors === 0, `errors=${errors}`);
      await closePage(p);
    }

    // ---- 4. img-collage-monthly 1440：拼貼匯出後沒有滑桿 ----
    {
      const p = await openPage("/tools/image/img-collage-monthly", 1440, 900);
      const ready = await waitFor(p.sessionId, "上傳照片");
      check("img-collage-monthly 1440：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 4));
      const priced = await waitFor(p.sessionId, "已選 4 張，共 18 點");
      check("img-collage-monthly：上傳 4 張、價錢 18 點", priced);
      const exported = await clickButton(p.sessionId, "匯出 PNG");
      const done = await waitFor(p.sessionId, "拼貼已匯出", 30000);
      check("img-collage-monthly：匯出完成", exported === true && done);
      const st = await compareState(p.sessionId);
      check("img-collage-monthly：匯出後沒有 BeforeAfter 滑桿（不再拿第一張原圖比對）", st.count === 0, JSON.stringify(st));
      const { value: hasDl } = await evaljs(p.sessionId, `document.body.innerText.includes("下載成品")`);
      check("img-collage-monthly：仍有下載成品按鈕", hasDl === true);
      const errors = await pageErrors(p.sessionId);
      check("img-collage-monthly 1440：無頁面錯誤", errors === 0, `errors=${errors}`);
      await closePage(p);
    }

    // ---- 5. img-repair 1440：畫筆圈選 → 修復完成後滑桿出現且能動 ----
    {
      const p = await openPage("/tools/image/img-repair", 1440, 900);
      const ready = await waitFor(p.sessionId, "上傳欲修復的圖片");
      check("img-repair 1440：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 1));
      const selReady = await waitFor(p.sessionId, "確認選取", 20000);
      check("img-repair：上傳後進入選取步驟", selReady);
      // 真實滑鼠事件在遮罩畫布上畫一筆（合成 PointerEvent 的 setPointerCapture
      // 會失敗，改用 CDP Input.dispatchMouseEvent 走真實輸入管線）。
      await evaljs(p.sessionId, `(() => { const c = document.querySelector("canvas.cursor-crosshair"); if (c) c.scrollIntoView({ block: "center" }); return !!c; })()`);
      await sleep(600);
      const { value: rect } = await evaljs(p.sessionId, `(() => { const c = document.querySelector("canvas.cursor-crosshair"); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
      let painted = false;
      if (rect) {
        const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: cx - 40, y: cy - 20, button: "left", clickCount: 1 }, p.sessionId);
        for (let i = 1; i <= 8; i++) {
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cx - 40 + i * 10, y: cy - 20 + i * 3, button: "left" }, p.sessionId);
          await sleep(40);
        }
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: cx + 40, y: cy + 4, button: "left", clickCount: 1 }, p.sessionId);
        await sleep(800);
        const { value: confirmEnabled } = await evaljs(p.sessionId, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("確認選取")); return b ? !b.disabled : "NO_BTN"; })()`);
        painted = confirmEnabled === true;
      }
      check("img-repair：畫筆圈選後確認按鈕可用", painted, JSON.stringify(rect));
      const confirmed = await clickButton(p.sessionId, "確認選取，開始修復");
      const done = await waitFor(p.sessionId, "修復完成", 60000);
      check("img-repair：確認後修復完成", confirmed === true && done);
      const st = await compareState(p.sessionId);
      check("img-repair：完成後出現 BeforeAfter 滑桿（原圖／修復後）", st.count >= 1 && st.hasBeforeLabel && st.hasAfterLabel, JSON.stringify(st));
      const works = await sliderWorks(p.sessionId);
      check("img-repair：滑桿鍵盤右鍵可移動", works.ok === true, JSON.stringify(works));
      const errors = await pageErrors(p.sessionId);
      check("img-repair 1440：無頁面錯誤", errors === 0, `errors=${errors}`);
      await closePage(p);
    }

    // ---- 6. img-convert 390：手機也沒有滑桿、無水平溢出 ----
    {
      const p = await openPage("/tools/image/img-convert", 390, 844);
      const ready = await waitFor(p.sessionId, "開始處理");
      check("img-convert 390：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 1));
      const started = await clickButton(p.sessionId, "開始處理");
      const done = await waitFor(p.sessionId, "處理完成", 30000);
      check("img-convert 390：處理完成", started === true && done);
      const st = await compareState(p.sessionId);
      check("img-convert 390：完成後沒有 BeforeAfter 滑桿", st.count === 0, JSON.stringify(st));
      const { value: overflow } = await evaljs(p.sessionId, `document.documentElement.scrollWidth <= 390`);
      check("img-convert 390：無水平溢出", overflow === true);
      await closePage(p);
    }
  } finally {
    chrome.kill("SIGTERM");
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nCDP compare-flag: ${results.length - failed.length}/${results.length} 通過`);
  if (failed.length) {
    console.log("失敗項目：");
    for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
    process.exit(1);
  }
}

main().catch((e) => { console.error("CDP 腳本錯誤：", e); process.exit(1); });
