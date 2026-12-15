// Mock NVIDIA 託管 API（僅供本機測試，不部署、不連真實 NVIDIA）。
// 模擬真實端點的請求／回應形狀（2026-12-15 依官方文件更新）：
// - POST /v1/genai/black-forest-labs/flux.2-klein-4b（生成＋編輯，mode 區分；
//   回傳 artifacts[].base64 為 JPEG）
// - POST /v1/chat/completions（Nemotron 3.5 Super VL 視覺 OCR / 連線測試的
//   輕量聊天模型 / 字幕翻譯 / AI 文案）
// 舊 FLUX.1 / Qwen / Nemotron OCR 端點已下架，mock 一律回 404，
// 任何程式再呼叫它們都會在測試中立刻失敗。
// 控制端點（測試用）：
// - POST /__mock__/fail429 { path, count }：讓該路徑先回 429 count 次再成功
// - POST /__mock__/fail500 { path, count }：讓該路徑先回 500 count 次再成功（文案失敗不扣點驗證用）
// - POST /__mock__/failStatus { path, count, status }：讓該路徑先回指定狀態碼 count 次（410/404 訊息驗證用）
// - POST /__mock__/filtered { path, count }：genai 路徑回 finishReason=CONTENT_FILTERED count 次
// - POST /__mock__/usage { usage }：chat/completions 回應改用指定 usage
//   （usage 為 null 時不回 usage 欄位，驗證字元估算備援；reset 後恢復預設）
// - POST /__mock__/reset：清空計數與失敗設定
// - GET /__mock__/counts：回傳各路徑呼叫次數
// - GET /__mock__/last?path=...：回傳該路徑最後一次請求 body
// 執行：node scripts/mock-nvidia.mjs [port]（預設 18081）

import http from "node:http";

// 1x1 JPEG（FLUX.2 Klein 官方文件記載回傳 JPEG base64，/9j/ 開頭）
const TINY_JPEG_B64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==";

const GENAI_PATHS = new Set([
  "/v1/genai/black-forest-labs/flux.2-klein-4b",
]);

