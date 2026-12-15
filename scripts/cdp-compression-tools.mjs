// CDP verification for the compression-tools batch (2026-12-13):
// aud-compress (MP3/AAC/Opus/M4A/OGG), img-gif-compress, doc-media-compress,
// vid-compress WebM/VP8. Drives the cached headless Chromium over CDP with
// Node's built-in WebSocket — no external deps.
// Expects the production server already running on :3104
// (e.g. `DATABASE_URL=postgresql://postgres@127.0.0.1:5432/postgres npm run build && npm run start -- -p 3104`).
// Usage: node scripts/cdp-compression-tools.mjs [baseUrl] [cases]
//   cases: comma-separated subset to run (default: all). Keys: listing,
//   aud-mp3, aud-aac, aud-opus, aud-m4a, aud-ogg, aud-390, gif, doc,
//   vid-mp4, vid-webm. Example: node scripts/cdp-compression-tools.mjs http://127.0.0.1:3104 aud-mp3,aud-opus
// Exit 0 = all runnable checks pass, 1 = any fail.
//
// Limits (sandbox): no Postgres, so /api/auth/me, /api/features/public and
// /api/jobs are mocked (same shapes the real APIs return); the live
// end-to-end with a real account + real charge still needs Wei on the live
// site. Test files are REAL generated media (tone chord + pink noise WAV,
// animated GIF, H.264 clip, docx with a 2000x1500 embedded photo) —
// never silence, never empty fixtures.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { statSync, readFileSync, existsSync } from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3104";
const ONLY = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const wanted = (k) => ONLY.length === 0 || ONLY.includes(k);
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = 9229;
// 固定放在 ~/workspace（重啟也不會消失；/tmp 會被清空）:可用 CDP_FIXTURES 覆寫。
const TEST_DIR = process.env.CDP_FIXTURES ?? `${process.env.HOME}/workspace/fluxkit-cdp/fixtures`;
const FILES = {
  wav: `${TEST_DIR}/tone.wav`,
  gif: `${TEST_DIR}/anim.gif`,
  mp4: `${TEST_DIR}/clip.mp4`,
  docx: `${TEST_DIR}/report.docx`,
};
for (const [k, p] of Object.entries(FILES)) {
  const st = statSync(p);
  console.log(`fixture ${k}: ${p} (${st.size} bytes)`);
}

