// CDP verification for the FLUXKIT photo collage (2026-12-09, 2026-12-09 follow-up):
// new tool img-collage-monthly (tool #68): multi-photo upload, template picker
// filtered by photo count, live per-photo price (12 + 2 per extra photo),
// reorder/remove, preview render, export flow (mocked /api/jobs).
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps. Expects the production server already
// running (e.g. `DATABASE_URL=postgresql://dummy:dummy@localhost:5432/dummy npm run start -- -p 3104`).
// Usage: node scripts/cdp-collage.mjs [baseUrl]
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked (same shapes the real APIs return); the live
// end-to-end with a real account + real charge still needs Wei on the live
// site. Test photos are generated locally (solid colours, distinct per photo).
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const BASE = process.argv[2] ?? "http://127.0.0.1:3104";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9227;
const TEST_DIR = "/tmp/collage-test";

// ---------- 生成 16 張測試照片（純色 PNG，顏色各不相同） ----------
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
for (let i = 0; i < 16; i++) {
  const p = `${TEST_DIR}/photo-${String(i + 1).padStart(2, "0")}.png`;
  writeFileSync(p, solidPng((i * 67) % 256, (i * 131 + 40) % 256, (i * 197 + 90) % 256));
  TEST_FILES.push(p);
}

const FESTIVAL_CHRISTMAS = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 20, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {},
};
const COLLAGE_TEMPLATES = [
  "recap-16", "recap-12", "recap-9", "recap-20", "recap-6", "recap-4", "recap-8",
  "grid-4", "grid-6", "grid-9", "grid-12", "grid-16", "grid-8", "grid-10",
  "duo-2", "hero-3", "hero-5", "hero-7", "film-6", "film-8", "polaroid-4", "polaroid-6",
].map((id) => ({ id, name: id, active: true }));
const MOCKS = {
  "/api/auth/me": { body: { user: { id: "cdp-user", email: "cdp@test.local", name: "測試使用者", role: "user", status: "active", planId: null, planSlug: "professional", planName: "PRO", canProMode: true, canAdvanced: true, maxFileSizeMb: 500, maxBatch: 20, dailyLimit: 200, balance: 1000, planExpiresAt: null, birthMonth: null, birthDay: null, birthdaySetAt: null, isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0 } } },
  "/api/features/public": { body: {
    photoCollage: { enabled: true, basePricePoints: 12, perPhotoPoints: 2, templates: COLLAGE_TEMPLATES },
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
    "--disable-gpu", "--user-data-dir=/tmp/fluxkit-cdp-collage",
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
      // fetch mock：/api/jobs POST 依照片張數算點數（12 + 2×(n−1)），PATCH 回 ok；其餘走 MOCKS。
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(() => { const REAL = window.fetch.bind(window); window.fetch = async (input, init = {}) => { const url = typeof input === "string" ? input : (input && input.url) || ""; const method = (init.method || "GET").toUpperCase(); if (url.includes("/api/jobs") && method === "POST") { let n = 1; try { const b = JSON.parse(init.body); n = Array.isArray(b.inputNames) ? b.inputNames.length : 1; } catch {} return new Response(JSON.stringify({ job: { id: "cdp-test-job" }, creditsCharged: 12 + 2 * (n - 1) }), { status: 200, headers: { "Content-Type": "application/json" } }); } if (url.includes("/api/jobs") && method === "PATCH") { return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }); } const mocks = window.__FLUXKIT_MOCKS__ || {}; for (const prefix of Object.keys(mocks)) { if (url.includes(prefix)) { const m = mocks[prefix]; return new Response(JSON.stringify(m.body), { status: m.status ?? 200, headers: { "Content-Type": "application/json" } }); } } return REAL(input, init); }; })();`,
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
    const CANVAS_COLORS = `(() => { const c = document.querySelector("canvas"); if (!c) return { error: "NO_CANVAS" }; const x = document.createElement("canvas"); x.width = c.width; x.height = c.height; const g = x.getContext("2d"); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, x.width, x.height).data; const colors = new Set(); for (let i = 0; i < d.length; i += 4013) colors.add(d[i] + "," + d[i+1] + "," + d[i+2]); return { w: c.width, h: c.height, colors: colors.size }; })()`;

    // ---- 1. /tools：新工具已註冊，總數 68 ----
    {
      const p = await openPage("/tools", 1440, 900);
      const ready = await waitFor(p.sessionId, "照片拼貼");
      check("/tools：出現「照片拼貼」工具", ready);
      const { value: has68 } = await evaljs(p.sessionId, `document.body.innerText.includes("68")`);
      check("/tools：工具總數顯示 68", has68 === true);
      await closePage(p);
    }

    // ---- 2. 工具頁 1440：上傳 4 張 → 價錢 18 點、套版依張數開關 ----
    {
      const p = await openPage("/tools/image/img-collage-monthly", 1440, 900);
      const ready = await waitFor(p.sessionId, "步驟 1：上傳照片");
      check("工具頁 1440：載入上傳步驟", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 4));
      const priced = await waitFor(p.sessionId, "已選 4 張，共 18 點");
      check("上傳 4 張：即時價錢「已選 4 張，共 18 點」", priced);
      const { value: fit } = await evaljs(p.sessionId, `(() => { const btns = [...document.querySelectorAll("button")]; const four = btns.find((b) => b.textContent.includes("四格拼貼")); const sixteen = btns.find((b) => b.textContent.includes("月報 16 宮格")); return { fourDisabled: four ? four.disabled : "NO_BTN", sixteenDisabled: sixteen ? sixteen.disabled : "NO_BTN", sixteenNeeds: sixteen ? sixteen.textContent.includes("需 16 張") : false }; })()`);
      check("4 張：四格拼貼可選、月報 16 宮格禁用並標「需 16 張」", fit.fourDisabled === false && fit.sixteenDisabled === true && fit.sixteenNeeds === true, JSON.stringify(fit));
      const { value: canvas } = await evaljs(p.sessionId, CANVAS_COLORS);
      check("4 張：預覽畫布真的畫出內容（多種顏色）", canvas.colors > 5, JSON.stringify(canvas));
      // 排序：第 1 張往右移後，第一張縮圖換了
      const { value: before } = await evaljs(p.sessionId, `(() => { const imgs = [...document.querySelectorAll("img")].map((i) => i.src); return imgs[0] || ""; })()`);
      const { value: moved } = await evaljs(p.sessionId, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === "第 1 張照片往右移"); if (!b) return false; b.click(); return true; })()`);
      await sleep(600);
      const { value: after } = await evaljs(p.sessionId, `(() => { const imgs = [...document.querySelectorAll("img")].map((i) => i.src); return imgs[0] || ""; })()`);
      check("排序：第 1 張往右移後順序真的變了", moved === true && before !== "" && after !== "" && before !== after);
      // 移除：第 4 張移除後剩 3 張、價錢 16 點
      const { value: removed } = await evaljs(p.sessionId, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === "移除第 4 張照片"); if (!b) return false; b.click(); return true; })()`);
      const priced3 = await waitFor(p.sessionId, "已選 3 張，共 16 點");
      check("移除：第 4 張移除後剩 3 張、價錢 16 點", removed === true && priced3);
      const { value: errors } = await evaljs(p.sessionId, `window.__PAGE_ERRORS__.length`);
      check("工具頁 1440：無頁面錯誤", errors === 0, `errors=${errors}`);
      const { value: overflow } = await evaljs(p.sessionId, `document.documentElement.scrollWidth <= 1440`);
      check("工具頁 1440：無水平溢出", overflow === true);
      await closePage(p);
    }

    // ---- 3. 工具頁 1440：上傳 16 張 → 月報 16 宮格、42 點、匯出完成 ----
    {
      const p = await openPage("/tools/image/img-collage-monthly", 1440, 900);
      const ready = await waitFor(p.sessionId, "步驟 1：上傳照片");
      check("16 張流程：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 16));
      const priced = await waitFor(p.sessionId, "已選 16 張，共 42 點");
      check("上傳 16 張：即時價錢「已選 16 張，共 42 點」", priced);
      const { value: fit } = await evaljs(p.sessionId, `(() => { const btns = [...document.querySelectorAll("button")]; const r16 = btns.find((b) => b.textContent.includes("月報 16 宮格")); const four = btns.find((b) => b.textContent.includes("四格拼貼")); return { r16Disabled: r16 ? r16.disabled : "NO_BTN", fourDisabled: four ? four.disabled : "NO_BTN" }; })()`);
      check("16 張：月報 16 宮格可選、四格拼貼禁用", fit.r16Disabled === false && fit.fourDisabled === true, JSON.stringify(fit));
      const clicked = await clickButton(p.sessionId, "月報 16 宮格");
      await sleep(800);
      const { value: hasMonth } = await evaljs(p.sessionId, `[...document.querySelectorAll("input")].some((i) => i.value === "12月")`);
      check("月報模板：月份預設本月「12月」", clicked === true && hasMonth === true);
      const { value: canvas } = await evaljs(p.sessionId, CANVAS_COLORS);
      check("16 張：預覽畫布真的畫出 16 格內容", canvas.colors > 10, JSON.stringify(canvas));
      const exported = await clickButton(p.sessionId, "匯出 PNG（共 42 點）");
      const done = await waitFor(p.sessionId, "下載成品", 20000);
      check("匯出：點匯出後完成、可下載成品", exported === true && done);
      const { value: errors } = await evaljs(p.sessionId, `window.__PAGE_ERRORS__.length`);
      check("16 張流程：無頁面錯誤", errors === 0, `errors=${errors}`);
      await closePage(p);
    }

    // ---- 4. 手機 390：上傳 4 張、無溢出 ----
    {
      const p = await openPage("/tools/image/img-collage-monthly", 390, 844);
      const ready = await waitFor(p.sessionId, "步驟 1：上傳照片");
      check("手機 390：工具頁載入", ready);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 4));
      const priced = await waitFor(p.sessionId, "已選 4 張，共 18 點");
      check("手機 390：價錢顯示正常", priced);
      const { value: overflow } = await evaljs(p.sessionId, `document.documentElement.scrollWidth <= 390`);
      check("手機 390：無水平溢出", overflow === true);
      await closePage(p);
    }
    // ---- 5. 工具頁 1440：上傳 5 張 → 主角 5 張新版式、無 retro 字眼、2K 匯出 ----
    {
      const p = await openPage("/tools/image/img-collage-monthly", 1440, 900);
      const ready = await waitFor(p.sessionId, "步驟 1：上傳照片");
      check("新版式流程：工具頁載入", ready);
      const { value: count22 } = await evaljs(p.sessionId, `document.body.innerText.includes("22 種拼貼套版")`);
      check("步驟 1 列出 22 種拼貼套版", count22 === true);
      await uploadFiles(p.sessionId, TEST_FILES.slice(0, 5));
      const priced = await waitFor(p.sessionId, "已選 5 張，共 20 點");
      check("上傳 5 張：即時價錢「已選 5 張，共 20 點」", priced);
      const { value: noRetro } = await evaljs(p.sessionId, `!/retro|復古/i.test(document.body.innerText)`);
      check("全頁無 retro／復古字眼（工具名、套版名、說明）", noRetro === true);
      const clickedHero = await clickButton(p.sessionId, "主角 5 張");
      await sleep(800);
      const { value: canvas5 } = await evaljs(p.sessionId, CANVAS_COLORS);
      check("主角 5 張：點選後預覽畫布真的畫出內容", clickedHero === true && canvas5.colors > 5, JSON.stringify(canvas5));
      const { value: qualityBtns } = await evaljs(p.sessionId, `document.body.innerText.includes("標準 1080") && document.body.innerText.includes("高畫質 2K")`);
      check("畫質選項：出現「標準 1080」與「高畫質 2K」", qualityBtns === true);
      const clicked2k = await clickButton(p.sessionId, "高畫質 2K");
      await sleep(400);
      const { value: dims2k } = await evaljs(p.sessionId, `document.body.innerText.includes("2160×3840")`);
      check("選高畫質 2K 後顯示 2160×3840", clicked2k === true && dims2k === true);
      const exported2k = await clickButton(p.sessionId, "匯出 PNG（共 20 點）");
      const done2k = await waitFor(p.sessionId, "2160×3840", 30000);
      check("2K 匯出：完成並顯示 2160×3840（高畫質 2K）", exported2k === true && done2k);
      const doneDl = await waitFor(p.sessionId, "下載成品", 20000);
      check("2K 匯出：可下載成品", doneDl);
      const { value: errors } = await evaljs(p.sessionId, `window.__PAGE_ERRORS__.length`);
      check("新版式＋2K 流程：無頁面錯誤", errors === 0, `errors=${errors}`);
      const { value: overflow } = await evaljs(p.sessionId, `document.documentElement.scrollWidth <= 1440`);
      check("新版式流程 1440：無水平溢出", overflow === true);
      await closePage(p);
    }
  } finally {
    chrome.kill("SIGTERM");
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nCDP collage: ${results.length - failed.length}/${results.length} 通過`);
  if (failed.length) {
    console.log("失敗項目：");
    for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
    process.exit(1);
  }
}

main().catch((e) => { console.error("CDP 腳本錯誤：", e); process.exit(1); });
