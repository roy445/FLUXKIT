// CDP verification for the FLUXKIT membership batch (2026-12-05).
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps. Expects the production server already
// running (e.g. `DATABASE_URL=... npm run start -- -p 3100`).
// Usage: node scripts/cdp-membership.mjs [baseUrl]
// Exit 0 = all checks pass, 1 = any fail.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const BASE = process.argv[2] ?? "http://127.0.0.1:3100";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1148/chrome-linux/chrome`;
const PORT = 9223;

const PLANS = {
  plans: [
    { id: "free", name: "免費會員", slug: "free", price: 0, monthlyCredits: 50, maxFileSizeMb: 50, maxBatch: 3, dailyLimit: 20, planMode: "basic", sortOrder: 0 },
    { id: "pro", name: "PRO 會員", slug: "professional", price: 299, monthlyCredits: 600, maxFileSizeMb: 500, maxBatch: 20, dailyLimit: 200, planMode: "pro", sortOrder: 1 },
    { id: "ultimate", name: "ULTIMATE 會員", slug: "ultimate", price: 599, monthlyCredits: 2000, maxFileSizeMb: 1000, maxBatch: 50, dailyLimit: 1000, planMode: "pro", sortOrder: 2 },
  ],
};
const FESTIVAL = { config: null, countdown: null };
const CAMPAIGNS = { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } };
const GIFT = { active: false };
const POPULAR = { tools: [] };
const JOBS_EMPTY = { jobs: [] };
const BIRTHDAY_NONE = { birthMonth: null, birthDay: null, canEdit: true, isBirthdayMonth: false, isBirthdayToday: false, claimedThisYear: false, claimedPoints: 0, monthPoints: 50, birthdayUsesLeft: 0, nextEditableAt: null };

function me(planSlug, extra = {}) {
  return {
    user: {
      id: "u1", name: "測試用戶", email: "test@example.com", role: "user", status: "active",
      planId: "p1", planSlug,
      planName: planSlug === "ultimate" ? "ULTIMATE 會員" : planSlug === "professional" ? "PRO 會員" : "免費會員",
      canProMode: planSlug !== "free", canAdvanced: planSlug !== "free",
      maxFileSizeMb: planSlug === "ultimate" ? 1000 : planSlug === "professional" ? 500 : 50,
      maxBatch: planSlug === "ultimate" ? 50 : planSlug === "professional" ? 20 : 3,
      dailyLimit: 20, balance: 500, planExpiresAt: null,
      birthMonth: null, birthDay: null, birthdaySetAt: null,
      isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0,
      ...extra,
    },
  };
}

