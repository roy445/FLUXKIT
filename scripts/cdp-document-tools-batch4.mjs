// CDP verification for document-tools batch 4 (2026-12-15):
// pdf-pagenum, doc-markdown, doc-ai-copy.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on:3108
// (e.g. `DATABASE_URL=<redacted>
// Usage: node scripts/cdp-document-tools-batch4.mjs [baseUrl] [cases]
// cases: comma-separated subset (default: all). Keys: listing, pagenum,
// pagenum390, markdown, markdown390, copywrite, copywrite390.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Modes:
// - Default (mock): no Postgres in sandbox, so /api/auth/me,
// /api/features/public, /api/jobs and /api/ai/copywrite are mocked with
// the same shapes the real APIs return. Everything else is real: PDF
// page-number rendering (incl. Chinese format), Markdown HTML/PDF/MD
// conversion, preview, downloads, editable copy, copy/regenerate UI.
// - CDP_REAL_DB=1: real auth + jobs + charging against a throwaway
// Postgres. The server must be started with DATABASE_URL pointing at
// that DB plus NVIDIA_API_KEY=<redacted> and
// NVIDIA_INTEGRATE_BASE_URL=http://127.0.0.1:18081 — this script starts
// scripts/mock-nvidia.mjs on:18081 (mocked AI endpoint only) and
// registers a fresh user through the real API. Balance and job records
// are verified through the real API, including failure-does-not-charge.
// The CJK font CDN request is intercepted and served from a local copy of
// the same CDN bytes (sandbox Chromium has no egress; font is identical).
// Output PDFs are extracted with pdftotext and checked for real text.
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createMockServer } from "./mock-nvidia.mjs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3108";
const ONLY = (process.argv[3] ?? "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const REAL_DB = process.env.CDP_REAL_DB === "1";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9235;
const TEST_DIR =
  process.env.CDP_FIXTURES ??
  `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch4`;
mkdirSync(TEST_DIR, { recursive: true });
const FONT_FILE =
  process.env.CJK_FONT_FILE ??
  `${process.env.HOME}/workspace/fluxkit-cdp/NotoSansTC_400Regular.ttf`;
console.log(
  `mode=${REAL_DB ? "real-db" : "mock"} font=${existsSync(FONT_FILE) ? "local" : "MISSING"}`,
);

// ---------- 真實 fixture：4 頁 PDF ----------
const PDF_FIXTURE = `${TEST_DIR}/sample-4pages.pdf`;
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 4; i++) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawText(`Sample document page ${i}`, {
      x: 56,
      y: 760,
      size: 16,
      font,
    });
    page.drawText("Lorem ipsum dolor sit amet, consectetur adipiscing elit.", {
      x: 56,
      y: 730,
      size: 11,
      font,
    });
  }
  writeFileSync(PDF_FIXTURE, await doc.save());
}
const MD_FIXTURE = `${TEST_DIR}/sample.md`;
writeFileSync(
  MD_FIXTURE,
  "# 測試標題\n\n這是**粗體中文**段落。\n\n- 項目一\n- 項目二\n\n| 項目 | 數量 |\n| --- | --- |\n| 蘋果 | 3 |\n",
);
console.log(`fixtures in ${TEST_DIR}`);

/** 用 pdftoppm 渲染第一頁成灰階圖，數深色像素（驗證字形真的畫得出來，不是只有文字層）。 */
function pdfDarkPixels(file, region = "all") {
  try {
    const prefix = file.replace(/\.pdf$/, "") + "-render";
    execFileSync("pdftoppm", ["-gray", "-r", "80", "-f", "1", "-l", "1", file, prefix]);
    const buf = readFileSync(`${prefix}-1.pgm`);
    // PGM P5 header: magic, width, height, maxval（可能含註解行）
    let idx = 0;
    const tokens = [];
    while (tokens.length < 4) {
      while (idx < buf.length && /\s/.test(String.fromCharCode(buf[idx]))) idx++;
      if (buf[idx] === 35) {
        while (idx < buf.length && buf[idx] !== 10) idx++;
        continue;
      }
      let tok = "";
      while (idx < buf.length && !/\s/.test(String.fromCharCode(buf[idx]))) {
        tok += String.fromCharCode(buf[idx]);
        idx++;
      }
      tokens.push(tok);
    }
    idx++; // 單一空白分隔
    const w = Number(tokens[1]);
    const h = Number(tokens[2]);
    const y0 = region === "bottom" ? Math.floor(h * 0.85) : 0;
    let dark = 0;
    for (let y = y0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (buf[idx + y * w + x] < 100) dark++;
      }
    }
    return dark;
  } catch {
    return -1;
  }
}

