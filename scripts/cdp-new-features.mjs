// CDP verification for the FLUXKIT 12-new-features batch (2026-12-06).
// Drives the cached headless Chromium over CDP with Node's built-in
// WebSocket — no external deps. Starts its own production server on
// port 3101 (dummy DATABASE_URL — the sandbox has no Postgres) and
// stops it at the end.
// Usage: node scripts/cdp-new-features.mjs
// Exit 0 = all runnable checks pass, 1 = any fail, 2 = harness error.
//
// Pattern follows scripts/cdp-scheduler.mjs: all API data is mocked via
// window.fetch interception, because the sandbox has no Postgres.
//
// 已知沙箱限制（前提探測，跳過時說明原因，不算失敗）：
// - /dashboard 的 layout 是 server component，會先跑 ensureSeed() +
//   getCurrentUser()，沒有真 Postgres 時回 500 或轉 /login；
// - /admin/* 同理（admin layout 的 DB 驗證過不了），連舊的 /admin 也一樣。
//   兩者都要上線後用 Wei 的登入在真站上驗。
// - Ctrl+K 選單、手機點數 chip、通知鈴鐺、收藏、任務／新手導覽都是
//   client component，只靠 /api/*（可 mock），所以在沙箱可完整驗證。
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const BASE = "http://127.0.0.1:3101";
const PORT = 9225;
const CHROME_CANDIDATES = [
  `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium-1148/chrome-linux/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`,
];
const CHROME = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!CHROME) throw new Error("no cached chromium found under ~/.cache/ms-playwright");

const MEMBER_ME = {
  user: {
    id: "m1", name: "測試會員", email: "member@example.com", role: "member", status: "active",
    planId: "p1", planSlug: "free", planName: "免費會員",
    canProMode: false, canAdvanced: false, maxFileSizeMb: 100, maxBatch: 10,
    dailyLimit: 100, balance: 250, planExpiresAt: null,
    birthMonth: null, birthDay: null, birthdaySetAt: null,
    isMemberDay: false, isBirthdayToday: false, isBirthdayMonth: false, birthdayUsesLeft: 0,
  },
};
const FESTIVAL_CHRISTMAS = {
  config: { key: "christmas", name: "聖誕節", tag: "聖誕限定", badgeBg: "bg-red-100" },
  countdown: { state: "active", label: "聖誕節", daysLeft: 21, end: "2026-12-26" },
  currentTheme: "christmas", scheduledTheme: null, scheduleOverrides: {},
};
const CAMPAIGNS = { featuredCode: null, state: { isFreeTrial: false, discountPercent: 0 } };
const GIFT = { active: false };
const POPULAR = { tools: [] };
const SCHED_ACTIVE_NONE = { banners: [], announcements: [], featuredCode: null, themeSchedule: null };
const DISCOVERY_ALL = { quickSearchEnabled: true, mobilePointsChipEnabled: true, jobNotificationsEnabled: true };
const DISCOVERY_NO_CHIP = { quickSearchEnabled: true, mobilePointsChipEnabled: false, jobNotificationsEnabled: true };
const PINS = { enabled: true, maxPins: 8, pins: ["img-compress", "img-resize"] };
const NOTIFICATIONS = {
  notifications: [
    { id: "n1", type: "job", title: "圖片壓縮已完成", content: "你的圖片壓縮任務已完成，可以下載了。", isRead: false, createdAt: "2026-12-06T10:00:00.000Z" },
    { id: "n2", type: "quest", title: "每週任務可領取", content: "「使用 3 個工具」已達成，快來領 20 點。", isRead: false, createdAt: "2026-12-06T09:00:00.000Z" },
    { id: "n3", type: "system", title: "歡迎使用 FLUXKIT", content: "歡迎加入 FLUXKIT。", isRead: true, createdAt: "2026-12-05T09:00:00.000Z" },
  ],
  announcements: [],
};
const JOBS = {
  jobs: [
    { id: "j1", toolId: "img-compress", toolName: "圖片壓縮", category: "image", status: "completed", progress: 100, creditsCharged: 8, createdAt: "2026-12-06T09:00:00.000Z", inputNames: ["a.jpg"] },
    { id: "j2", toolId: "img-resize", toolName: "圖片尺寸調整", category: "image", status: "failed", progress: 0, creditsCharged: 0, createdAt: "2026-12-05T09:00:00.000Z", inputNames: [] },
  ],
  jobsList: { enabled: true, retentionDays: 30 },
};
const QUESTS = {
  enabled: true, weekKey: "2026-W49", monday: "2026-12-01", sunday: "2026-12-07",
  quests: [
    { id: "q1", title: "使用 3 個工具", description: "本週使用任意 3 個工具", rewardPoints: 20, current: 3, target: 3, done: true, claimed: false, pointsAwarded: null },
    { id: "q2", title: "完成 1 次簽到", description: "本週簽到 1 次", rewardPoints: 10, current: 0, target: 1, done: false, claimed: false, pointsAwarded: null },
  ],
};
const ONBOARDING = {
  enabled: true,
  steps: [
    { id: "s1", label: "完成一次工具處理", done: true },
    { id: "s2", label: "設定個人資料", done: false },
    { id: "s3", label: "領取每日簽到", done: false },
  ],
  allDone: false, bonusPoints: 0, bonusClaimed: false, canClaim: false,
};
const CHECKIN = { checkedIn: false, points: 10 };
const REFERRAL = { code: "TEST123", link: "https://fluxkit.example/r/TEST123", invitedCount: 0, earnedPoints: 0 };
const BIRTHDAY = { birthMonth: null, birthDay: null, isBirthdayMonth: false, isBirthdayToday: false, claimedThisYear: false, claimedPoints: null, monthPoints: 50, birthdayUsesLeft: 1 };

