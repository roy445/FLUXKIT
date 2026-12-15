// CDP verification for text-AI usage pricing (2026-12-15):
// AI 文案 / 字幕檔翻譯 / AI OCR 依實際用量計價，使用者介面只顯示點數。
// 真實流程：production server + 本機 Postgres + mock NVIDIA（usage 可控）。
// 前置：
//   1. mock：node scripts/mock-nvidia.mjs 18081
//   2. app：DATABASE_URL=... NVIDIA_API_KEY=test-key-123 \
//      NVIDIA_API_BASE_URL=http://127.0.0.1:18081 \
//      NVIDIA_INTEGRATE_BASE_URL=http://127.0.0.1:18081 npm run start -- -p 3106
//   3. 本腳本：DATABASE_URL=... node scripts/cdp-ai-token-pricing.mjs [baseUrl]
// 驗證：執行前預估點數、完成後實際點數 = 公式、500k 用量 → 上限 150 點、
// AI 失敗不扣點、公開頁面無 token 字眼、1440/390 無水平溢出、零頁面錯誤。
// 低餘額情境（2026-12-15 預扣修正）：餘額剛好等於預估（10 點）可跑小工作、
// 巨大用量+低餘額最多扣光餘額且差額免除記錄後台、餘額<預估才 402、
// 失敗全額退款。
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import pg from "pg";

const BASE = process.argv[2] ?? "http://127.0.0.1:3106";
const MOCK = process.env.MOCK_NVIDIA_URL ?? "http://127.0.0.1:18081";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9237;
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures-token-pricing`;
mkdirSync(TEST_DIR, { recursive: true });

// 真實 PNG fixture（純 JS，與 cdp-ai-model-fix 相同作法）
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
writeFileSync(
  `${TEST_DIR}/sample.srt`,
  "1\n00:00:01,000 --> 00:00:03,000\nHello world\n\n2\n00:00:03,500 --> 00:00:05,000\nThis is a test\n\n3\n00:00:05,500 --> 00:00:07,000\nThank you\n",
);

const results = [];
function check(name, ok, detail = "") { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); }

async function mockPost(path, body) {
  await fetch(`${MOCK}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}