function pdfText(file) {
  try {
    return execFileSync("pdftotext", ["-layout", file, "-"], {
      encoding: "utf-8",
    });
  } catch {
    return "";
  }
}

// ---------- mock 模式的 API 形狀 ----------
const FESTIVAL = {
  config: {
    key: "christmas",
    name: "聖誕節",
    tag: "聖誕限定",
    badgeBg: "bg-red-100",
  },
  countdown: {
    state: "active",
    label: "聖誕節",
    daysLeft: 20,
    end: "2026-12-26",
  },
  currentTheme: "christmas",
  scheduledTheme: null,
  scheduleOverrides: {},
};
const MOCKS = {
  "/api/auth/me": {
    body: {
      user: {
        id: "cdp-user",
        email: "cdp@test.local",
        name: "測試使用者",
        role: "user",
        status: "active",
        planId: null,
        planSlug: "professional",
        planName: "PRO",
        canProMode: true,
        canAdvanced: true,
        maxFileSizeMb: 500,
        maxBatch: 20,
        dailyLimit: 200,
        balance: 1000,
        planExpiresAt: null,
        birthMonth: null,
        birthDay: null,
        birthdaySetAt: null,
        isMemberDay: false,
        isBirthdayToday: false,
        isBirthdayMonth: false,
        birthdayUsesLeft: 0,
      },
    },
  },
  "/api/features/public": {
    body: {
      photoCollage: {
        enabled: true,
        basePricePoints: 12,
        perPhotoPoints: 2,
        templates: [],
      },
      photoTemplates: { enabled: true, pricePoints: 12, templates: [] },
      newToolLabel: { enabled: true, windowDays: 14 },
      pdfPageNum: { enabled: true, pricePoints: 8 },
      markdown: { enabled: true, pricePoints: 8 },
      aiCopywrite: { enabled: true, pricePoints: 10 },
      aiOutpaint: { enabled: true, pricePoints: 50 },
    },
  },
  "/api/campaigns": {
    body: {
      featuredCode: null,
      state: { isFreeTrial: false, discountPercent: 0 },
    },
  },
  "/api/festival": { body: FESTIVAL },
  "/api/schedules/active": {
    body: {
      banners: [],
      announcements: [],
      featuredCode: null,
      themeSchedule: null,
    },
  },
  "/api/tools/popular": { body: { tools: [] } },
  "/api/jobs": { body: { jobs: [] } },
  "/api/plans": { body: { plans: [] } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
};
const PRICES = { "pdf-pagenum": 8, "doc-markdown": 8, "doc-ai-copy": 10 };
const MOCK_SCRIPT = `(() => {
window.__CALLS__ = { jobsPost: {}, copywrite: 0};
window.__BLOBS__ = [];
window.__COPYWRITE_FAIL__ = false;
const realCreate = URL.createObjectURL.bind(URL);
URL.createObjectURL = (obj) => { if (obj instanceof Blob) window.__BLOBS__.push(obj); return realCreate(obj);};
const PRICES = ${JSON.stringify(PRICES)};
const REAL = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
const url = typeof input === "string"? input: (input && input.url) || "";
const method = (init.method || "GET").toUpperCase();
if (!window.__REAL_DB__) {
if (url.includes("/api/ai/copywrite") && method === "POST") {
window.__CALLS__.copywrite++;
if (window.__COPYWRITE_FAIL__) {
return new Response(JSON.stringify({ error: "AI 服務異常（500），請稍後再試（沒有扣點）"}), { status: 502, headers: { "Content-Type": "application/json"}});
}
let topic = "";
try { topic = JSON.parse(init.body || "{}").topic || "";} catch {}
return new Response(JSON.stringify({ ok: true, jobId: "cdp-copy-job", text: "全新登場！用心做好每一個細節，現在就來體驗。#" + topic, creditsCharged: 10, balance: 990}), { status: 200, headers: { "Content-Type": "application/json"}});
}
if (url.includes("/api/jobs") && method === "POST") {
let toolId = "";
try {
const body = JSON.parse(init.body || "{}");
toolId = body.toolId;
window.__CALLS__.jobsPost[toolId] = (window.__CALLS__.jobsPost[toolId] || 0) + 1;
} catch {}
return new Response(JSON.stringify({ job: { id: "cdp-test-job"}, creditsCharged: PRICES[toolId]?? 10}), { status: 200, headers: { "Content-Type": "application/json"}});
}
if (url.includes("/api/jobs") && method === "PATCH") {
return new Response(JSON.stringify({ ok: true}), { status: 200, headers: { "Content-Type": "application/json"}});
}
const mocks = window.__FLUXKIT_MOCKS__ || {};
for (const prefix of Object.keys(mocks)) {
if (url.includes(prefix)) {
const m = mocks[prefix];
return new Response(JSON.stringify(m.body), { status: m.status?? 200, headers: { "Content-Type": "application/json"}});
}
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
        m.error
          ? reject(new Error(JSON.stringify(m.error)))
          : resolve(m.result);
      } else if (m.method && onEvent) {
        onEvent(m.method, m.params, m.sessionId).catch(() => {});
      }
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(
        JSON.stringify({
          id,
          method,
          params,
          ...(sessionId ? { sessionId } : {}),
        }),
      );
    });
  }
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

// ---------- 真實 DB 模式：mock AI + 註冊真實使用者 ----------
let mockAi = null;
let authCookie = "";
let apiFetch = null;
if (REAL_DB) {
  mockAi = createMockServer().server;
  await new Promise((resolve) => mockAi.listen(18081, "127.0.0.1", resolve));
  console.log("mock AI on http://127.0.0.1:18081");
  const email = `cdp-batch4-${Date.now()}@test.local`;
  const res = await fetch(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({
      name: "CDP 測試",
      email,
      password: "cdp-test-password-1",
    }),
  });
  const setCookie = res.headers.get("set-cookie") ?? "";
  authCookie = setCookie.split(";")[0];
  console.log(
    `register ${email}: status=${res.status} cookie=${authCookie ? "yes" : "NO"}`,
  );
  if (!res.ok || !authCookie) throw new Error("real-db register failed");
  if (process.env.CDP_DATABASE_URL) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.CDP_DATABASE_URL });
    await pool.query(
      "UPDATE credit_wallets SET balance = 1000 WHERE user_id = (SELECT id FROM users WHERE email = $1)",
      [email],
    );
    await pool.end();
    console.log("topped up test user balance to 1000 (test harness only)");
  }
  apiFetch = async (path, init = {}) => {
    const r = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), Cookie: authCookie, Origin: BASE },
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
}

async function main() {
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--user-data-dir=" +
        (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch4"),
    ],
    { stdio: "ignore" },
  );
  try {
    let wsUrl = "";
    for (let i = 0; i < 180; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
        wsUrl = (await r.json()).webSocketDebuggerUrl;
        break;
      } catch {
        await sleep(500);
      }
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
      if (request.url.includes("noto-sans-tc") && existsSync(FONT_FILE)) {
        const buf = readFileSync(FONT_FILE);
        await cdp
          .send(
            "Fetch.fulfillRequest",
            {
              requestId,
              responseCode: 200,
              responseHeaders: [
                { name: "Content-Type", value: "font/ttf" },
                { name: "Access-Control-Allow-Origin", value: "*" },
                { name: "Content-Length", value: String(buf.length) },
              ],
              body: buf.toString("base64"),
            },
            sessionId,
          )
          .catch(() => {});
        return;
      }
      await cdp
        .send("Fetch.continueRequest", { requestId }, sessionId)
        .catch(() => {});
    });

    async function evaljs(sessionId, expression) {
      const r = await cdp.send(
        "Runtime.evaluate",
        { expression, returnByValue: true, awaitPromise: true },
        sessionId,
      );
      if (r?.exceptionDetails)
        return {
          error:
            r.exceptionDetails.exception?.description ||
            r.exceptionDetails.text ||
            "evaluate error",
        };
      return { value: r?.result?.value };
    }
    async function openPage(url, width, height = 1000) {
      const { targetId } = await cdp.send("Target.createTarget", {
        url: "about:blank",
      });
      const { sessionId } = await cdp.send("Target.attachToTarget", {
        targetId,
        flatten: true,
      });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("DOM.enable", {}, sessionId);
      await cdp.send("Network.enable", {}, sessionId);
      await cdp.send(
        "Fetch.enable",
        { patterns: [{ urlPattern: "*noto-sans-tc*" }] },
        sessionId,
      );
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width, height, deviceScaleFactor: 1, mobile: width < 500 },
        sessionId,
      );
      if (REAL_DB && authCookie) {
        const [name, ...rest] = authCookie.split("=");
        await cdp.send(
          "Network.setCookie",
          {
            name,
            value: rest.join("="),
            url: BASE,
            path: "/",
          },
          sessionId,
        );
      }
      await cdp.send(
        "Page.addScriptToEvaluateOnNewDocument",
        {
          source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(MOCKS)}; window.__REAL_DB__ = ${REAL_DB}; window.__PAGE_ERRORS__ = []; window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message)));`,
        },
        sessionId,
      );
      await cdp.send(
        "Page.addScriptToEvaluateOnNewDocument",
        { source: MOCK_SCRIPT },
        sessionId,
      );
      await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
      return { targetId, sessionId };
    }
    const closePage = (p) =>
      cdp.send("Target.closeTarget", { targetId: p.targetId }).catch(() => {});
    async function waitFor(sessionId, text, timeoutMs = 30000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(
          sessionId,
          `document.body? document.body.innerText.includes(${JSON.stringify(text)}): false`,
        );
        if (value) return true;
        await sleep(400);
      }
      return false;
    }
    async function uploadFile(sessionId, selector, file) {
      const { root } = await cdp.send("DOM.getDocument", {}, sessionId);
      const { nodeId } = await cdp.send(
        "DOM.querySelector",
        { nodeId: root.nodeId, selector },
        sessionId,
      );
      if (!nodeId) throw new Error(`找不到上傳 input: ${selector}`);
      await cdp.send(
        "DOM.setFileInputFiles",
        { nodeId, files: [file] },
        sessionId,
      );
    }
    async function clickButton(sessionId, text) {
      const { value } = await evaljs(
        sessionId,
        `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(${JSON.stringify(text)}) &&!x.disabled); if (!b) return false; b.scrollIntoView(); b.click(); return true;})()`,
      );
      return value === true;
    }
    async function setValue(sessionId, selector, value) {
      const { value: ok } = await evaljs(
        sessionId,
        `(() => {
const el = document.querySelector(${JSON.stringify(selector)});
if (!el) return false;
const proto = el.tagName === "TEXTAREA"? window.HTMLTextAreaElement.prototype: window.HTMLInputElement.prototype;
Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
el.dispatchEvent(new Event("input", { bubbles: true}));
el.dispatchEvent(new Event("change", { bubbles: true}));
return true;
})()`,
      );
      return ok === true;
    }
    async function pageState(sessionId) {
      const { value } = await evaljs(
        sessionId,
        `({
errors: window.__PAGE_ERRORS__? window.__PAGE_ERRORS__.length: -1,
scrollW: document.documentElement.scrollWidth,
innerW: window.innerWidth,
calls: window.__CALLS__ || null,
text: document.body? document.body.innerText: "",
})`,
      );
      return value;
    }
    /** 取頁面捕捉到的最後一個 Blob，存檔並回傳路徑（type 過濾可選）。 */
    async function saveLastBlob(
      sessionId,
      outName,
      typeIncludes = "",
      timeoutMs = 60000,
    ) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(
          sessionId,
          `(async () => {
const blobs = (window.__BLOBS__ || []).filter((b) => b.type.includes(${JSON.stringify(typeIncludes)}));
const blob = blobs[blobs.length - 1];
if (!blob) return null;
const buf = new Uint8Array(await blob.arrayBuffer());
let bin = "";
for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
return { type: blob.type, size: blob.size, b64: btoa(bin)};
})()`,
        );
        if (value) {
          const out = `${TEST_DIR}/${outName}`;
          writeFileSync(out, Buffer.from(value.b64, "base64"));
          return { path: out, ...value };
        }
        await sleep(500);
      }
      return null;
    }
    async function balanceNow() {
      const { body } = await apiFetch("/api/auth/me");
      return body?.user?.balance;
    }

    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "PDF 加頁碼", 60000);
      const st = await pageState(p.sessionId);
      check(
        "/tools：列出三個新工具",
        ready &&
          ["Markdown 轉換", "AI 文案產生"].every((t) => st.text.includes(t)),
      );
      check(
        "/tools：總數顯示 87 個工具",
        st.text.includes("87 個真實處理工具") || st.text.includes("共 87 個"),
        st.text.match(/共 \d+ 個/)?.[0] ?? "",
      );
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- pagenum ----
    async function runPagenum(width, key) {
      const p = await openPage("/tools/pdf/pdf-pagenum", width);
      await waitFor(p.sessionId, "上傳 PDF", 60000);
      await uploadFile(p.sessionId, "input[type=file]", PDF_FIXTURE);
      const ready = await waitFor(p.sessionId, "共 4 頁");
      const { value: preview } = await evaljs(
        p.sessionId,
        `document.querySelector('[data-testid="pagenum-preview"]')?.textContent?? ""`,
      );
      check(
        `pagenum${key}：上傳 4 頁 PDF、預覽顯示「第 1 頁」`,
        ready && preview === "第 1 頁",
        `preview=${preview}`,
      );
      const balanceBefore = REAL_DB ? await balanceNow() : null;
      const clicked = await clickButton(p.sessionId, "加上頁碼");
      const done = await waitFor(p.sessionId, "頁碼加好了", 90000);
      await clickButton(p.sessionId, "下載");
      const blob = await saveLastBlob(
        p.sessionId,
        `pagenum${key}-zh.pdf`,
        "application/pdf",
      );
      const text = blob ? pdfText(blob.path).replace(/\s+/g, "") : "";
      check(
        `pagenum${key}：中文格式頁碼真的印上（pdftotext 有第 1–4 頁）`,
        clicked &&
          done &&
          ["第1頁", "第2頁", "第3頁", "第4頁"].every((s) =>
            text.includes(s),
          ),
        blob
          ? `bytes=${blob.size} text=${JSON.stringify(text.replace(/\s+/g, " ").slice(0, 160))}`
          : "no blob",
      );
      const darkBottom = blob ? pdfDarkPixels(blob.path, "bottom") : -1;
      check(
        `pagenum${key}：頁碼字形真的畫在頁面底部（深色像素 > 30）`,
        darkBottom > 30,
        `dark=${darkBottom}`,
      );
      let st = await pageState(p.sessionId);
      check(
        `pagenum${key}：無溢出、無頁面錯誤`,
        st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`,
      );
      if (REAL_DB) {
        const after = await balanceNow();
        check(
          `pagenum${key}：真實扣點 8（餘額 ${balanceBefore} → ${after}）`,
          after === balanceBefore - 8,
        );
      } else {
        check(
          `pagenum${key}：jobs POST pdf-pagenum ×1`,
          st.calls?.jobsPost?.["pdf-pagenum"] === 1,
          JSON.stringify(st.calls),
        );
      }
      // 跳過首頁 + X / 總頁數 + 上方靠右
      if (!key) {
        await clickButton(p.sessionId, "X / 總頁數");
        await clickButton(p.sessionId, "上方靠右");
        await evaljs(
          p.sessionId,
          `(() => { const c = document.querySelector('input[type="checkbox"]'); if (c &&!c.checked) c.click(); return true;})()`,
        );
        await sleep(300);
        const { value: preview2 } = await evaljs(
          p.sessionId,
          `document.querySelector('[data-testid="pagenum-preview"]')?.textContent?? ""`,
        );
        check(
          "pagenum：跳過首頁後預覽第二頁「2 / 4」",
          preview2 === "2 / 4",
          `preview=${preview2}`,
        );
        await clickButton(p.sessionId, "加上頁碼");
        await waitFor(p.sessionId, "頁碼加好了", 90000);
        await sleep(600);
        await clickButton(p.sessionId, "下載");
        const blob2 = await saveLastBlob(
          p.sessionId,
          "pagenum-skip-total.pdf",
          "application/pdf",
        );
        const text2 = blob2 ? pdfText(blob2.path).replace(/\s+/g, "") : "";
        check(
          "pagenum：跳過首頁輸出有 2/4、3/4、4/4 且沒有 1/4",
          ["2/4", "3/4", "4/4"].every((s) => text2.includes(s)) &&
            !text2.includes("1/4"),
          JSON.stringify(text2.replace(/\s+/g, " ").slice(0, 200)),
        );
        st = await pageState(p.sessionId);
        if (!REAL_DB) {
          check(
            "pagenum：第二次 jobs POST（共 ×2）",
            st.calls?.jobsPost?.["pdf-pagenum"] === 2,
            JSON.stringify(st.calls),
          );
        }
      }
      await closePage(p);
    }
    if (wanted("pagenum")) await runPagenum(1440, "");
    if (wanted("pagenum390")) await runPagenum(390, "390");

    // ---- markdown ----
    async function runMarkdown(width, key) {
      const p = await openPage("/tools/document/doc-markdown", width);
      await waitFor(p.sessionId, "Markdown 內容", 60000);
      const md =
        "# 測試標題\n\n這是**粗體中文**段落，支援中文排版。\n\n## 清單\n\n- 項目一\n- 項目二\n\n> 引言一句。\n\n| 項目 | 數量 |\n| --- | --- |\n| 蘋果 | 3 |\n\n<script>alert(1)</script>\n";
      await setValue(p.sessionId, '[data-testid="markdown-input"]', md);
      await sleep(600);
      const { value: preview } = await evaljs(
        p.sessionId,
        `(() => {
const el = document.querySelector('[data-testid="markdown-preview"]');
return el? { html: el.innerHTML, text: el.innerText}: null;
})()`,
      );
      check(
        `markdown${key}：即時預覽渲染標題/粗體/表格且 script 被清理`,
        !!preview &&
          preview.html.includes("<h1>") &&
          preview.text.includes("測試標題") &&
          preview.text.includes("粗體中文") &&
          !preview.html.includes("<script"),
        preview
          ? preview.text.replace(/\s+/g, " ").slice(0, 120)
          : "no preview",
      );
      // MD → HTML 下載
      await clickButton(p.sessionId, "下載 HTML");
      const htmlBlob = await saveLastBlob(
        p.sessionId,
        `markdown${key}.html`,
        "text/html",
      );
      const htmlText = htmlBlob ? readFileSync(htmlBlob.path, "utf-8") : "";
      check(
        `markdown${key}：HTML 下載是完整文件（含標題/表格、無 script）`,
        htmlText.startsWith("<!DOCTYPE html>") &&
          htmlText.includes("<h1>測試標題</h1>") &&
          htmlText.includes("<td>蘋果</td>") &&
          !htmlText.includes("<script"),
        htmlBlob ? `bytes=${htmlBlob.size}` : "no blob",
      );
      // MD → PDF 下載（中文）
      await clickButton(p.sessionId, "Markdown → PDF");
      await sleep(400);
      await clickButton(p.sessionId, "下載 PDF");
      const pdfBlob = await saveLastBlob(
        p.sessionId,
        `markdown${key}.pdf`,
        "application/pdf",
        90000,
      );
      const pdfT = pdfBlob ? pdfText(pdfBlob.path) : "";
      check(
        `markdown${key}：PDF 中文真的排版（pdftotext 有標題/粗體/表格/清單）`,
        ["測試標題", "粗體中文", "項目一", "蘋果"].every((s) =>
          pdfT.includes(s),
        ),
        pdfBlob
          ? `bytes=${pdfBlob.size} text=${JSON.stringify(pdfT.replace(/\s+/g, " ").slice(0, 200))}`
          : "no blob",
      );
      const darkMd = pdfBlob ? pdfDarkPixels(pdfBlob.path) : -1;
      check(
        `markdown${key}：PDF 中文字形真的畫得出來（深色像素 > 500）`,
        darkMd > 500,
        `dark=${darkMd}`,
      );
      // HTML → MD
      await clickButton(p.sessionId, "HTML → Markdown");
      await sleep(300);
      await setValue(
        p.sessionId,
        '[data-testid="markdown-input"]',
        "<h1>網頁標題</h1><p>這是<strong>粗體</strong>內文。</p><ul><li>甲</li><li>乙</li></ul>",
      );
      await sleep(600);
      const { value: mdPreview } = await evaljs(
        p.sessionId,
        `document.querySelector('[data-testid="markdown-preview"]')?.innerText?? ""`,
      );
      check(
        `markdown${key}：HTML → Markdown 預覽正確`,
        mdPreview.includes("# 網頁標題") && mdPreview.includes("**粗體**"),
        mdPreview.replace(/\s+/g, " ").slice(0, 120),
      );
      await clickButton(p.sessionId, "下載 Markdown");
      const mdBlob = await saveLastBlob(
        p.sessionId,
        `markdown${key}.md`,
        "text/markdown",
      );
      const mdText = mdBlob ? readFileSync(mdBlob.path, "utf-8") : "";
      check(
        `markdown${key}：Markdown 下載內容正確`,
        mdText.includes("# 網頁標題") && /- +甲/.test(mdText),
        mdBlob ? `bytes=${mdBlob.size}` : "no blob",
      );
      const st = await pageState(p.sessionId);
      check(
        `markdown${key}：無溢出、無頁面錯誤`,
        st.scrollW <= st.innerW + 1 && st.errors === 0,
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`,
      );
      if (!REAL_DB) {
        check(
          `markdown${key}：jobs POST doc-markdown ×3（三種下載各一）`,
          st.calls?.jobsPost?.["doc-markdown"] === 3,
          JSON.stringify(st.calls),
        );
      }
      await closePage(p);
    }
    if (wanted("markdown")) await runMarkdown(1440, "");
    if (wanted("markdown390")) await runMarkdown(390, "390");

    // ---- copywrite ----
    async function runCopywrite(width, key) {
      const p = await openPage("/tools/document/doc-ai-copy", width);
      await waitFor(p.sessionId, "文案主題", 60000);
      await cdp
        .send("Browser.grantPermissions", {
          origin: BASE,
          permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
        })
        .catch(() => {});
      // 等登入狀態載入（價格列顯示餘額）再生成，避免 pricing.me 尚未就緒
      await waitFor(p.sessionId, "目前餘額", 30000);
      await setValue(
        p.sessionId,
        '[data-testid="copywrite-topic"]',
        "新開的咖啡店",
      );
      await clickButton(p.sessionId, "社群貼文");
      const balanceBefore = REAL_DB ? await balanceNow() : null;
      const clicked = await clickButton(p.sessionId, "產生文案");
      // 輪詢結果文字框（真實 DB 模式首呼叫可能較慢）
      let result1 = "";
      let done = false;
      for (let i = 0; i < 150 && !done; i++) {
        const { value } = await evaljs(
          p.sessionId,
          `document.querySelector('[data-testid="copywrite-result"]')?.value ?? ""`,
        );
        result1 = value ?? "";
        done = result1.length > 0;
        if (!done) await sleep(800);
      }
      if (!done) {
        const st0 = await pageState(p.sessionId);
        console.log(`copywrite${key} debug page text:`, st0.text.replace(/\s+/g, " ").slice(0, 400));
      }
      check(
        `copywrite${key}：生成文案含主題、可編輯`,
        clicked && done && result1.includes("新開的咖啡店"),
        result1.slice(0, 100),
      );
      if (REAL_DB) {
        const after = await balanceNow();
        check(
          `copywrite${key}：真實扣點 10（餘額 ${balanceBefore} → ${after}）`,
          after === balanceBefore - 10,
        );
        const { body } = await apiFetch("/api/jobs");
        const jobs = (body.jobs ?? []).filter(
          (j) => j.toolId === "doc-ai-copy",
        );
        check(
          `copywrite${key}：真實任務紀錄 completed`,
          jobs.length >= 1 && jobs[0].status === "completed",
          JSON.stringify(jobs.map((j) => j.status)),
        );
      }
      // 編輯 + 複製
      await setValue(
        p.sessionId,
        '[data-testid="copywrite-result"]',
        result1 + "（已編輯）",
      );
      await clickButton(p.sessionId, "複製文案");
      await sleep(600);
      const copied = await waitFor(p.sessionId, "已複製", 5000);
      check(`copywrite${key}：編輯後複製成功`, copied);
      // 重新生成
      await clickButton(p.sessionId, "重新生成");
      await sleep(2500);
      const { value: result2 } = await evaljs(
        p.sessionId,
        `document.querySelector('[data-testid="copywrite-result"]')?.value?? ""`,
      );
      check(
        `copywrite${key}：重新生成回傳新文案（編輯標記消失）`,
        result2.includes("新開的咖啡店") && !result2.includes("已編輯"),
        result2.slice(0, 100),
      );
      // 失敗不扣點
      const balanceMid = REAL_DB ? await balanceNow() : null;
      if (REAL_DB) {
        await fetch("http://127.0.0.1:18081/__mock__/fail500", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: "/v1/chat/completions", count: 1 }),
        });
      } else {
        await evaljs(p.sessionId, `window.__COPYWRITE_FAIL__ = true; true`);
      }
      await clickButton(p.sessionId, "重新生成");
      const failed = await waitFor(p.sessionId, "沒有扣點", 90000);
      const { value: result3 } = await evaljs(
        p.sessionId,
        `document.querySelector('[data-testid="copywrite-result"]')?.value?? ""`,
      );
      check(
        `copywrite${key}：AI 失敗顯示白話錯誤、舊結果保留`,
        failed && result3 === result2,
      );
      if (REAL_DB) {
        const afterFail = await balanceNow();
        check(
          `copywrite${key}：失敗不扣點（餘額 ${balanceMid} → ${afterFail}）`,
          afterFail === balanceMid,
        );
        const { body } = await apiFetch("/api/jobs");
        const jobs = (body.jobs ?? []).filter(
          (j) => j.toolId === "doc-ai-copy",
        );
        check(
          `copywrite${key}：失敗任務不是 completed（退款路徑）`,
          jobs.length >= 1 && jobs[0].status === "failed",
          JSON.stringify(jobs.map((j) => j.status)),
        );
      }
      const st = await pageState(p.sessionId);
      check(
        `copywrite${key}：無溢出、無頁面錯誤、明講 AI 傳送`,
        st.scrollW <= st.innerW + 1 &&
          st.errors === 0 &&
          st.text.includes("傳送至 AI 服務"),
        `scrollW=${st.scrollW} innerW=${st.innerW} errors=${st.errors}`,
      );
      await closePage(p);
    }
    if (wanted("copywrite")) await runCopywrite(1440, "");
    if (wanted("copywrite390")) await runCopywrite(390, "390");

    const failed = results.filter((r) => !r.ok);
    console.log(
      `\nCDP batch4 (${REAL_DB ? "real-db" : "mock"}): ${results.length - failed.length}/${results.length} passed`,
    );
    if (failed.length) process.exitCode = 1;
  } finally {
    chrome.kill();
    if (mockAi) mockAi.close();
  }
}

await main();