const GUEST_MOCKS = {
  "/api/auth/me": { status: 401, body: { error: "未登入" } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
  "/api/plans": { body: PLANS },
  "/api/festival": { body: FESTIVAL },
  "/api/campaigns": { body: CAMPAIGNS },
  "/api/gift": { body: GIFT },
  "/api/tools/popular": { body: POPULAR },
  "/api/jobs": { body: JOBS_EMPTY },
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
    "--disable-gpu", "--user-data-dir=/tmp/fluxkit-cdp-membership",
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
      ws.onerror = (e) => reject(new Error("devtools websocket failed to open"));
      setTimeout(() => reject(new Error("devtools websocket open timed out")), 10000);
    });
    const cdp = new CDP(ws);

    async function runScenario({ name, url, width, height, mocks, mockDate, waitFor, checks, pollChecks = [] }) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      try {
        await cdp.send("Page.enable", {}, sessionId);
        await cdp.send("Runtime.enable", {}, sessionId);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
        await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
          source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(mocks)};`,
        }, sessionId);
        await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
          source: `(() => { const REAL = window.fetch.bind(window); window.fetch = (input, init) => { const url = typeof input === "string" ? input : (input && input.url) || ""; const mocks = window.__FLUXKIT_MOCKS__ || {}; for (const prefix of Object.keys(mocks)) { if (url.includes(prefix)) { const m = mocks[prefix]; return Promise.resolve(new Response(JSON.stringify(m.body), { status: m.status ?? 200, headers: { "Content-Type": "application/json" } })); } } return REAL(input, init); }; })();`,
        }, sessionId);
        if (mockDate) {
          await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
            source: `(() => { const RealDate = window.Date; const FIXED = new RealDate(${JSON.stringify(mockDate)}).getTime(); window.Date = class extends RealDate { constructor(...args) { super(...args.length ? args : [FIXED]); } static now() { return FIXED; } }; })();`,
          }, sessionId);
        }
        await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
        // wait for the scenario's ready marker, then settle
        const deadline = Date.now() + 15000;
        let ready = false;
        while (Date.now() < deadline) {
          const r = await cdp.send("Runtime.evaluate", { expression: `document.body ? document.body.innerText.includes(${JSON.stringify(waitFor)}) : false`, returnByValue: true }, sessionId);
          if (r?.result?.value) { ready = true; break; }
          await sleep(400);
        }
        check(`${name}: 頁面載入（出現「${waitFor}」）`, ready);
        await sleep(1200);
        for (const [label, expr] of checks) {
          const r = await cdp.send("Runtime.evaluate", { expression: expr, returnByValue: true }, sessionId);
          const val = r?.result?.value;
          check(`${name}: ${label}`, val === true, typeof val === "string" ? val.slice(0, 160) : String(val));
        }
        // 輪播類檢查：橫幅每 4.8 秒換一張，要等一整個循環才算數。
        for (const [label, expr] of pollChecks) {
          let ok = false;
          const pollDeadline = Date.now() + 16000;
          while (Date.now() < pollDeadline) {
            const r = await cdp.send("Runtime.evaluate", { expression: expr, returnByValue: true }, sessionId);
            if (r?.result?.value === true) { ok = true; break; }
            await sleep(600);
          }
          check(`${name}: ${label}`, ok);
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
      }
    }

    const T = () => "document.body.innerText";

    await runScenario({
      name: "A 訪客首頁 1440", url: "/", width: 1440, height: 900,
      mocks: GUEST_MOCKS, waitFor: "選擇適合你的方案",
      checks: [
        ["方案標題", `${T()}.includes("選擇適合你的方案")`],
        ["入會資格價格", `${T()}.includes("NT$299/月") && ${T()}.includes("NT$599/月")`],
        ["每月點數 50/600/2000", `${T()}.includes("50") && ${T()}.includes("600") && ${T()}.includes("2000")`],
        ["單檔上限 50MB/500MB/1000MB", `${T()}.includes("50MB") && ${T()}.includes("500MB") && ${T()}.includes("1000MB")`],
        ["共用福利合併列", `${T()}.includes("點數永久不過期")`],
        ["無水平溢出", `document.documentElement.scrollWidth <= 1440`],
        ["桌面版用真表格", `!!document.querySelector("table")`],
      ],
    });

    await runScenario({
      name: "B 訪客首頁 390", url: "/", width: 390, height: 844,
      mocks: GUEST_MOCKS, waitFor: "選擇適合你的方案",
      checks: [
        ["方案標題", `${T()}.includes("選擇適合你的方案")`],
        ["無水平溢出", `document.documentElement.scrollWidth <= 390`],
        ["手機版為滑動卡片", `(() => { const el = document.querySelector(".snap-x"); return !!el && el.getBoundingClientRect().width > 0; })()`],
        ["手機版不顯示桌面表格", `(() => { const t = document.querySelector("table"); return !t || t.getBoundingClientRect().width === 0; })()`],
      ],
    });

    await runScenario({
      name: "C 會員首頁 PRO", url: "/", width: 1440, height: 900,
      mocks: { ...GUEST_MOCKS, "/api/auth/me": { body: me("professional") }, "/api/birthday": { body: BIRTHDAY_NONE } },
      waitFor: "歡迎回來",
      checks: [
        ["PRO 看到升級 ULTIMATE 提示", `${T()}.includes("升級 ULTIMATE：每月 2000 點")`],
        ["提示連結到定價頁", `!![...document.querySelectorAll("a")].find(a => a.getAttribute("href") === "/pricing" && a.textContent.includes("查看升級方案"))`],
      ],
    });

    await runScenario({
      name: "D 會員首頁 ULTIMATE", url: "/", width: 1440, height: 900,
      mocks: { ...GUEST_MOCKS, "/api/auth/me": { body: me("ultimate") }, "/api/birthday": { body: BIRTHDAY_NONE } },
      waitFor: "歡迎回來",
      checks: [
        ["ULTIMATE 不看到升級提示", `!${T()}.includes("查看升級方案")`],
      ],
    });

    await runScenario({
      name: "E 工具頁生日特惠", url: "/tools/image/img-upscale", width: 1440, height: 900,
      mocks: {
        ...GUEST_MOCKS,
        "/api/auth/me": { body: me("free", { isBirthdayToday: true, birthdayUsesLeft: 5, birthMonth: 12, birthDay: 5 }) },
        "/api/birthday": { body: { ...BIRTHDAY_NONE, birthMonth: 12, birthDay: 5, isBirthdayToday: true, birthdayUsesLeft: 5, monthPoints: 50 } },
      },
      waitFor: "預估消耗點數",
      checks: [
        ["顯示生日特惠說明", `${T()}.includes("生日特惠")`],
        ["4K 升頻顯示 10 點（原 250 點）", `${T()}.includes("開始處理（消耗 10 點）")`],
        ["沒有搶先體驗徽章", `!${T()}.includes("ULTIMATE 搶先體驗")`],
      ],
    });

    await runScenario({
      name: "F 工具頁會員日（模擬 12/17）", url: "/tools/image/img-upscale", width: 1440, height: 900,
      mocks: {
        ...GUEST_MOCKS,
        "/api/auth/me": { body: me("professional", { isMemberDay: true }) },
        "/api/birthday": { body: BIRTHDAY_NONE },
      },
      mockDate: "2026-12-17T10:00:00+08:00",
      waitFor: "預估消耗點數",
      checks: [
        ["顯示會員日 80 折說明", `${T()}.includes("會員日 80 折")`],
        ["4K 升頻顯示 40 點（原 50 點）", `${T()}.includes("開始處理（消耗 40 點）")`],
        ["沒有搶先體驗徽章", `!${T()}.includes("ULTIMATE 搶先體驗")`],
      ],
      pollChecks: [
        ["橫幅輪播到會員日 slide", `${T()}.includes("今天 17 號是會員日")`],
      ],
    });

    await runScenario({
      name: "G 工具列表無搶先體驗", url: "/tools", width: 1440, height: 900,
      mocks: GUEST_MOCKS, waitFor: "所有工具",
      checks: [
        ["沒有任何搶先體驗徽章（目前無工具標註）", `!${T()}.includes("搶先體驗")`],
        ["66 個工具", `${T()}.includes("66")`],
      ],
    });
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `, ${failed.length} FAILED` : ""}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