const setUsage = (total) =>
  mockPost("/__mock__/usage", {
    usage: total === null ? null : { prompt_tokens: Math.floor(total * 0.75), completion_tokens: total - Math.floor(total * 0.75), total_tokens: total },
  });

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } }; }
  send(method, params = {}, sessionId) { const id = ++this.id;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }); }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("需要 DATABASE_URL（與 app server 相同）");
  // 註冊測試使用者並把餘額補到 1000（驗證足額補扣與上限 150）
  const email = `cdp-token-${Date.now()}@test.local`;
  const password = "cdp-test-password-1";
  const reg = await fetch(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ email, password, name: "CDP 測試" }),
  });
  if (!reg.ok) throw new Error(`註冊失敗 ${reg.status}: ${await reg.text()}`);
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(
    "update credit_wallets set balance = 1000 where user_id = (select id from users where email = $1)",
    [email],
  );

  const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox",
    "--disable-gpu", "--disable-dev-shm-usage",
    "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-token-pricing")], { stdio: "ignore" });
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
      await cdp.send("Network.enable", {}, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width < 500 }, sessionId);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `window.__PAGE_ERRORS__ = []; window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message)));`,
      }, sessionId);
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
        text: document.body ? document.body.innerText : "",
      })`);
      return value;
    }
    async function balance(sessionId) {
      const { value } = await evaljs(sessionId, `fetch("/api/auth/me").then(r => r.json()).then(d => d.user.balance)`);
      return value;
    }
    function checkCommon(tag, st) {
      check(`${tag}：無頁面錯誤、無水平溢出`, st.errors === 0 && st.scrollW <= st.innerW + 1,
        `errors=${st.errors} scrollW=${st.scrollW} innerW=${st.innerW}`);
      check(`${tag}：公開頁面無 token/模型字眼`, !/token|FLUX\.|Klein|Nemotron|NVIDIA|Qwen/i.test(st.text));
    }
    async function login(sessionId, em = email) {
      await evaljs(sessionId, `fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: ${JSON.stringify(em)}, password: ${JSON.stringify(password)} }) }).then(r => r.status)`);
    }
    async function fillTopic(sessionId) {
      await evaljs(sessionId, `(() => {
        const el = document.querySelector('[data-testid="copywrite-topic"]');
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, "新開的咖啡店");
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
    }

    for (const width of [1440, 390]) {
      await mockPost("/__mock__/reset");
      // ---- AI 文案：預估 → 實際 40 點（4000 用量）→ 上限 150（500k）→ 失敗不扣 ----
      {
        const p = await openPage("/tools/document/doc-ai-copy", width);
        await login(p.sessionId);
        await cdp.send("Page.navigate", { url: `${BASE}/tools/document/doc-ai-copy` }, p.sessionId);
        const ready = await waitFor(p.sessionId, "文案主題");
        check(`doc-ai-copy ${width}：頁面就緒`, ready);
        if (ready) {
          await evaljs(p.sessionId, `(() => {
            const el = document.querySelector('[data-testid="copywrite-topic"]');
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, "新開的咖啡店");
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
          })()`);
          const estShown = await waitFor(p.sessionId, "預估約", 15000);
          check(`doc-ai-copy ${width}：執行前顯示預估點數`, estShown);
          const before = await balance(p.sessionId);
          await setUsage(4000);
          await clickButton(p.sessionId, "產生文案");
          const done = await waitFor(p.sessionId, "實際扣除 40 點", 60000);
          const after = await balance(p.sessionId);
          check(`doc-ai-copy ${width}：實際扣除 40 點（公式）`, done && before - after === 40,
            `before=${before} after=${after}`);
          // 上限：500k 用量 → 150 點
          await setUsage(500000);
          await clickButton(p.sessionId, "重新生成");
          const capped = await waitFor(p.sessionId, "實際扣除 150 點", 60000);
          const afterCap = await balance(p.sessionId);
          check(`doc-ai-copy ${width}：巨大用量上限 150 點`, capped && after - afterCap === 150,
            `before=${after} after=${afterCap}`);
          // 失敗不扣點
          await mockPost("/__mock__/fail500", { path: "/v1/chat/completions", count: 20 });
          await clickButton(p.sessionId, "重新生成");
          const failed = await waitFor(p.sessionId, "沒有扣點", 90000);
          const afterFail = await balance(p.sessionId);
          check(`doc-ai-copy ${width}：AI 失敗不扣點`, failed && afterFail === afterCap,
            `before=${afterCap} after=${afterFail}`);
          await mockPost("/__mock__/reset");
          checkCommon(`doc-ai-copy ${width}`, await pageState(p.sessionId));
        }
        await closePage(p);
      }
      // ---- 字幕檔翻譯：預估 → 實際 40 點 ----
      {
        const p = await openPage("/tools/video/vid-subtitle-translate", width);
        await login(p.sessionId);
        await cdp.send("Page.navigate", { url: `${BASE}/tools/video/vid-subtitle-translate` }, p.sessionId);
        const ready = await waitFor(p.sessionId, "上傳字幕檔");
        check(`vid-subtitle-translate ${width}：頁面就緒`, ready);
        if (ready) {
          await uploadFile(p.sessionId, `${TEST_DIR}/sample.srt`);
          const estShown = await waitFor(p.sessionId, "預估約", 15000);
          check(`vid-subtitle-translate ${width}：執行前顯示預估點數`, estShown);
          const before = await balance(p.sessionId);
          await setUsage(4000);
          await clickButton(p.sessionId, "開始翻譯");
          const done = await waitFor(p.sessionId, "實際扣除 40 點", 60000);
          const after = await balance(p.sessionId);
          check(`vid-subtitle-translate ${width}：實際扣除 40 點（公式）`, done && before - after === 40,
            `before=${before} after=${after}`);
          checkCommon(`vid-subtitle-translate ${width}`, await pageState(p.sessionId));
        }
        await closePage(p);
      }
      // ---- AI OCR：預估 → 實際 25 點（2500 用量）----
      {
        const p = await openPage("/tools/image/img-ocr", width);
        await login(p.sessionId);
        await cdp.send("Page.navigate", { url: `${BASE}/tools/image/img-ocr` }, p.sessionId);
        const ready = await waitFor(p.sessionId, "AI 模式");
        check(`img-ocr ${width}：頁面就緒`, ready);
        if (ready) {
          await uploadFile(p.sessionId, `${TEST_DIR}/scene.png`);
          await sleep(500);
          await clickButton(p.sessionId, "AI 模式");
          const estShown = await waitFor(p.sessionId, "預估約", 15000);
          check(`img-ocr ${width}：執行前顯示預估點數`, estShown);
          const before = await balance(p.sessionId);
          await setUsage(2500);
          await clickButton(p.sessionId, "開始 AI 處理");
          const done = await waitFor(p.sessionId, "實際扣除 25 點", 60000);
          const after = await balance(p.sessionId);
          check(`img-ocr ${width}：實際扣除 25 點（公式）`, done && before - after === 25,
            `before=${before} after=${after}`);
          checkCommon(`img-ocr ${width}`, await pageState(p.sessionId));
        }
        await closePage(p);
      }
    }

    // ---- 低餘額使用者：預扣預估價（餘額 ≥ 預估即可執行）----
    const lowEmail = `cdp-token-low-${Date.now()}@test.local`;
    const lowReg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ email: lowEmail, password, name: "CDP 低餘額" }),
    });
    if (!lowReg.ok) throw new Error(`低餘額使用者註冊失敗 ${lowReg.status}: ${await lowReg.text()}`);
    const setLowBalance = (n) =>
      pool.query(
        "update credit_wallets set balance = $2 where user_id = (select id from users where email = $1)",
        [lowEmail, n],
      );
    for (const width of [1440, 390]) {
      await mockPost("/__mock__/reset");
      const p = await openPage("/tools/document/doc-ai-copy", width);
      await login(p.sessionId, lowEmail);
      async function reloadCopywrite() {
        await cdp.send("Page.navigate", { url: `${BASE}/tools/document/doc-ai-copy` }, p.sessionId);
        await waitFor(p.sessionId, "文案主題");
        await fillTopic(p.sessionId);
        return waitFor(p.sessionId, "預估約 10 點", 15000);
      }
      // (a) 餘額剛好等於預估 10 點：小工作（700 用量）可跑完、扣 10 點
      await setLowBalance(10);
      const estA = await reloadCopywrite();
      await setUsage(700);
      await clickButton(p.sessionId, "產生文案");
      const doneA = await waitFor(p.sessionId, "實際扣除 10 點", 60000);
      const balA = await balance(p.sessionId);
      check(`低餘額 ${width}：餘額=預估 10 點可跑小工作`, estA && doneA && balA === 0,
        `est=${estA} done=${doneA} balance=${balA}`);
      // (b) 巨大用量（應收上限 150）+ 餘額 10：最多扣 10、餘額歸零不負數
      await setLowBalance(10);
      await reloadCopywrite();
      await setUsage(500000);
      await clickButton(p.sessionId, "產生文案");
      const doneB = await waitFor(p.sessionId, "實際扣除 10 點", 60000);
      const balB = await balance(p.sessionId);
      check(`低餘額 ${width}：巨大用量最多扣光餘額、差額免除`, doneB && balB === 0,
        `done=${doneB} balance=${balB}`);
      // (d) 餘額 5 < 預估 10：402、不扣點（伺服器端直接驗證）
      await setLowBalance(5);
      await reloadCopywrite();
      const { value: status402 } = await evaljs(p.sessionId,
        `fetch("/api/ai/copywrite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: "新開的咖啡店", type: "social", tone: "warm", length: "medium" }) }).then(r => r.status)`);
      const balD = await balance(p.sessionId);
      check(`低餘額 ${width}：餘額<預估才回 402 且不扣點`, status402 === 402 && balD === 5,
        `status=${status402} balance=${balD}`);
      // (e) AI 失敗：預扣全額退款
      await setLowBalance(10);
      await reloadCopywrite();
      await mockPost("/__mock__/fail500", { path: "/v1/chat/completions", count: 20 });
      await clickButton(p.sessionId, "產生文案");
      const failedE = await waitFor(p.sessionId, "沒有扣點", 90000);
      const balE = await balance(p.sessionId);
      check(`低餘額 ${width}：AI 失敗預扣全額退款`, failedE && balE === 10,
        `failed=${failedE} balance=${balE}`);
      await mockPost("/__mock__/reset");
      checkCommon(`低餘額 doc-ai-copy ${width}`, await pageState(p.sessionId));
      await closePage(p);
    }
    // 免除差額只記錄後台（ai_usage），使用者帳本不出現免除字眼、餘額不曾為負
    const lowUsage = await pool.query(
      `select total_tokens, credits_charged, error from ai_usage
       where user_id = (select id from users where email = $1) and status = 'success' order by created_at`,
      [lowEmail],
    );
    check("ai_usage：差額免除有記錄（應收 150、僅收 10、免除 140）",
      lowUsage.rows.some((r) => r.total_tokens === 500000 && r.credits_charged === 10 &&
        (r.error ?? "").includes("結算差額免除") && (r.error ?? "").includes("免除 140 點")),
      JSON.stringify(lowUsage.rows));
    const lowTx = await pool.query(
      `select note, amount, balance_after from credit_transactions
       where user_id = (select id from users where email = $1) order by created_at`,
      [lowEmail],
    );
    check("低餘額帳本：只寫實際點數、無免除/token 字眼、餘額永不為負",
      lowTx.rows.every((r) => !/免除|token/i.test(r.note ?? "") && r.balance_after >= 0),
      lowTx.rows.map((r) => `${r.note} (${r.amount} → ${r.balance_after})`).join(" | "));

    // ---- 帳本與用量紀錄（後台資料）：點數正確、token 數有記錄 ----
    const tx = await pool.query(
      `select note, amount from credit_transactions
       where user_id = (select id from users where email = $1) order by created_at`,
      [email],
    );
    const notes = tx.rows.map((r) => r.note ?? "");
    check("帳本：結算備註只寫點數、無 token 字眼",
      notes.some((n) => n.includes("結算：實際 40 點")) && notes.every((n) => !/token/i.test(n)),
      notes.join(" | "));
    const usageRows = await pool.query(
      `select tool_id, total_tokens, credits_charged from ai_usage
       where user_id = (select id from users where email = $1) and status = 'success' order by created_at`,
      [email],
    );
    check("ai_usage：token 數與扣點有記錄（後台查看）",
      usageRows.rows.some((r) => r.total_tokens === 4000 && r.credits_charged === 40) &&
        usageRows.rows.some((r) => r.total_tokens === 500000 && r.credits_charged === 150),
      JSON.stringify(usageRows.rows));
  } finally {
    chrome.kill();
    await pool.end().catch(() => {});
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nCDP ai-token-pricing: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
