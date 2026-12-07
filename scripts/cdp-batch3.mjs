// CDP verification for the FLUXKIT batch-3 batch (2026-12-07):
// 1. banner marquee finishes a full scroll before switching slides (mobile),
//    desktop keeps the 4.8s rotation.
// 2. gift claimed state: grey disabled 「已領取」 button on /gift + homepage banner.
// 3. new photo-template tool (img-template) registered: appears in /tools list.
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps. Expects the production server already
// running (e.g. `DATABASE_URL=postgresql://dummy:dummy@localhost:5432/dummy npm run start -- -p 3102`).
// Usage: node scripts/cdp-batch3.mjs [baseUrl]
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /dashboard and /admin/* return 500 and
// login-gated tool pages show the login gate — the template workspace UI
// (upload → apply → export) and the live claim-then-grey flow need a real
// logged-in browser on the live site. What IS verified here: marquee timing
// on the real rendered page, the claimed-state rendering with a mocked
// /api/gift (same shape the real API returns), and the tool registry.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const BASE = process.argv[2] ?? "http://127.0.0.1:3102";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9226;

const FESTIVAL_CHRISTMAS = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 21, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {},
};
const GIFT_CLAIMED = {
  loggedIn: true, active: true, claimed: true,
  claim: { rewardLabel: "100 點", choice: "fixed", pointsAwarded: 100, planSlug: null, planDays: null, createdAt: "2026-12-07T10:00:00.000Z" },
  message1: "聖誕禮物", message2: "領取",
};
const GUEST_MOCKS = {
  "/api/auth/me": { status: 401, body: { error: "未登入" } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
  "/api/plans": { body: { plans: [] } },
  "/api/festival": { body: FESTIVAL_CHRISTMAS },
  "/api/campaigns": { body: { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } } },
  "/api/gift": { body: GIFT_CLAIMED },
  "/api/tools/popular": { body: { tools: [] } },
  "/api/jobs": { body: { jobs: [] } },
  "/api/schedules/active": { body: { banners: [], announcements: [], featuredCode: null, themeSchedule: null } },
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
    "--disable-gpu", "--user-data-dir=/tmp/fluxkit-cdp-batch3",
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
      const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId);
      if (r?.exceptionDetails) return { error: r.exceptionDetails.text || "evaluate error" };
      return { value: r?.result?.value };
    }

    async function openPage(url, width, height, mocks) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(mocks)}; window.__PAGE_ERRORS__ = []; window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message)));`,
      }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(() => { const REAL = window.fetch.bind(window); window.fetch = (input, init) => { const url = typeof input === "string" ? input : (input && input.url) || ""; const mocks = window.__FLUXKIT_MOCKS__ || {}; for (const prefix of Object.keys(mocks)) { if (url.includes(prefix)) { const m = mocks[prefix]; return Promise.resolve(new Response(JSON.stringify(m.body), { status: m.status ?? 200, headers: { "Content-Type": "application/json" } })); } } return REAL(input, init); }; })();`,
      }, sessionId);
      await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
      return { targetId, sessionId };
    }
    async function closePage({ targetId }) {
      await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
    }
    async function waitFor(sessionId, text, timeoutMs = 15000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(text)}) : false`);
        if (value) return true;
        await sleep(400);
      }
      return false;
    }

    const MARQUEE_TEXT = `(() => { const el = document.querySelector(".banner-marquee-text"); return el ? el.textContent : "NO_MARQUEE"; })()`;
    const DESKTOP_TEXT = `(() => { const el = document.querySelector(".sm\\\\:truncate"); return el ? el.textContent : "NO_DESKTOP_TEXT"; })()`;
    const GREY_CLAIMED_BTN = `[...document.querySelectorAll("button")].some((b) => b.disabled && b.textContent.includes("已領取") && getComputedStyle(b).backgroundColor === "rgb(148, 163, 184)")`;

    // ---- 1. Desktop 1440: rotation still ~4.8s, no overflow ----
    {
      const p = await openPage("/", 1440, 900, GUEST_MOCKS);
      const ready = await waitFor(p.sessionId, "FLUXKIT");
      check("桌機 1440：首頁載入", ready);
      await sleep(1200);
      const t0 = (await evaljs(p.sessionId, DESKTOP_TEXT)).value;
      check("桌機 1440：橫幅有文字", typeof t0 === "string" && t0.length > 5, String(t0).slice(0, 60));
      let changedAt = -1;
      for (let i = 0; i < 16; i++) {
        await sleep(500);
        const t = (await evaljs(p.sessionId, DESKTOP_TEXT)).value;
        if (t !== t0) { changedAt = (i + 1) * 0.5; break; }
      }
      check("桌機 1440：橫幅約 4.8 秒換一張（8 秒內換張）", changedAt > 0 && changedAt <= 8, changedAt > 0 ? `約 ${changedAt} 秒後換張` : "8 秒內沒換張");
      const { value: overflow } = await evaljs(p.sessionId, `document.documentElement.scrollWidth <= 1440`);
      check("桌機 1440：無水平溢出", overflow === true);
      await closePage(p);
    }

    // ---- 2. Mobile 390: marquee must finish a full scroll before switching ----
    {
      const p = await openPage("/", 390, 844, GUEST_MOCKS);
      const ready = await waitFor(p.sessionId, "FLUXKIT");
      check("手機 390：首頁載入", ready);
      await sleep(1200);
      const { value: dur } = await evaljs(p.sessionId, `(() => { const el = document.querySelector(".animate-marquee"); return el ? getComputedStyle(el).animationDuration : "NO_TRACK"; })()`);
      check("手機 390：跑馬燈動畫 28 秒", dur === "28s", String(dur));
      const t0 = (await evaljs(p.sessionId, MARQUEE_TEXT)).value;
      check("手機 390：跑馬燈有文字", typeof t0 === "string" && t0.length > 5, String(t0).slice(0, 60));
      // 10 秒後仍是同一張（舊行為 4.8 秒一切，10 秒內會換兩次）。
      await sleep(10000);
      const t10 = (await evaljs(p.sessionId, MARQUEE_TEXT)).value;
      check("手機 390：10 秒後仍是同一張（不等 4.8 秒切）", t10 === t0, `10 秒後文字：${String(t10).slice(0, 40)}`);
      // 繼續等到換張，記錄第一次換張的時間：應在約 28 秒（整圈跑完），
      // 絕不能是 4.8/9.6/14.4 這種 4.8 秒倍數。
      let changedAtMs = -1;
      const start = Date.now();
      while (Date.now() - start < 22000) {
        await sleep(1000);
        const t = (await evaljs(p.sessionId, MARQUEE_TEXT)).value;
        if (t !== t0) { changedAtMs = Date.now() - start + 10000; break; }
      }
      check("手機 390：跑完一整圈才換張（約 28 秒，不是 4.8 秒倍數）", changedAtMs >= 24000 && changedAtMs <= 34000, changedAtMs > 0 ? `約 ${(changedAtMs / 1000).toFixed(0)} 秒後換張` : "34 秒內沒換張");
      const { value: greyBtn } = await evaljs(p.sessionId, GREY_CLAIMED_BTN);
      check("手機 390：首頁禮物橫幅顯示灰色 disabled「已領取」", greyBtn === true);
      const { value: overflow } = await evaljs(p.sessionId, `document.documentElement.scrollWidth <= 390`);
      check("手機 390：無水平溢出", overflow === true);
      await closePage(p);
    }

    // ---- 3. /tools 列表：新工具照片套版已註冊（67 個工具） ----
    {
      const p = await openPage("/tools", 1440, 900, GUEST_MOCKS);
      const ready = await waitFor(p.sessionId, "照片套版");
      check("/tools：出現「照片套版」工具", ready);
      const { value: has67 } = await evaljs(p.sessionId, `document.body.innerText.includes("67")`);
      check("/tools：工具總數顯示 67", has67 === true);
      await closePage(p);
    }

    // ---- 4. /gift 已領取：灰色 disabled「已領取」按鈕 ----
    {
      const p = await openPage("/gift", 390, 844, GUEST_MOCKS);
      const ready = await waitFor(p.sessionId, "你已經領過");
      check("/gift：已領取頁面載入", ready);
      await sleep(800);
      const { value: greyBtn } = await evaljs(p.sessionId, GREY_CLAIMED_BTN);
      check("/gift：灰色 disabled「已領取」按鈕", greyBtn === true);
      const { value: reward } = await evaljs(p.sessionId, `document.body.innerText.includes("100 點")`);
      check("/gift：顯示已領獎勵", reward === true);
      await closePage(p);
    }
  } finally {
    chrome.kill("SIGTERM");
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nCDP batch3: ${results.length - failed.length}/${results.length} 通過`);
  if (failed.length) {
    console.log("失敗項目：");
    for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
    process.exit(1);
  }
}

main().catch((e) => { console.error("CDP 腳本錯誤：", e); process.exit(1); });
