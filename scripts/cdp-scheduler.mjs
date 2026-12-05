// CDP verification for the FLUXKIT activity-scheduler batch + force-logout (2026-12-05).
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps. Expects the production server already
// running (e.g. `DATABASE_URL=... npm run start -- -p 3100`).
// Usage: node scripts/cdp-scheduler.mjs [baseUrl]
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// All API data is mocked via window.fetch interception (same pattern as
// scripts/cdp-membership.mjs): the browser clock is real (2026-12-05),
// so schedule windows are chosen around "now" — active banner starts
// 2026-12-05 00:00 UTC, upcoming theme starts 2026-12-20, ended gift
// ended 2026-12-03.
//
// 管理員頁面（A/B/G/H）的限制：/admin/* 的 layout 是 server component，
// 會先跑 ensureSeed() + getCurrentUser()（DB 驗證管理員身份），所以
// 沒有真 Postgres＋管理員 session 時，整個 /admin/* 都回 500——沙箱
// 沒有 Postgres，連舊的 /admin、/admin/campaigns、/admin/users 也一樣
// 500，這是環境限制，不是這批改動的問題。腳本會先探測
// /admin/schedules 的狀態：不是 200 就跳過管理員場景並說明原因，
// 上線後再用 Wei 的登入在真站上驗（瀏覽器任務＋已儲存登入即可）。
// 公開行為（C/D/E/F）不受影響，完整驗證。
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const BASE = process.argv[2] ?? "http://127.0.0.1:3100";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1148/chrome-linux/chrome`;
const PORT = 9224;

const ADMIN_ME = {
  user: {
    id: "a1", name: "管理員", email: "admin@example.com", role: "admin", status: "active",
    planId: "p3", planSlug: "ultimate", planName: "ULTIMATE 會員",
    canProMode: true, canAdvanced: true, maxFileSizeMb: 1000, maxBatch: 50,
    dailyLimit: 1000, balance: 500, planExpiresAt: null,
    birthMonth: null, birthDay: null, birthdaySetAt: null,
    isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0,
  },
};
const FESTIVAL_CHRISTMAS = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 21, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {},
};
const FESTIVAL_SCHEDULED_BLACK_FRIDAY = {
  config: { key: "default", name: "預設", tag: "", badgeBg: "" },
  countdown: null,
  currentTheme: "default", scheduledTheme: "black_friday", scheduleOverrides: {},
};
const FESTIVAL_MANUAL_WINS = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 21, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: "black_friday", scheduleOverrides: {},
};
const CAMPAIGNS = { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } };
const GIFT = { active: false };
const POPULAR = { tools: [] };
const JOBS_EMPTY = { jobs: [] };

const SCHEDULES_LIST = {
  schedules: [
    {
      id: "s1", type: "banner", title: "聖誕橫幅排程",
      payload: { text: "聖誕限時活動開跑！全站工具 8 折", badge: "活動快訊" },
      startAt: "2026-12-05T00:00:00.000Z", endAt: "2026-12-26T15:59:59.000Z",
      isEnabled: true, createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z",
    },
    {
      id: "s2", type: "theme", title: "黑五主題排程",
      payload: { themeKey: "black_friday" },
      startAt: "2026-12-20T00:00:00.000Z", endAt: "2026-12-30T15:59:59.000Z",
      isEnabled: true, createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z",
    },
    {
      id: "s3", type: "gift", title: "聖誕禮物窗口",
      payload: {},
      startAt: "2026-12-01T00:00:00.000Z", endAt: "2026-12-03T15:59:59.000Z",
      isEnabled: true, createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z",
    },
    {
      id: "s4", type: "redeem", title: "跨年兌換代碼",
      payload: { codeId: "c1", featured: true },
      startAt: "2026-12-01T00:00:00.000Z", endAt: "2026-12-31T15:59:59.000Z",
      isEnabled: false, createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z",
    },
  ],
  tableMissing: false,
};
const CODES = { codes: [{ id: "c1", code: "XMAS2026", credits: 150, isActive: true }] };
const ANNOUNCEMENTS = { announcements: [{ id: "a1", title: "新功能上線", isPublished: true }] };
const SCHED_ACTIVE_BANNER = {
  banners: [{ id: "s1", title: "聖誕橫幅排程", badge: "活動快訊", text: "排程測試橫幅：聖誕限時活動開跑", actionText: "查看詳情", actionHref: "/announcements" }],
  announcements: [], featuredCode: null, themeSchedule: null,
};
const SCHED_ACTIVE_NONE = { banners: [], announcements: [], featuredCode: null, themeSchedule: null };
const SECURITY = { activeSessions: 5, suspended: 0, totalUsers: 10, notes: ["密碼以 scrypt 雜湊儲存"] };
const REVOKE_ALL = { ok: true, revoked: 5 };

const GUEST_MOCKS = {
  "/api/auth/me": { status: 401, body: { error: "未登入" } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
  "/api/plans": { body: { plans: [] } },
  "/api/festival": { body: FESTIVAL_CHRISTMAS },
  "/api/campaigns": { body: CAMPAIGNS },
  "/api/gift": { body: GIFT },
  "/api/tools/popular": { body: POPULAR },
  "/api/jobs": { body: JOBS_EMPTY },
  "/api/schedules/active": { body: SCHED_ACTIVE_NONE },
};
const ADMIN_MOCKS = {
  "/api/auth/me": { body: ADMIN_ME },
  "/api/festival": { body: FESTIVAL_CHRISTMAS },
  "/api/campaigns": { body: CAMPAIGNS },
  "/api/schedules/active": { body: SCHED_ACTIVE_NONE },
  "/api/admin/schedules": { body: SCHEDULES_LIST },
  "/api/admin/redeem-codes": { body: CODES },
  "/api/admin/announcements": { body: ANNOUNCEMENTS },
  "/api/admin/security": { body: SECURITY },
  "/api/admin/sessions/revoke-all": { body: REVOKE_ALL },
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
    "--disable-gpu", "--user-data-dir=/tmp/fluxkit-cdp-scheduler",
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

    async function runScenario({ name, url, width, height, mocks, waitFor, checks = [], pollChecks = [], actions = [] }) {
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
        await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
        const deadline = Date.now() + 15000;
        let ready = false;
        while (Date.now() < deadline) {
          const { value } = await evaljs(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(waitFor)}) : false`);
          if (value) { ready = true; break; }
          await sleep(400);
        }
        check(`${name}: 頁面載入（出現「${waitFor}」）`, ready);
        await sleep(1200);
        for (const [label, expr] of checks) {
          const { value, error } = await evaljs(sessionId, expr);
          check(`${name}: ${label}`, value === true, error || (typeof value === "string" ? value.slice(0, 160) : String(value)));
        }
        for (const [label, expr] of pollChecks) {
          let ok = false;
          const pollDeadline = Date.now() + 16000;
          while (Date.now() < pollDeadline) {
            const { value } = await evaljs(sessionId, expr);
            if (value === true) { ok = true; break; }
            await sleep(600);
          }
          check(`${name}: ${label}`, ok);
        }
        // 互動步驟：每步輪詢最多 8 秒，直到表達式為 true（點擊＋等待結果）。
        for (const [label, expr] of actions) {
          let ok = false;
          let last = "";
          const actDeadline = Date.now() + 8000;
          while (Date.now() < actDeadline) {
            const { value, error } = await evaljs(sessionId, expr);
            last = error || String(value);
            if (value === true) { ok = true; break; }
            await sleep(500);
          }
          check(`${name}: ${label}`, ok, ok ? "" : last.slice(0, 160));
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
      }
    }

    const T = () => "document.body.innerText";
    const clickBtn = (text) => `(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes(${JSON.stringify(text)})); if (!b) return "找不到按鈕"; b.click(); return true; })()`;
    // React 受控輸入：用原生 setter 設值＋派 input 事件，否則 onChange 收不到。
    const setVal = (selector, value) => `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return "找不到欄位"; const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); return el.value === ${JSON.stringify(value)}; })()`;

    // 管理員場景的前提：/admin/schedules 能正常回 200（需要真 DB＋管理員
    // session）。沙箱沒有 Postgres 時這裡是 500，管理員場景全部跳過，
    // 改由上線後在真站上驗；公開場景不受影響。
    let adminStatus = 0;
    try { adminStatus = (await fetch(BASE + "/admin/schedules")).status; } catch { adminStatus = 0; }
    const adminOk = adminStatus === 200;
    if (!adminOk) {
      console.log(`SKIP  管理員場景 A/B/G/H：/admin/schedules 回 ${adminStatus}（沙箱沒有 Postgres，admin layout 的 DB 驗證過不了；連舊的 /admin 也一樣 500）。上線後用 Wei 的管理員登入在真站上驗。`);
    }

    if (adminOk) {
    await runScenario({
      name: "A 排程管理頁 1440", url: "/admin/schedules", width: 1440, height: 900,
      mocks: ADMIN_MOCKS, waitFor: "排程管理",
      checks: [
        ["目前進行中顯示 1 筆", `${T()}.includes("目前進行中（1）")`],
        ["四種狀態徽章都出現", `${T()}.includes("進行中") && ${T()}.includes("即將開始") && ${T()}.includes("已結束") && ${T()}.includes("已停用")`],
        ["列表顯示橫幅排程標題", `${T()}.includes("聖誕橫幅排程")`],
        ["列表顯示主題排程標題", `${T()}.includes("黑五主題排程")`],
        ["規則說明：手動指定優先", `${T()}.includes("手動指定的主題永遠優先於主題排程")`],
        ["新增排程按鈕", `!![...document.querySelectorAll("button")].find(b => b.textContent.includes("新增排程"))`],
        ["無水平溢出", `document.documentElement.scrollWidth <= 1440`],
      ],
    });

    await runScenario({
      name: "B 建立排程流程 1440", url: "/admin/schedules", width: 1440, height: 900,
      mocks: ADMIN_MOCKS, waitFor: "排程管理",
      actions: [
        ["點「新增排程」開啟表單", `${clickBtn("新增排程")} && ${T()}.includes("開始時間（台北時間）")`],
        ["填標題", setVal('input[placeholder*="聖誕橫幅"]', "CDP 測試橫幅")],
        ["填開始時間", `(() => { const els = document.querySelectorAll('input[type="datetime-local"]'); if (els.length < 2) return "找不到時間欄位"; const el = els[0]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "2026-12-05T18:00"); el.dispatchEvent(new Event("input", { bubbles: true })); return el.value === "2026-12-05T18:00"; })()`],
        ["填結束時間", `(() => { const els = document.querySelectorAll('input[type="datetime-local"]'); if (els.length < 2) return "找不到時間欄位"; const el = els[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "2026-12-20T18:00"); el.dispatchEvent(new Event("input", { bubbles: true })); return el.value === "2026-12-20T18:00"; })()`],
        ["填橫幅文字", setVal('textarea[placeholder*="聖誕限時"]', "CDP 建立的排程橫幅文字")],
        ["點「建立排程」出現成功訊息", `${clickBtn("建立排程")} && ${T()}.includes("排程已建立，時間一到自動生效")`],
      ],
    });
    }

    await runScenario({
      name: "C 排程橫幅出現 1440", url: "/", width: 1440, height: 900,
      mocks: { ...GUEST_MOCKS, "/api/schedules/active": { body: SCHED_ACTIVE_BANNER } },
      waitFor: "FLUXKIT",
      pollChecks: [
        ["排程橫幅文字輪播出現", `${T()}.includes("排程測試橫幅：聖誕限時活動開跑")`],
        ["原有永久點數 slide 仍在輪播（輪播沒壞）", `${T()}.includes("點數永久累積不歸零")`],
      ],
    });

    await runScenario({
      name: "D 過期排程消失 1440", url: "/", width: 1440, height: 900,
      mocks: { ...GUEST_MOCKS, "/api/schedules/active": { body: SCHED_ACTIVE_NONE } },
      waitFor: "FLUXKIT",
      checks: [
        ["排程橫幅文字不在頁面", `!${T()}.includes("排程測試橫幅")`],
        ["原有永久點數 slide 正常", `${T()}.includes("點數永久累積不歸零")`],
      ],
    });

    await runScenario({
      name: "E 主題排程生效 1440", url: "/", width: 1440, height: 900,
      mocks: { ...GUEST_MOCKS, "/api/festival": { body: FESTIVAL_SCHEDULED_BLACK_FRIDAY } },
      waitFor: "FLUXKIT",
      pollChecks: [
        ["data-festival 變成 black_friday（排程主題贏自動排程）", `document.documentElement.dataset.festival === "black_friday"`],
      ],
    });

    await runScenario({
      name: "F 手動指定仍優先 1440", url: "/", width: 1440, height: 900,
      mocks: { ...GUEST_MOCKS, "/api/festival": { body: FESTIVAL_MANUAL_WINS } },
      waitFor: "FLUXKIT",
      pollChecks: [
        ["data-festival 保持 christmas（手動指定贏排程主題）", `document.documentElement.dataset.festival === "christmas"`],
      ],
    });

    if (adminOk) {
    await runScenario({
      name: "G 強制全部登出 1440", url: "/admin/security", width: 1440, height: 900,
      mocks: ADMIN_MOCKS, waitFor: "安全",
      checks: [
        ["危險區按鈕出現", `!![...document.querySelectorAll("button")].find(b => b.textContent.includes("強制登出全部帳號"))`],
        ["警告包含自己也會被登出", `${T()}.includes("包含你自己")`],
        ["顯示活躍 Session 5", `[...document.querySelectorAll("p")].filter(p => p.className.includes("text-2xl"))[0]?.textContent === "5"`],
      ],
      actions: [
        ["點按鈕出現確認步驟", `${clickBtn("強制登出全部帳號")} && ${T()}.includes("確定要登出全部帳號嗎？")`],
        ["點確認後顯示撤銷筆數", `${clickBtn("確認，全部登出")} && ${T()}.includes("已撤銷 5 個登入 Session")`],
        ["活躍 Session 歸零", `[...document.querySelectorAll("p")].filter(p => p.className.includes("text-2xl"))[0]?.textContent === "0"`],
        ["出現重新登入連結", `!![...document.querySelectorAll("a")].find(a => a.getAttribute("href") === "/login" && a.textContent.includes("重新登入"))`],
      ],
    });

    await runScenario({
      name: "H 排程管理頁 390", url: "/admin/schedules", width: 390, height: 844,
      mocks: ADMIN_MOCKS, waitFor: "排程管理",
      checks: [
        ["標題與新增按鈕出現", `${T()}.includes("排程管理") && !!document.querySelector("button")`],
        ["無水平溢出", `document.documentElement.scrollWidth <= 390`],
      ],
    });
    }
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `, ${failed.length} FAILED` : ""}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
