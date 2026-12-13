// CDP verification for the 2-week new-feature label rule (2026-12-14):
// the label used to be a static isNew boolean that never expired; now it is
// computed from each tool's launch date (addedAt) with an admin-adjustable
// window (default 14 days, inclusive). Drives the cached headless Chromium
// over CDP with Node's built-in WebSocket — no external deps.
// Expects the production server already running on :3104
// (e.g. `DATABASE_URL=<redacted>
// Usage: node scripts/cdp-new-tool-label.mjs [baseUrl]
// Exit 0 = all checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// friends are mocked (same shapes the real APIs return); the live check with
// a real account still needs Wei on the live site.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const BASE = process.argv[2] ?? "http://127.0.0.1:3104";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9229;

// 真實上線日期（與 src/lib/tools.ts 的 addedAt 一致）；期望值以台北今天即時計算，
// 之後重跑這支腳本仍然成立。
const ADDED_AT = {
  "vid-subtitles": "2026-12-01",
  "vid-enhance": "2026-12-01",
  "img-watermark-remove": "2026-12-03",
  "vid-watermark": "2026-12-03",
  "vid-watermark-remove": "2026-12-03",
  "img-template": "2026-12-07",
  "img-collage-monthly": "2026-12-09",
  "aud-compress": "2026-12-14",
  "img-gif-compress": "2026-12-14",
  "doc-media-compress": "2026-12-14",
};
function taipeiToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function expectedNewIds(windowDays) {
  const today = Date.parse(`${taipeiToday()}T00:00:00Z`);
  return Object.entries(ADDED_AT)
    .filter(([, d]) => {
      const age = Math.round((today - Date.parse(`${d}T00:00:00Z`)) / 86400000);
      return age >= 0 && age <= windowDays;
    })
    .map(([id]) => id)
    .sort();
}