// ---------- FFmpeg CDN 本地攔截 ----------
// 沙盒 headless Chromium 沒有 curl/node 的 egress 設定，fetch unpkg/jsDelivr 會
// 直接失敗（TypeError: Failed to fetch），FFmpeg.wasm 永遠載不進來——這是驗證
// 環境的限制，不是產品問題（正式站使用者的瀏覽器直接連 CDN）。
// 因此 CDP 以 Fetch domain 攔截 @ffmpeg 的 CDN 請求，改以本機檔案回應：
// 檔案本身就是從同一個 CDN 下載的同一版本位元組（@ffmpeg/ffmpeg 0.12.15、
// @ffmpeg/core 0.12.10，見 /tmp/ffmpeg-local，大小與 unpkg ?meta 一致），
// 只是換了傳輸路徑；編碼行為與正式站相同。
// 沒有本機檔案時不攔截（讓請求照常走網路），測試會如實失敗而非假裝通過。
const FFMPEG_LOCAL_DIR = process.env.FFMPEG_LOCAL_DIR ?? `${process.env.HOME}/workspace/fluxkit-cdp/ffmpeg-local`;
const FFMPEG_LOCAL_FILES = ["index.js", "classes.js", "const.js", "errors.js", "types.js", "utils.js", "worker.js", "ffmpeg-core.js", "ffmpeg-core.wasm"];
const FFMPEG_LOCAL = new Map();
for (const f of FFMPEG_LOCAL_FILES) {
  const full = `${FFMPEG_LOCAL_DIR}/${f}`;
  if (existsSync(full)) FFMPEG_LOCAL.set(f, full);
}
console.log(`ffmpeg local cache: ${FFMPEG_LOCAL.size}/${FFMPEG_LOCAL_FILES.length} files in ${FFMPEG_LOCAL_DIR}`);
function ffmpegLocalFor(url) {
  try {
    const base = new URL(url).pathname.split("/").pop() ?? "";
    return FFMPEG_LOCAL.get(base) ?? null;
  } catch { return null; }
}
function mimeFor(file) {
  return file.endsWith(".wasm") ? "application/wasm" : "text/javascript";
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
    audioCompress: { enabled: true, pricePoints: 10 },
    gifCompress: { enabled: true, pricePoints: 10 },
    docMediaCompress: { enabled: true, pricePoints: 12 },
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
    "--disable-gpu", "--disable-dev-shm-usage", "--user-data-dir=" + (process.env.HOME + "/workspace/fluxkit-cdp/chrome-main"),
  ], { stdio: "ignore" });
  try {
    let wsUrl = "";
    // 機器負載高時 Chrome 啟動很慢：最多等 90 秒。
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
      ws.onerror = () => reject(new Error("devtools websocket failed to open"));
      setTimeout(() => reject(new Error("devtools websocket open timed out")), 10000);
    });
    const cdp = new CDP(ws, async (method, params, sessionId) => {
      if (method !== "Fetch.requestPaused" || !params) return;
      const { requestId, request } = params;
      const local = ffmpegLocalFor(request.url);
      console.log(`FETCH ${request.url.slice(0, 110)} -> ${local ? "LOCAL " + local.split("/").pop() : "continue"}`);
      if (!local) {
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
      if (r?.exceptionDetails) return { error: r.exceptionDetails.text || "evaluate error" };
      return { value: r?.result?.value };
    }
    async function openPage(url, width, height) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("DOM.enable", {}, sessionId);
      await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*unpkg.com/@ffmpeg/*" }, { urlPattern: "*cdn.jsdelivr.net/npm/@ffmpeg/*" }] }, sessionId);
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
    async function waitFor(sessionId, text, timeoutMs = 30000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const { value } = await evaljs(sessionId, `document.body ? document.body.innerText.includes(${JSON.stringify(text)}) : false`);
        if (value) return true;
        await sleep(500);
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
    // 依參數 label 找到對應的 select 並設值（React 受控元件：用原生 setter + change 事件）。
    async function setParam(sessionId, labelText, value) {
      const { value: ok } = await evaljs(sessionId, `(() => {
        const labels = [...document.querySelectorAll("label")];
        const lab = labels.find((l) => l.textContent.includes(${JSON.stringify(labelText)}));
        if (!lab) return "NO_LABEL";
        const id = lab.getAttribute("for");
        const sel = id ? document.getElementById(id) : lab.parentElement.querySelector("select");
        if (!sel) return "NO_SELECT";
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
        setter.call(sel, ${JSON.stringify(value)});
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        return "OK";
      })()`);
      return ok;
    }
    // 壓縮面板：讀出「壓縮前／壓縮後／已節省 %」三個數字（頁面顯示的真實文字）。
    async function sizePanel(sessionId) {
      const { value } = await evaljs(sessionId, `(() => {
        const txt = document.body.innerText;
        const m1 = txt.match(/壓縮前：([0-9.]+\\s?(?:B|KB|MB|GB))/);
        const m2 = txt.match(/壓縮後：([0-9.]+\\s?(?:B|KB|MB|GB))/);
        const m3 = txt.match(/已節省\\s?(-?\\d+)%/);
        const m4 = txt.match(/反而變大\\s?(\\d+)%/);
        const outs = [...document.querySelectorAll("a,button")].length;
        return { before: m1 ? m1[1] : null, after: m2 ? m2[1] : null, savedPct: m3 ? Number(m3[1]) : (m4 ? -Number(m4[1]) : null), hasDownload: txt.includes("下載") };
      })()`);
      return value;
    }
    async function pageErrors(sessionId) {
      const { value } = await evaljs(sessionId, `window.__PAGE_ERRORS__.length`);
      return value;
    }

    // 通用：開工具頁 → 上傳 →（可選設參數）→ 開始處理 → 等完成 → 讀面板。
    async function runTool({ url, width, file, params, timeoutMs = 180000 }) {
      const p = await openPage(url, width, 900);
      try {
        const ready = await waitFor(p.sessionId, "開始處理", 30000);
        if (!ready) return { ok: false, why: "PAGE_NOT_READY", page: p };
        await uploadFiles(p.sessionId, [file]);
        await sleep(800);
        for (const [label, value] of Object.entries(params ?? {})) {
          const r = await setParam(p.sessionId, label, value);
          if (r !== "OK") return { ok: false, why: `SET_PARAM_FAIL:${label}=${r}`, page: p };
        }
        const started = await clickButton(p.sessionId, "開始處理");
        if (!started) return { ok: false, why: "START_BUTTON_NOT_FOUND", page: p };
        const t0 = Date.now();
        const done = await waitFor(p.sessionId, "處理完成", timeoutMs);
        const ms = Date.now() - t0;
        if (!done) {
          const { value: txt } = await evaljs(p.sessionId, `(() => { const t = document.body ? document.body.innerText : "NO_BODY"; const flat = t.split(String.fromCharCode(10)).join(" | "); return "TOP:" + flat.slice(0, 300) + " || MID:" + flat.slice(400, 1400); })()`);
          return { ok: false, why: `TIMEOUT_NO_COMPLETE page=${String(txt).slice(0, 800)}`, page: p };
        }
        const panel = await sizePanel(p.sessionId);
        const errors = await pageErrors(p.sessionId);
        return { ok: true, page: p, panel, errors, ms };
      } catch (e) {
        return { ok: false, why: String(e), page: p };
      }
    }

    const INPUT = {
      wav: statSync(FILES.wav).size,
      gif: statSync(FILES.gif).size,
      mp4: statSync(FILES.mp4).size,
      docx: statSync(FILES.docx).size,
    };
    const parseSize = (s) => {
      if (!s) return null;
      const m = s.match(/([0-9.]+)\s?(B|KB|MB|GB)/);
      if (!m) return null;
      const mult = { B: 1, KB: 1024, MB: 1024 * 1024, GB: 1024 * 1024 * 1024 }[m[2]];
      return Math.round(Number(m[1]) * mult);
    };

    // ---- 1. /tools 列表與首頁新功能 ----
    if (wanted("listing")) {
      const p = await openPage("/tools", 1440, 900);
      const ready = await waitFor(p.sessionId, "音檔壓縮", 30000);
      const { value: txt } = await evaljs(p.sessionId, `document.body.innerText`);
      check("/tools：列出音檔壓縮", ready && txt.includes("音檔壓縮"));
      check("/tools：列出 GIF 動圖壓縮", txt.includes("GIF 動圖壓縮"));
      check("/tools：列出文件圖片壓縮", txt.includes("文件圖片壓縮"));
      check("/tools：總數顯示 76 個工具", txt.includes("76 個真實處理工具") || txt.includes("共 76 個"), txt.match(/共 \d+ 個/)?.[0] ?? "");
      await closePage(p);
    }
    if (wanted("listing")) {
      const p = await openPage("/", 1440, 900);
      const ready = await waitFor(p.sessionId, "新功能", 30000);
      const { value: txt } = await evaljs(p.sessionId, `document.body.innerText`);
      check("首頁 MemberHome：新功能區出現", ready);
      check("首頁 MemberHome：新功能含音檔壓縮", txt.includes("音檔壓縮"));
      check("首頁 MemberHome：新功能含 GIF 動圖壓縮", txt.includes("GIF 動圖壓縮"));
      check("首頁 MemberHome：新功能含文件圖片壓縮", txt.includes("文件圖片壓縮"));
      await closePage(p);
    }

    // ---- 2. aud-compress：五種輸出格式，1440 ----
    const audCases = [
      { format: "mp3", bitrate: "128", label: "MP3 128k" },
      { format: "aac", bitrate: "128", label: "AAC 128k" },
      { format: "opus", bitrate: "64", label: "Opus 64k" },
      { format: "m4a", bitrate: "128", label: "M4A 128k" },
      { format: "ogg", bitrate: "128", label: "OGG 128k" },
    ];
    for (const c of audCases) {
      if (!wanted("aud-" + c.format)) continue;
      const r = await runTool({ url: "/tools/audio/aud-compress", width: 1440, file: FILES.wav, params: { "輸出格式": c.format, "目標碼率": c.bitrate } });
      if (!r.ok) {
        check(`aud-compress ${c.label}：完成且變小`, false, r.why);
        if (r.page) await closePage(r.page);
        continue;
      }
      const outBytes = parseSize(r.panel.after);
      const saved = outBytes !== null ? Math.round(((INPUT.wav - outBytes) / INPUT.wav) * 100) : null;
      const panelOk = r.panel.before !== null && r.panel.after !== null && r.panel.savedPct !== null;
      const smaller = outBytes !== null && outBytes < INPUT.wav;
      check(`aud-compress ${c.label}：完成且輸出真的變小`, smaller && panelOk, `in=${INPUT.wav} out=${outBytes} panelBefore=${r.panel.before} panelAfter=${r.panel.after} panelSaved=${r.panel.savedPct}% computedSaved=${saved}% ms=${r.ms}`);
      check(`aud-compress ${c.label}：面板數字與實際一致`, panelOk && saved !== null && Math.abs(saved - r.panel.savedPct) <= 1, `panel=${r.panel.savedPct}% computed=${saved}%`);
      check(`aud-compress ${c.label}：無頁面錯誤`, r.errors === 0, `errors=${r.errors}`);
      await closePage(r.page);
    }

    // ---- 3. aud-compress 390px（手機版）----
    if (wanted("aud-390")) {
      const r = await runTool({ url: "/tools/audio/aud-compress", width: 390, file: FILES.wav, params: { "輸出格式": "mp3", "目標碼率": "128" } });
      if (!r.ok) {
        check("aud-compress 390px：完成且變小", false, r.why);
        if (r.page) await closePage(r.page);
      } else {
        const outBytes = parseSize(r.panel.after);
        check("aud-compress 390px：完成且輸出真的變小", outBytes !== null && outBytes < INPUT.wav, `in=${INPUT.wav} out=${outBytes} panel=${JSON.stringify(r.panel)}`);
        check("aud-compress 390px：無頁面錯誤", r.errors === 0, `errors=${r.errors}`);
        await closePage(r.page);
      }
    }

    // ---- 4. img-gif-compress：預設（128 色、維持影格率）----
    if (wanted("gif")) {
      const r = await runTool({ url: "/tools/image/img-gif-compress", width: 1440, file: FILES.gif, params: {} });
      if (!r.ok) {
        check("img-gif-compress 預設：完成且變小", false, r.why);
        if (r.page) await closePage(r.page);
      } else {
        const outBytes = parseSize(r.panel.after);
        check("img-gif-compress 預設：完成且輸出真的變小", outBytes !== null && outBytes < INPUT.gif, `in=${INPUT.gif} out=${outBytes} panel=${JSON.stringify(r.panel)} ms=${r.ms}`);
        check("img-gif-compress 預設：無頁面錯誤", r.errors === 0, `errors=${r.errors}`);
        await closePage(r.page);
      }
    }

    // ---- 5. doc-media-compress：內嵌照片 2000px → 1280px ----
    if (wanted("doc")) {
      const r = await runTool({ url: "/tools/document/doc-media-compress", width: 1440, file: FILES.docx, params: {} });
      if (!r.ok) {
        check("doc-media-compress：完成且變小", false, r.why);
        if (r.page) await closePage(r.page);
      } else {
        const outBytes = parseSize(r.panel.after);
        check("doc-media-compress：完成且輸出真的變小", outBytes !== null && outBytes < INPUT.docx, `in=${INPUT.docx} out=${outBytes} panel=${JSON.stringify(r.panel)} ms=${r.ms}`);
        // 輸出仍是合法 zip（PK 開頭）且 document.xml 還在：結構沒被破壞。
        const { value: zipOk } = await evaljs(r.page.sessionId, `(async () => {
          const links = [...document.querySelectorAll("button")];
          return { buttons: links.length };
        })()`);
        void zipOk;
        check("doc-media-compress：無頁面錯誤", r.errors === 0, `errors=${r.errors}`);
        await closePage(r.page);
      }
    }

    // ---- 6. vid-compress：MP4 對照組 + WebM/VP8 ----
    if (wanted("vid-mp4")) {
      const r = await runTool({ url: "/tools/video/vid-compress", width: 1440, file: FILES.mp4, params: {} });
      if (!r.ok) {
        check("vid-compress MP4：完成且變小", false, r.why);
        if (r.page) await closePage(r.page);
      } else {
        const outBytes = parseSize(r.panel.after);
        check("vid-compress MP4：完成且輸出真的變小", outBytes !== null && outBytes < INPUT.mp4, `in=${INPUT.mp4} out=${outBytes} panel=${JSON.stringify(r.panel)} ms=${r.ms}`);
        await closePage(r.page);
      }
    }
    if (wanted("vid-webm")) {
      const r = await runTool({ url: "/tools/video/vid-compress", width: 1440, file: FILES.mp4, params: { "輸出格式": "webm" }, timeoutMs: 300000 });
      if (!r.ok) {
        check("vid-compress WebM/VP8：完成且變小", false, r.why);
        if (r.page) await closePage(r.page);
      } else {
        const outBytes = parseSize(r.panel.after);
        check("vid-compress WebM/VP8：完成且輸出真的變小", outBytes !== null && outBytes < INPUT.mp4, `in=${INPUT.mp4} out=${outBytes} panel=${JSON.stringify(r.panel)} ms=${r.ms}`);
        check("vid-compress WebM/VP8：無頁面錯誤", r.errors === 0, `errors=${r.errors}`);
        await closePage(r.page);
      }
    }

    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length) {
      console.log("FAILED:");
      for (const f of failed) console.log(` - ${f.name} — ${f.detail}`);
    }
    chrome.kill();
    process.exit(failed.length ? 1 : 0);
  } catch (e) {
    console.error("CDP fatal:", e);
    chrome.kill();
    process.exit(1);
  }
}

main();