export function createMockServer() {
  const counts = new Map();
  const fail429 = new Map();
  const fail500 = new Map();
  const failStatus = new Map();
  const filtered = new Map();
  const lastBody = new Map();
  let usageOverride; // undefined = 預設 usage；null = 不回 usage；物件 = 指定 usage

  function bump(path) {
    counts.set(path, (counts.get(path) ?? 0) + 1);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;

    const send = (status, obj) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };

    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return send(400, { error: "invalid json" });
      }

      // ---- 控制端點 ----
      if (path === "/__mock__/fail429" && req.method === "POST") {
        fail429.set(body.path, Number(body.count ?? 1));
        return send(200, { ok: true });
      }
      if (path === "/__mock__/fail500" && req.method === "POST") {
        fail500.set(body.path, Number(body.count ?? 1));
        return send(200, { ok: true });
      }
      if (path === "/__mock__/failStatus" && req.method === "POST") {
        failStatus.set(body.path, { count: Number(body.count ?? 1), status: Number(body.status ?? 410) });
        return send(200, { ok: true });
      }
      if (path === "/__mock__/filtered" && req.method === "POST") {
        filtered.set(body.path, Number(body.count ?? 1));
        return send(200, { ok: true });
      }
      if (path === "/__mock__/usage" && req.method === "POST") {
        usageOverride = body.usage === undefined ? undefined : body.usage;
        return send(200, { ok: true });
      }
      if (path === "/__mock__/reset" && req.method === "POST") {
        counts.clear();
        fail429.clear();
        fail500.clear();
        failStatus.clear();
        filtered.clear();
        lastBody.clear();
        usageOverride = undefined;
        return send(200, { ok: true });
      }
      if (path === "/__mock__/counts" && req.method === "GET") {
        return send(200, Object.fromEntries(counts));
      }
      if (path === "/__mock__/last" && req.method === "GET") {
        return send(200, lastBody.get(url.searchParams.get("path") ?? "") ?? null);
      }

      // ---- 模擬 NVIDIA 端點 ----
      const isGenai = GENAI_PATHS.has(path);
      const isOcr = path === "/v1/chat/completions";
      if (!isGenai && !isOcr) return send(404, { error: "not found" });

      bump(path);
      lastBody.set(path, body);

      const auth = req.headers.authorization ?? "";
      if (!auth.startsWith("Bearer ") || auth.length < 10) {
        return send(401, { error: "unauthorized" });
      }
      if (auth === "Bearer invalid-key") {
        return send(401, { error: "invalid api key" });
      }

      const fs = failStatus.get(path);
      if (fs && fs.count > 0) {
        fs.count -= 1;
        return send(fs.status, { error: "mock forced status" });
      }
      const remaining500 = fail500.get(path) ?? 0;
      if (remaining500 > 0) {
        fail500.set(path, remaining500 - 1);
        return send(500, { error: "mock upstream failure" });
      }
      const remaining = fail429.get(path) ?? 0;
      if (remaining > 0) {
        fail429.set(path, remaining - 1);
        res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "0" });
        return res.end(JSON.stringify({ error: "rate limited" }));
      }

      if (isGenai) {
        if (typeof body.prompt !== "string" || !body.prompt.trim()) {
          return send(400, { error: "prompt is required" });
        }
        // 嚴格驗證（依 build.nvidia.com flux.2-klein-4b API Reference）：
        // 只接受文件記載的 8 個欄位；mode 僅 Image Generation / Image Editing；
        // Image Editing 時 image 必填且為 data URI 陣列。
        const allowed = ["mode", "prompt", "height", "width", "cfg_scale", "image", "samples", "steps"];
        const extra = Object.keys(body).filter((k) => !allowed.includes(k));
        if (extra.length) {
          return send(422, {
            detail: extra.map((k) => ({
              type: "extra_forbidden",
              loc: ["body", k],
              msg: "Extra inputs are not permitted",
              input: body[k],
            })),
          });
        }
        const mode = body.mode ?? "Image Generation";
        if (mode !== "Image Generation" && mode !== "Image Editing") {
          return send(422, { detail: [{ type: "enum", loc: ["body", "mode"], msg: "invalid mode" }] });
        }
        if (mode === "Image Editing") {
          const imgs = body.image;
          if (!Array.isArray(imgs) || imgs.length === 0 || imgs.some((x) => typeof x !== "string" || !x.startsWith("data:image/"))) {
            return send(422, { detail: [{ type: "value_error", loc: ["body", "image"], msg: "image must be an array of data URIs" }] });
          }
        }
        const filteredLeft = filtered.get(path) ?? 0;
        if (filteredLeft > 0) {
          filtered.set(path, filteredLeft - 1);
          return send(200, {
            artifacts: [{ base64: TINY_JPEG_B64, finishReason: "CONTENT_FILTERED" }],
          });
        }
        return send(200, {
          artifacts: [{ base64: TINY_JPEG_B64, finishReason: "SUCCESS" }],
        });
      }

      // 輕量聊天模型：連線測試回極短答案；AI 文案產生回含主題的文案；
      // 字幕翻譯回編號譯文。其餘聊天請求回 OK。
      if (body.model === "nvidia/nemotron-3.5-bolt-e4b") {
        const msgs = Array.isArray(body.messages) ? body.messages : [];
        const system = String(msgs.find((m) => m.role === "system")?.content ?? "");
        const userMsg = String(msgs.find((m) => m.role === "user")?.content ?? "");
        let content = "OK";
        if (system.includes("文案寫手")) {
          const topic = /主題：(.+)/.exec(userMsg)?.[1]?.trim() ?? "主題";
          content = `【${topic}】全新登場！用心做好每一個細節，現在就來體驗，感受不一樣的好。#${topic} #推薦`;
        } else if (system.includes("subtitle translator")) {
          content = userMsg
            .split("\n")
            .filter((l) => l.trim())
            .map((l) => l.replace(/^(\d+)\.\s*/, "$1. 譯文："))
            .join("\n");
        }
        return send(200, {
          id: "chatcmpl-mock",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content },
              finish_reason: "stop",
            },
          ],
          ...(usageOverride === null
            ? {}
            : { usage: usageOverride ?? { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 } }),
        });
      }

      // AI OCR：視覺語言模型，OpenAI 相容 chat completions + image_url
      if (body.model !== "nvidia/nemotron-3.5-super-vl-120b-a12b") {
        return send(400, { error: "unknown model" });
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const hasImage = messages.some((m) =>
        Array.isArray(m.content) && m.content.some(
          (c) => c.type === "image_url" && typeof c.image_url?.url === "string" && c.image_url.url.startsWith("data:image/")
        )
      );
      if (!hasImage) return send(400, { error: "image input required" });
      return send(200, {
        id: "chatcmpl-mock",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "MOCK OCR：你好 Hello 123" },
            finish_reason: "stop",
          },
        ],
        ...(usageOverride === null
          ? {}
          : { usage: usageOverride ?? { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 } }),
      });
    });
  });

  return { server, counts, fail429, fail500, lastBody };
}

const isMain = process.argv[1]?.endsWith("mock-nvidia.mjs");
if (isMain) {
  const port = Number(process.argv[2] ?? 18081);
  const { server } = createMockServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`mock-nvidia listening on http://127.0.0.1:${port}`);
  });
}
