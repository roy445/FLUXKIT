// CDP verification for pdf-tools batch 8 (2026-12-15):
// pdf-table, pdf-searchable.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps.
// Expects the production server already running on :3111
// (e.g. `DATABASE_URL=postgres://dummy:dummy@127.0.0.1:5432/dummy npx next start -p 3111`).
// Usage: node scripts/cdp-pdf-tools-batch8.mjs [baseUrl] [cases]
//   cases: comma-separated subset (default: all). Keys: listing,
//   table, table390, table-reject, searchable, searchable390, overcap.
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked with the same shapes the real APIs return; real
// charging still needs Wei on the live site. Sandbox Chromium has no
// egress, so pdf.js / OCR engine / language data / CJK font CDN requests
// are intercepted and served from local copies of the SAME CDN bytes in
// ~/workspace/fluxkit-cdp/pdf-local (downloaded with curl; same code path
// as production). Fixtures are REAL PDFs in
// ~/workspace/fluxkit-cdp/fixtures-batch8: table.pdf (aligned Chinese
// table + prose), prose.pdf (text, no table), scanned.pdf (image-only,
// no text layer), many.pdf (21 pages, over the searchable cap).
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import * as XLSX from "xlsx";

const BASE = process.argv[2] ?? "http://127.0.0.1:3111";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9243;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-batch8`;
mkdirSync(TEST_DIR, { recursive: true });

const TABLE_PDF = `${TEST_DIR}/table.pdf`;
const PROSE_PDF = `${TEST_DIR}/prose.pdf`;
const SCANNED_PDF = `${TEST_DIR}/scanned.pdf`;
const MANY_PDF = `${TEST_DIR}/many.pdf`;
for (const f of [TABLE_PDF, PROSE_PDF, SCANNED_PDF, MANY_PDF]) {
  if (!existsSync(f)) {
    console.error(`missing fixture ${f} — real PDFs live in ~/workspace/fluxkit-cdp/fixtures-batch8`);
    process.exit(1);
  }
}
console.log(`fixtures in ${TEST_DIR}`);

// ---------- CDN 本地攔截（同一批 CDN bytes） ----------
const LOCAL_DIR = process.env.PDF_LOCAL_DIR ?? `${process.env.HOME}/workspace/fluxkit-cdp/pdf-local`;
const LOCAL_FILES = [
  "pdf.mjs", "pdf.worker.min.mjs",
  "tesseract.min.js", "worker.min.js",
  "tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm",
  "tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm",
  "tesseract-core-simd.wasm.js", "tesseract-core-simd.wasm",
  "tesseract-core.wasm.js", "tesseract-core.wasm",
  "chi_tra.traineddata.gz", "eng.traineddata.gz",
];
const LOCAL = new Map();
for (const f of LOCAL_FILES) {
  const full = `${LOCAL_DIR}/${f}`;
  if (existsSync(full)) LOCAL.set(f, full);
}
const FONT_LOCAL = `${process.env.HOME}/workspace/fluxkit-cdp/NotoSansTC_400Regular.ttf`;
if (existsSync(FONT_LOCAL)) LOCAL.set("NotoSansTC_400Regular.ttf", FONT_LOCAL);
console.log(`CDN local cache: ${LOCAL.size}/${LOCAL_FILES.length + 1} files`);
function localFor(url) {
  try {
    const base = new URL(url).pathname.split("/").pop() ?? "";
    return LOCAL.get(base) ?? null;
  } catch { return null; }
}
function mimeFor(file) {
  if (file.endsWith(".wasm")) return "application/wasm";
  if (file.endsWith(".ttf")) return "font/ttf";
  if (file.endsWith(".gz")) return "application/gzip";
  return "text/javascript";
}
const FETCH_PATTERNS = [
  { urlPattern: "*unpkg.com/pdfjs-dist@*" },
  { urlPattern: "*cdn.jsdelivr.net/npm/pdfjs-dist@*" },
  { urlPattern: "*unpkg.com/tesseract.js@*" },
  { urlPattern: "*cdn.jsdelivr.net/npm/tesseract.js@*" },
  { urlPattern: "*cdn.jsdelivr.net/npm/tesseract.js-core@*" },
  { urlPattern: "*cdn.jsdelivr.net/npm/@tesseract.js-data/*" },
  { urlPattern: "*noto-sans-tc*" },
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
    pdfTable: { enabled: true, pricePoints: 15 },
    pdfSearchable: { enabled: true, pricePoints: 20 },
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
    "--disable-dev-shm-usage",
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-batch8"),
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
    // 用 pdf.js（CDN 攔截的同一份）重新解析產出的 PDF，抽出文字層。
    async function extractBlobPdfText(sessionId) {
      const { value, error } = await evaljs(sessionId, `(async () => {
        const blobs = (window.__BLOBS__ || []).filter((b) => b.type.includes("application/pdf"));
        const last = blobs[blobs.length - 1];
        if (!last) return null;
        const buf = await (await fetch(last.url)).arrayBuffer();
        const lib = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.mjs");
        lib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs";
        const doc = await lib.getDocument({ data: buf }).promise;
        let text = "";
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const content = await page.getTextContent();
          text += content.items.map((i) => i.str || "").join(" ") + "\\n";
        }
        return { pages: doc.numPages, text };
      })()`);
      if (error) console.log(`  (extract error: ${error})`);
      return value;
    }

    // ---- listing ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440);
      const ready = await waitFor(p.sessionId, "PDF 表格擷取");
      const st = await pageState(p.sessionId);
      check("/tools：列出兩個新工具", ready && st.text.includes("掃描 PDF 變可搜尋"));
      check("/tools：總數顯示 98 個工具", st.text.includes("98 個真實處理工具") || st.text.includes("共 98 個"), st.text.match(/共 \d+ 個/)?.[0] ?? "");
      check("/tools：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- pdf-table ----
    async function runTable(width, key) {
      const p = await openPage("/tools/pdf/pdf-table", width);
      await waitFor(p.sessionId, "上傳 PDF", 60000);
      const st0 = await pageState(p.sessionId);
      check(`table${key}：誠實文案（預覽免費/複雜版面/無文字層/不使用 AI）`,
        st0.text.includes("先免費預覽") && st0.text.includes("合併儲存格") &&
        st0.text.includes("沒有文字層") && st0.text.includes("不使用 AI"));
      await uploadFiles(p.sessionId, [TABLE_PDF]);
      const preview = await waitFor(p.sessionId, "偵測到 1 個表格", 60000);
      const st1 = await pageState(p.sessionId);
      check(`table${key}：偵測到表格並預覽正確內容`,
        preview && st1.text.includes("蘋果") && st1.text.includes("3,600") && st1.text.includes("橘子"),
        st1.text.match(/偵測到 \d+ 個表格、共 \d+ 列/)?.[0] ?? "");
      check(`table${key}：預覽階段零扣點（無 jobs POST）`, !st1.calls?.jobsPost?.["pdf-table"]);
      const clicked = await clickButton(p.sessionId, "下載 XLSX");
      const done = await waitFor(p.sessionId, "表格檔案已產生", 60000);
      check(`table${key}：下載完成`, clicked && done);
      await clickButton(p.sessionId, "下載 table_表格.xlsx");
      await sleep(600);
      const blob = await lastBlobBase64(p.sessionId, "spreadsheetml");
      let cells = null;
      if (blob) {
        const wb = XLSX.read(Buffer.from(blob.b64, "base64"), { type: "buffer" });
        cells = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
      }
      check(`table${key}：XLSX 儲存格值正確`,
        JSON.stringify(cells) === JSON.stringify([["產品", "數量", "金額"], ["蘋果", "120", "3,600"], ["香蕉", "85", "1,700"], ["橘子", "200", "4,000"]]),
        JSON.stringify(cells));
      const st = await pageState(p.sessionId);
      check(`table${key}：成功扣點一次（jobs POST=1）`, st.calls?.jobsPost?.["pdf-table"] === 1);
      check(`table${key}：無頁面錯誤`, st.errors === 0, `errors=${st.errors}`);
      if (width < 500) {
        check(`table${key}：390px 無水平溢出`, st.scrollW <= st.innerW + 1, `scrollW=${st.scrollW} innerW=${st.innerW}`);
      }
      await closePage(p);
    }
    if (wanted("table")) await runTable(1440, "");
    if (wanted("table390")) await runTable(390, "390");

    // ---- pdf-table reject ----
    if (wanted("table-reject")) {
      const p = await openPage("/tools/pdf/pdf-table", 1440);
      await waitFor(p.sessionId, "上傳 PDF", 60000);
      await uploadFiles(p.sessionId, [SCANNED_PDF]);
      const noText = await waitFor(p.sessionId, "沒有文字層（看起來是掃描圖片做成的）", 60000);
      let st = await pageState(p.sessionId);
      check("table-reject：掃描 PDF 明講無文字層並指到可搜尋工具",
        noText && st.text.includes("掃描 PDF 變可搜尋"));
      check("table-reject：掃描 PDF 零扣點", !st.calls?.jobsPost?.["pdf-table"]);
      await uploadFiles(p.sessionId, [PROSE_PDF]);
      const noTable = await waitFor(p.sessionId, "偵測不到對齊成欄位的表格", 60000);
      st = await pageState(p.sessionId);
      check("table-reject：純內文 PDF 明講偵測不到表格", noTable);
      check("table-reject：純內文零扣點", !st.calls?.jobsPost?.["pdf-table"]);
      check("table-reject：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }

    // ---- pdf-searchable ----
    async function runSearchable(width, key) {
      const p = await openPage("/tools/pdf/pdf-searchable", width);
      await waitFor(p.sessionId, "上傳掃描 PDF", 60000);
      const st0 = await pageState(p.sessionId);
      check(`searchable${key}：誠實文案（20 頁上限/原畫面不變/準確度）`,
        st0.text.includes("一次最多 20 頁") && st0.text.includes("原畫面完全不變") &&
        st0.text.includes("辨識準確度"));
      await uploadFiles(p.sessionId, [SCANNED_PDF]);
      const ready = await waitFor(p.sessionId, "開始辨識並嵌入文字層（1 頁", 60000);
      check(`searchable${key}：頁數檢查通過`, ready);
      const clicked = await clickButton(p.sessionId, "開始辨識並嵌入文字層");
      const done = await waitFor(p.sessionId, "已驗證文字抽得出來", 300000);
      const st1 = await pageState(p.sessionId);
      check(`searchable${key}：OCR 完成並嵌入文字層`, clicked && done,
        st1.text.match(/完成：1 頁共嵌入 \d+ 個辨識詞、\d+ 個字/)?.[0] ?? st1.text.slice(0, 200));
      await clickButton(p.sessionId, "下載 scanned_可搜尋.pdf");
      await sleep(600);
      const extracted = await extractBlobPdfText(p.sessionId);
      const text = extracted?.text ?? "";
      check(`searchable${key}：產出 PDF 用 pdf.js 抽得到中文與英文`,
        extracted?.pages === 1 && text.includes("掃描") && text.includes("測試") &&
        /FLUXKIT/i.test(text) && text.includes("12345"),
        JSON.stringify(text.slice(0, 160)));
      const st = await pageState(p.sessionId);
      check(`searchable${key}：成功扣點一次（jobs POST=1）`, st.calls?.jobsPost?.["pdf-searchable"] === 1);
      check(`searchable${key}：無頁面錯誤`, st.errors === 0, `errors=${st.errors}`);
      if (width < 500) {
        check(`searchable${key}：390px 無水平溢出`, st.scrollW <= st.innerW + 1, `scrollW=${st.scrollW} innerW=${st.innerW}`);
      }
      await closePage(p);
    }
    if (wanted("searchable")) await runSearchable(1440, "");
    if (wanted("searchable390")) await runSearchable(390, "390");

    // ---- overcap ----
    if (wanted("overcap")) {
      const p = await openPage("/tools/pdf/pdf-searchable", 390);
      await waitFor(p.sessionId, "上傳掃描 PDF", 60000);
      await uploadFiles(p.sessionId, [MANY_PDF]);
      const over = await waitFor(p.sessionId, "超過一次最多 20 頁的上限", 60000);
      const st = await pageState(p.sessionId);
      check("overcap：21 頁明講超過上限", over && st.text.includes("21 頁"));
      check("overcap：零扣點", !st.calls?.jobsPost?.["pdf-searchable"]);
      check("overcap：390px 無水平溢出", st.scrollW <= st.innerW + 1, `scrollW=${st.scrollW} innerW=${st.innerW}`);
      check("overcap：無頁面錯誤", st.errors === 0, `errors=${st.errors}`);
      await closePage(p);
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nCDP pdf-tools batch8: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