const FESTIVAL_CHRISTMAS = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 20, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {},
};
function mocks(newToolLabel) {
  return {
    "/api/auth/me": { body: { user: { id: "cdp-user", email: "cdp@test.local", name: "測試使用者", role: "user", status: "active", planId: null, planSlug: "professional", planName: "PRO", canProMode: true, canAdvanced: true, maxFileSizeMb: 500, maxBatch: 20, dailyLimit: 200, balance: 1000, planExpiresAt: null, birthMonth: null, birthDay: null, birthdaySetAt: null, isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0 } } },
    "/api/features/public": { body: {
      photoCollage: { enabled: true, basePricePoints: 12, perPhotoPoints: 2, templates: [] },
      photoTemplates: { enabled: true, pricePoints: 12, templates: [] },
      newToolLabel,
    } },
    "/api/campaigns": { body: { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } } },
    "/api/festival": { body: FESTIVAL_CHRISTMAS },
    "/api/schedules/active": { body: { banners: [], announcements: [], featuredCode: null, themeSchedule: null } },
    "/api/tools/popular": { body: { tools: [] } },
    "/api/jobs": { body: { jobs: [] } },
    "/api/plans": { body: { plans: [] } },
    "/api/pins": { body: { enabled: true, maxPins: 8, pins: [] } },
    "/api/birthday": { status: 401, body: { error: "未登入" } },
  };
}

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
    "--disable-gpu", "--user-data-dir=/tmp/fluxkit-cdp-new-tool-label",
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
    async function openPage(url, width, height, mockMap) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(mockMap)}; window.__PAGE_ERRORS__ = []; window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message)));`,
      }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(() => { const REAL = window.fetch.bind(window); window.fetch = async (input, init = {}) => { const url = typeof input === "string" ? input : (input && input.url) || ""; const mocks = window.__FLUXKIT_MOCKS__ || {}; for (const prefix of Object.keys(mocks)) { if (url.includes(prefix)) { const m = mocks[prefix]; return new Response(JSON.stringify(m.body), { status: m.status ?? 200, headers: { "Content-Type": "application/json" } }); } } return REAL(input, init); }; })();`,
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
    // 「新功能」區的工具 id 清單（卡片連結）+ 全頁標籤徽章數（文字恰為「新功能」的葉節點）。
    async function newSectionState(sessionId) {
      const { value } = await evaljs(sessionId, `(() => {
        const heads = [...document.querySelectorAll("h2")];
        const head = heads.find((h) => h.textContent.trim() === "新功能");
        const section = head ? head.closest("section") : null;
        const ids = section
          ? [...section.querySelectorAll('a[href^="/tools/"]')].map((a) => a.getAttribute("href").split("/").pop())
          : [];
        const badges = [...document.querySelectorAll("span")].filter((s) => s.children.length === 0 && s.textContent.trim() === "新功能").length;
        return { hasSection: !!section, ids: [...new Set(ids)].sort(), badges };
      })()`);
      return value;
    }
    async function pageErrors(sessionId) {
      const { value } = await evaljs(sessionId, `window.__PAGE_ERRORS__.length`);
      return value;
    }

    const today = taipeiToday();
    console.log(`台北今天：${today}`);

    // ---- 1. 會員首頁 1440、預設 14 天：期限內的工具全部在「新功能」區 ----
    {
      const p = await openPage("/", 1440, 900, mocks({ enabled: true, windowDays: 14 }));
      const ready = await waitFor(p.sessionId, "歡迎回來");
      await sleep(1200); // 等 /api/features/public 回來重渲染
      const st = await newSectionState(p.sessionId);
      const expected = expectedNewIds(14);
      check("會員首頁 1440：載入完成", ready);
      check("預設 14 天：「新功能」區工具與期限計算一致", JSON.stringify(st.ids) === JSON.stringify(expected),
        `實際 ${JSON.stringify(st.ids)} 期望 ${JSON.stringify(expected)}`);
      check("預設 14 天：壓縮三件套都在新功能區",
        ["aud-compress", "img-gif-compress", "doc-media-compress"].every((id) => st.ids.includes(id)));
      check("預設 14 天：卡片有「新功能」徽章", st.badges >= expected.length, `badges=${st.badges}`);
      check("會員首頁 1440：無頁面錯誤", (await pageErrors(p.sessionId)) === 0);
      await closePage(p);
    }

    // ---- 2. 管理員把天數縮到 4 天：較舊的工具立刻從新功能區消失 ----
    {
      const p = await openPage("/", 1440, 900, mocks({ enabled: true, windowDays: 4 }));
      await waitFor(p.sessionId, "歡迎回來");
      await sleep(1200);
      const st = await newSectionState(p.sessionId);
      const expected = expectedNewIds(4);
      check("管理員 4 天：「新功能」區只剩期限內的工具", JSON.stringify(st.ids) === JSON.stringify(expected),
        `實際 ${JSON.stringify(st.ids)} 期望 ${JSON.stringify(expected)}`);
      check("管理員 4 天：12/1 上線的字幕工具不在新功能區", !st.ids.includes("vid-subtitles"));
      check("管理員 4 天：無頁面錯誤", (await pageErrors(p.sessionId)) === 0);
      await closePage(p);
    }

    // ---- 3. 管理員關閉標籤：整區與徽章都不顯示 ----
    {
      const p = await openPage("/", 1440, 900, mocks({ enabled: false, windowDays: 14 }));
      await waitFor(p.sessionId, "歡迎回來");
      await sleep(1200);
      const st = await newSectionState(p.sessionId);
      check("標籤關閉：沒有「新功能」區", st.hasSection === false, JSON.stringify(st));
      check("標籤關閉：沒有「新功能」徽章", st.badges === 0, `badges=${st.badges}`);
      check("標籤關閉：無頁面錯誤", (await pageErrors(p.sessionId)) === 0);
      await closePage(p);
    }

    // ---- 4. /tools 1440：工具列表沒有新功能徽章（此面本來就不顯示標籤） ----
    {
      const p = await openPage("/tools", 1440, 900, mocks({ enabled: true, windowDays: 14 }));
      const ready = await waitFor(p.sessionId, "音檔壓縮");
      await sleep(800);
      const st = await newSectionState(p.sessionId);
      check("/tools 1440：工具列表載入", ready);
      check("/tools 1440：沒有「新功能」徽章", st.badges === 0, `badges=${st.badges}`);
      check("/tools 1440：無頁面錯誤", (await pageErrors(p.sessionId)) === 0);
      await closePage(p);
    }

    // ---- 5. 會員首頁 390：新功能區在、壓縮三件套在、無水平溢出 ----
    {
      const p = await openPage("/", 390, 844, mocks({ enabled: true, windowDays: 14 }));
      const ready = await waitFor(p.sessionId, "歡迎回來");
      await sleep(1200);
      const st = await newSectionState(p.sessionId);
      const { value: noOverflow } = await evaljs(p.sessionId,
        `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`);
      check("會員首頁 390：載入完成", ready);
      check("會員首頁 390：「新功能」區含壓縮三件套",
        ["aud-compress", "img-gif-compress", "doc-media-compress"].every((id) => st.ids.includes(id)),
        JSON.stringify(st.ids));
      check("會員首頁 390：無水平溢出", noOverflow === true);
      check("會員首頁 390：無頁面錯誤", (await pageErrors(p.sessionId)) === 0);
      await closePage(p);
    }

    ws.close();
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} CDP checks passed.`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