const GUEST_MOCKS = {
  "/api/auth/me": { status: 401, body: { error: "未登入" } },
  "/api/birthday": { status: 401, body: { error: "未登入" } },
  "/api/plans": { body: { plans: [] } },
  "/api/discovery-settings": { body: DISCOVERY_ALL },
  "/api/festival": { body: FESTIVAL_CHRISTMAS },
  "/api/campaigns": { body: CAMPAIGNS },
  "/api/gift": { body: GIFT },
  "/api/tools/popular": { body: POPULAR },
  "/api/jobs": { body: { jobs: [], jobsList: { enabled: true, retentionDays: 30 } } },
  "/api/schedules/active": { body: SCHED_ACTIVE_NONE },
};
const MEMBER_MOCKS = {
  ...GUEST_MOCKS,
  "/api/auth/me": { body: MEMBER_ME },
  "/api/discovery-settings": { body: DISCOVERY_ALL },
  "/api/pins": { body: PINS },
  "/api/notifications": { body: NOTIFICATIONS },
  "/api/jobs": { body: JOBS },
  "/api/quests": { body: QUESTS },
  "/api/onboarding": { body: ONBOARDING },
  "/api/checkin": { body: CHECKIN },
  "/api/referral": { body: REFERRAL },
  "/api/birthday": { body: BIRTHDAY },
};
const MEMBER_NO_CHIP_MOCKS = {
  ...MEMBER_MOCKS,
  "/api/discovery-settings": { body: DISCOVERY_NO_CHIP },
};

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = []; // { sessionId, text }
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
      if (m.method === "Runtime.consoleAPICalled" && m.params?.type === "error") {
        const text = (m.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
        this.consoleErrors.push({ sessionId: m.sessionId, text: text.slice(0, 500) });
      }
      if (m.method === "Runtime.exceptionThrown") {
        const d = m.params?.exceptionDetails;
        const text = d?.exception?.description || d?.text || "uncaught exception";
        this.consoleErrors.push({ sessionId: m.sessionId, text: `EXCEPTION: ${String(text).slice(0, 500)}` });
      }
      if (m.method === "Log.entryAdded" && m.params?.entry?.level === "error") {
        const text = m.params.entry.text || "";
        this.consoleErrors.push({ sessionId: m.sessionId, text: `LOG: ${text.slice(0, 300)} (${m.params.entry.url || ""})`.slice(0, 500) });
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
  const server = spawn("npm", ["run", "start", "--", "-p", "3101"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: "postgresql://user:pass@127.0.0.1:1/fluxkit" },
    stdio: "ignore",
  });
  try {
    let serverUp = false;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(BASE + "/");
        if (r.status) { serverUp = true; break; }
      } catch { /* not up yet */ }
      await sleep(1000);
    }
    if (!serverUp) throw new Error("production server did not come up on :3101");
    console.log(`server up on ${BASE} (chrome: ${CHROME})`);

    const chrome = spawn(CHROME, [
      "--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox",
      "--disable-gpu", "--user-data-dir=/tmp/fluxkit-cdp-new-features",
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
        if (r?.exceptionDetails) return { error: r.exceptionDetails.text || r.exceptionDetails.exception?.description || "evaluate error" };
        return { value: r?.result?.value };
      }

      // 真實鍵盤事件（Ctrl+K / Enter / Esc 走瀏覽器可信事件，不是合成 JS 事件）。
      async function key(sessionId, k, code, keyCode, modifiers = 0) {
        const base = { type: "keyDown", key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers };
        await cdp.send("Input.dispatchKeyEvent", base, sessionId);
        await sleep(60);
        await cdp.send("Input.dispatchKeyEvent", { ...base, type: "keyUp" }, sessionId);
        await sleep(150);
      }
      const ctrlK = (s) => key(s, "k", "KeyK", 75, 2);
      const pressEnter = (s) => key(s, "Enter", "Enter", 13, 0);
      const pressEsc = (s) => key(s, "Escape", "Escape", 27, 0);

      const T = () => "document.body.innerText";
      const noOverflow = (w) => `(() => { const sw = document.documentElement.scrollWidth; return sw <= ${w} ? true : "scrollWidth=" + sw + "（超過 " + ${w} + "px " + (sw - ${w}) + "px）"; })()`;
      const paletteInput = 'div[role="dialog"] input[aria-label="搜尋工具"]';
      const paletteOpen = `!!document.querySelector('div[role="dialog"]')`;
      // React 受控輸入：用原生 setter 設值＋派 input 事件，否則 onChange 收不到。
      const setVal = (selector, value) => `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return "找不到欄位"; const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); return el.value === ${JSON.stringify(value)}; })()`;

      // 輪詢一個表達式直到 true（預設 10 秒），回傳 [ok, 最後的值]。
      async function poll(sessionId, expr, timeoutMs = 10000) {
        const deadline = Date.now() + timeoutMs;
        let last = "";
        while (Date.now() < deadline) {
          const { value, error } = await evaljs(sessionId, expr);
          last = error || String(value);
          if (value === true) return [true, last];
          await sleep(400);
        }
        return [false, last];
      }

      async function runScenario({ name, url, width, height, mocks, waitFor, checks = [], actions = [] }) {
        const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
        const errorsBefore = cdp.consoleErrors.length;
        const helpers = {
          sessionId, sleep, poll: (expr, ms) => poll(sessionId, expr, ms),
          goto: async (u) => {
            await cdp.send("Page.navigate", { url: BASE + u }, sessionId);
            // 只看文字不夠：頁首 logo 的「FLUXKIT」每個頁面都有，必須同時確認 pathname。
            return poll(sessionId, `location.pathname === ${JSON.stringify(u)} && document.body.innerText.includes(${JSON.stringify(waitFor)})`, 15000);
          },
          ctrlK: () => ctrlK(sessionId),
          pressEnter: () => pressEnter(sessionId),
          pressEsc: () => pressEsc(sessionId),
        };
        try {
          await cdp.send("Page.enable", {}, sessionId);
          await cdp.send("Runtime.enable", {}, sessionId);
          await cdp.send("Log.enable", {}, sessionId);
          await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
          await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
            source: `window.__FLUXKIT_MOCKS__ = ${JSON.stringify(mocks)};`,
          }, sessionId);
          await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
            source: `(() => { const REAL = window.fetch.bind(window); window.fetch = (input, init) => { const url = typeof input === "string" ? input : (input && input.url) || ""; const mocks = window.__FLUXKIT_MOCKS__ || {}; for (const prefix of Object.keys(mocks)) { if (url.includes(prefix)) { const m = mocks[prefix]; return Promise.resolve(new Response(JSON.stringify(m.body), { status: m.status ?? 200, headers: { "Content-Type": "application/json" } })); } } return REAL(input, init); }; })();`,
          }, sessionId);
          await cdp.send("Page.navigate", { url: BASE + url }, sessionId);
          const [ready] = await poll(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(waitFor)}) : false`, 15000);
          check(`${name}: 頁面載入（出現「${waitFor}」）`, ready);
          await sleep(1200);
          for (const [label, expr] of checks) {
            const { value, error } = await evaljs(sessionId, expr);
            check(`${name}: ${label}`, value === true, error || (typeof value === "string" ? value.slice(0, 200) : String(value)));
          }
          // 互動步驟：每步只跑一次，內部自己輪詢；回傳 true 或失敗原因字串。
          for (const [label, step] of actions) {
            let ok = false;
            let detail = "";
            try {
              const v = await step(evaljs, helpers);
              if (v === true) ok = true;
              else detail = typeof v === "string" ? v : String(v);
            } catch (e) { detail = String(e).slice(0, 200); }
            check(`${name}: ${label}`, ok, detail.slice(0, 200));
          }
        } finally {
          await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
        }
        // Console 錯誤歸因：只看這個 scenario 期間、屬於這個 target 的錯誤；
        // 純資源載入失敗（LOG: Failed to load resource）不算 JS 錯誤。
        const errs = cdp.consoleErrors.slice(errorsBefore)
          .filter((e) => e.sessionId === sessionId && !e.text.startsWith("LOG:"));
        const NEW_CODE = ["CommandPalette", "NotificationBell", "MemberHome", "JobsList", "QuestsSection", "OnboardingChecklist", "usePins", "useDiscoverySettings", "quick-search", "PinButton", "discovery-settings", "pins", "quests", "onboarding", "notifications"];
        const implicating = errs.filter((e) => NEW_CODE.some((k) => e.text.includes(k)));
        check(
          `${name}: 無新元件造成的 console 錯誤`,
          implicating.length === 0,
          errs.length === 0 ? "" : `共 ${errs.length} 則：${errs.map((e) => e.text).join(" | ").slice(0, 400)}`,
        );
      }

      // ===== 前提探測：server component 頁面在沙箱能不能跑 =====
      let dashStatus = 0;
      try { dashStatus = (await fetch(BASE + "/dashboard")).status; } catch { dashStatus = 0; }
      const dashOk = dashStatus === 200;
      if (!dashOk) {
        console.log(`SKIP  Dashboard 場景：/dashboard 回 ${dashStatus}（沙箱沒有 Postgres，dashboard layout 的 ensureSeed()/getCurrentUser() 過不了；會 500 或轉 /login）。上線後用 Wei 的登入在真站上驗。`);
      }
      let adminStatus = 0;
      try { adminStatus = (await fetch(BASE + "/admin/features")).status; } catch { adminStatus = 0; }
      if (adminStatus !== 200) {
        console.log(`SKIP  管理員場景 /admin/features：回 ${adminStatus}（沙箱沒有 Postgres，admin layout 的 DB 驗證過不了，連舊的 /admin 也一樣 500）。上線後用 Wei 的管理員登入在真站上驗。`);
      } else {
        console.log(`NOTE  /admin/features 居然回 200——沙箱無管理員 session，管理員場景仍不跑（看到的只會是登入頁或錯誤頁，不是真的功能驗證）。`);
      }

      // ===== A. 訪客首頁 1440：Ctrl+K 快速搜尋 =====
      await runScenario({
        name: "A Ctrl+K 快速搜尋 1440", url: "/", width: 1440, height: 900,
        mocks: GUEST_MOCKS, waitFor: "FLUXKIT",
        checks: [
          ["無水平溢出", noOverflow(1440)],
          ["桌機搜尋輸入框存在", `!!document.querySelector('header input[placeholder="搜尋工具…"]')`],
          ["手機搜尋按鈕在 1440 不可見（md:hidden，設計如此）", `(() => { const b = document.querySelector('button[aria-label="搜尋工具"]'); return !b || b.getClientRects().length === 0; })()`],
        ],
        actions: [
          ["按 Ctrl+K 開啟選單", async (ev, h) => {
            // 先等探索開關載入（頁首搜尋按鈕掛上 DOM 才代表快捷鍵已監聽）。
            const [ready] = await h.poll(`!!document.querySelector('button[aria-label="搜尋工具"]')`);
            if (!ready) return "探索開關未載入，搜尋按鈕沒出現";
            await h.ctrlK();
            const [open] = await h.poll(paletteOpen);
            return open ? true : "按 Ctrl+K 後選單沒開";
          }],
          ["輸入「圖片」出現結果（含圖片壓縮）", async (ev, h) => {
            const { value } = await ev(h.sessionId, setVal(paletteInput, "圖片"));
            if (value !== true) return "找不到選單輸入框";
            const [ok] = await h.poll(`${T()}.includes("圖片壓縮") && ${T()}.includes("找到")`);
            return ok ? true : "輸入「圖片」後沒出現結果";
          }],
          ["輸入 resize（英文 id）出現圖片尺寸調整", async (ev, h) => {
            await ev(h.sessionId, setVal(paletteInput, "resize"));
            const [ok] = await h.poll(`${T()}.includes("圖片尺寸調整")`);
            return ok ? true : "輸入 resize 後沒出現圖片尺寸調整";
          }],
          ["輸入「圖片」後按 Enter 前往工具頁", async (ev, h) => {
            await ev(h.sessionId, setVal(paletteInput, "圖片"));
            const [ok] = await h.poll(`${T()}.includes("圖片壓縮")`);
            if (!ok) return "結果沒出現，無法按 Enter";
            await ev(h.sessionId, `document.querySelector(${JSON.stringify(paletteInput)}).focus()`);
            await h.pressEnter();
            const [nav] = await h.poll(`location.pathname.startsWith("/tools/image/")`);
            if (!nav) return `按 Enter 後網址沒變（仍在 ${await ev(h.sessionId, "location.pathname").then((r) => r.value)})`;
            const [closed] = await h.poll(`!${paletteOpen}`);
            return closed ? true : "已導向工具頁，但選單沒關";
          }],
          ["回首頁再按 Ctrl+K 開啟、Esc 關閉", async (ev, h) => {
            const [back] = await h.goto("/");
            if (!back) return "回首頁失敗（pathname 沒回到 /）";
            // 等 hydration＋探索開關載入（搜尋按鈕掛上 DOM 才代表快捷鍵已監聽），
            // 否則按鍵會在頁面還沒準備好時丟失。
            const [ready] = await h.poll(`!!document.querySelector('button[aria-label="搜尋工具"]')`);
            if (!ready) return "回首頁後探索開關未載入";
            await sleep(800);
            await h.ctrlK();
            const [open] = await h.poll(paletteOpen);
            if (!open) return "回首頁後按 Ctrl+K 選單沒開";
            await h.pressEsc();
            const [closed] = await h.poll(`!${paletteOpen}`);
            return closed ? true : "按 Esc 後選單沒關";
          }],
        ],
      });

      // ===== B. 手機 390 登入首頁：點數 chip＋搜尋按鈕＋通知鈴鐺 =====
      await runScenario({
        name: "B 手機登入首頁 390", url: "/", width: 390, height: 844,
        mocks: MEMBER_MOCKS, waitFor: "歡迎回來",
        checks: [
          ["無水平溢出", noOverflow(390)],
          ["頁首右側叢集右緣（定位溢出源）", `(() => { const c = document.querySelector("header div.ml-auto"); if (!c) return "找不到頁首叢集"; const r = c.getBoundingClientRect(); return r.right <= 390 ? true : "右緣=" + Math.round(r.right) + "px，超出 " + Math.round(r.right - 390) + "px"; })()`],
          ["手機點數 chip 可見且只有數字（錢幣圖示＋250，不寫「點」）", `(() => { const links = [...document.querySelectorAll('a[aria-label^="點數餘額"]')].filter(a => a.className.includes("sm:hidden")); if (links.length !== 1) return "手機 chip 連結數量=" + links.length; const a = links[0]; if (a.getClientRects().length === 0) return "手機 chip 不可見"; const t = a.textContent.trim(); return t === "250" ? true : "chip 文字=" + JSON.stringify(t); })()`],
          ["手機搜尋按鈕可見", `(() => { const b = document.querySelector('button[aria-label="搜尋工具"]'); return !!b && b.getClientRects().length > 0; })()`],
          ["通知鈴鐺出現，未讀徽章 2", `(() => { const b = document.querySelector('button[aria-label="通知"]'); if (!b) return "找不到鈴鐺"; return b.textContent.includes("2") ? true : "徽章文字=" + JSON.stringify(b.textContent); })()`],
        ],
        actions: [
          ["點頁首搜尋按鈕開啟選單", async (ev, h) => {
            await ev(h.sessionId, `document.querySelector('button[aria-label="搜尋工具"]').click()`);
            const [open] = await h.poll(paletteOpen);
            return open ? true : "點搜尋按鈕後選單沒開";
          }],
          ["輸入 resize 出現圖片尺寸調整", async (ev, h) => {
            await ev(h.sessionId, setVal(paletteInput, "resize"));
            const [ok] = await h.poll(`${T()}.includes("圖片尺寸調整")`);
            return ok ? true : "輸入 resize 後沒出現結果";
          }],
          ["按 Esc 關閉選單", async (ev, h) => {
            await h.pressEsc();
            const [closed] = await h.poll(`!${paletteOpen}`);
            return closed ? true : "按 Esc 後選單沒關";
          }],
          ["點通知鈴鐺開下拉，看到通知與全部標為已讀", async (ev, h) => {
            await ev(h.sessionId, `document.querySelector('button[aria-label="通知"]').click()`);
            const [ok] = await h.poll(`${T()}.includes("圖片壓縮已完成") && ${T()}.includes("全部標為已讀")`);
            return ok ? true : "下拉沒出現通知或全部標為已讀";
          }],
          ["點全部標為已讀後徽章消失", async (ev, h) => {
            await ev(h.sessionId, `(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("全部標為已讀")); if (b) b.click(); return true; })()`);
            const [ok] = await h.poll(`(() => { const b = document.querySelector('button[aria-label="通知"]'); return b && b.textContent.trim() === ""; })()`);
            return ok ? true : "標為已讀後徽章還在";
          }],
        ],
      });

      // ===== B2. 手機 390：點數 chip 功能關閉時 chip 消失 =====
      await runScenario({
        name: "B2 手機 chip 關閉 390", url: "/", width: 390, height: 844,
        mocks: MEMBER_NO_CHIP_MOCKS, waitFor: "歡迎回來",
        checks: [
          ["無水平溢出", noOverflow(390)],
          ["手機點數 chip 消失", `(() => { const links = [...document.querySelectorAll('a[aria-label^="點數餘額"]')].filter(a => a.className.includes("sm:hidden") && a.getClientRects().length > 0); return links.length === 0 ? true : "仍有可見 chip：" + links.length; })()`],
          ["通知鈴鐺仍在（只關 chip 不影響鈴鐺）", `!!document.querySelector('button[aria-label="通知"]')`],
        ],
      });

      // ===== C. 登入首頁 1440：我的收藏（置頂） =====
      await runScenario({
        name: "C 登入首頁收藏 1440", url: "/", width: 1440, height: 900,
        mocks: MEMBER_MOCKS, waitFor: "歡迎回來",
        checks: [
          ["無水平溢出", noOverflow(1440)],
          ["「我的收藏」區塊出現", `${T()}.includes("我的收藏")`],
          ["收藏列出圖片壓縮與圖片尺寸調整", `${T()}.includes("圖片壓縮") && ${T()}.includes("圖片尺寸調整")`],
          ["通知鈴鐺出現，未讀徽章 2", `(() => { const b = document.querySelector('button[aria-label="通知"]'); return !!b && b.textContent.includes("2"); })()`],
        ],
      });

      // ===== D. Dashboard 1440：工作＋每週任務＋新手導覽（前提通過才跑） =====
      if (dashOk) {
        await runScenario({
          name: "D Dashboard 1440", url: "/dashboard", width: 1440, height: 900,
          mocks: MEMBER_MOCKS, waitFor: "會員總覽",
          checks: [
            ["無水平溢出", noOverflow(1440)],
            ["「我的工作」出現，列出圖片壓縮（已完成）", `${T()}.includes("我的工作") && ${T()}.includes("圖片壓縮") && ${T()}.includes("已完成")`],
            ["「每週任務」出現，題目與進度 3/3", `${T()}.includes("每週任務") && ${T()}.includes("使用 3 個工具") && ${T()}.includes("3/3")`],
            ["已達成任務出現「領取獎勵」按鈕", `!![...document.querySelectorAll("button")].find(b => b.textContent.includes("領取獎勵"))`],
            ["「新手導覽」出現，步驟與完成數 1/3", `${T()}.includes("新手導覽") && ${T()}.includes("完成一次工具處理") && ${T()}.includes("1/3")`],
          ],
        });
      }
    } finally {
      chrome.kill();
    }
  } finally {
    server.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `, ${failed.length} FAILED` : ""}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
