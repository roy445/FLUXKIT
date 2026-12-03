// Mock NVIDIA 託管 API（僅供本機測試，不部署、不連真實 NVIDIA）。
// 模擬真實端點的請求／回應形狀：
// - POST /v1/genai/black-forest-labs/flux.1-kontext-dev
// - POST /v1/genai/black-forest-labs/flux.1-schnell
// - POST /v1/genai/qwen/qwen-image-edit
// - POST /v1/chat/completions（Nemotron OCR / 連線測試的輕量聊天模型）
// 控制端點（測試用）：
// - POST /__mock__/fail429 { path, count }：讓該路徑先回 429 count 次再成功
// - POST /__mock__/reset：清空計數與失敗設定
// - GET /__mock__/counts：回傳各路徑呼叫次數
// - GET /__mock__/last?path=...：回傳該路徑最後一次請求 body
// 執行：node scripts/mock-nvidia.mjs [port]（預設 18081）

import http from "node:http";

// 1x1 紅色 PNG（有效的最小圖片，回傳給呼叫端驗證 base64 解析）
const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const GENAI_PATHS = new Set([
  "/v1/genai/black-forest-labs/flux.1-kontext-dev",
  "/v1/genai/black-forest-labs/flux.1-schnell",
  "/v1/genai/qwen/qwen-image-edit",
]);

export function createMockServer() {
  const counts = new Map();
  const fail429 = new Map();
  const lastBody = new Map();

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
      if (path === "/__mock__/reset" && req.method === "POST") {
        counts.clear();
        fail429.clear();
        lastBody.clear();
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
        // 嚴格驗證（模擬真實端點的行為）：文生圖只接受 prompt，
        // 圖片編輯只接受 prompt + image；多送欄位就回 422 extra_forbidden。
        // 2026-12-03 真實端點就是這樣拒絕 aspect_ratio / seed 的。
        const allowed = path.endsWith("flux.1-schnell")
          ? ["prompt"]
          : ["prompt", "image"];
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
        if (path.endsWith("kontext-dev") || path.endsWith("qwen-image-edit")) {
          if (typeof body.image !== "string" || !body.image.length) {
            return send(400, { error: "image is required" });
          }
        }
        return send(200, {
          artifacts: [{ base64: TINY_PNG_B64, seed: 42, finishReason: "SUCCESS" }],
        });
      }

      // 連線測試：輕量聊天模型，只回一個極短答案（不生成圖片）
      if (body.model === "nvidia/nemotron-3.5-bolt-e4b") {
        return send(200, {
          id: "chatcmpl-mock",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "OK" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
        });
      }

      // OCR：OpenAI 相容 chat completions
      if (body.model !== "nvidia/nemotron-ocr-v1") {
        return send(400, { error: "unknown model" });
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const hasImage = messages.some((m) =>
        Array.isArray(m.content) && m.content.some((c) => c.type === "image_url")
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
        usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
      });
    });
  });

  return { server, counts, fail429, lastBody };
}

const isMain = process.argv[1]?.endsWith("mock-nvidia.mjs");
if (isMain) {
  const port = Number(process.argv[2] ?? 18081);
  const { server } = createMockServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`mock-nvidia listening on http://127.0.0.1:${port}`);
  });
}
