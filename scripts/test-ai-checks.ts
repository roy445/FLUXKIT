// AI 客戶端測試（對 mock NVIDIA server，不連真實 API、不需金鑰）。
// 執行方式：node scripts/test-ai.mjs（會自動啟動 mock server 再跑本檔）
// 環境變數：MOCK_URL（mock server 位址）、NVIDIA_API_KEY 等由 test-ai.mjs 設定。

import {
  editImageWithAi,
  generateImageWithAi,
  ocrImageWithAi,
  testNvidiaConnection,
  isNvidiaConfigured,
  AiError,
  __testResetAiRateLimit,
} from "../src/lib/ai/nvidia";

const MOCK_URL = process.env.MOCK_URL ?? "http://127.0.0.1:18081";
const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let passed = 0;
let failed = 0;

async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

async function mockControl(path: string, body?: unknown) {
  const res = await fetch(`${MOCK_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json();
}

async function main() {
  await mockControl("/__mock__/reset", {});
  __testResetAiRateLimit();

  await check("isNvidiaConfigured() 有金鑰時為 true", () => {
    assert(isNvidiaConfigured() === true, "應為 true");
  });

  await check("文生圖 FLUX.1-schnell 回傳 PNG base64", async () => {
    const out = await generateImageWithAi({ prompt: "a cute orange cat" });
    assert(out.base64.startsWith("iVBOR"), "回傳應為 PNG base64");
    assert(out.latencyMs >= 0, "應有耗時");
  });

  await check("文生圖請求只送 prompt（不送 aspect_ratio / seed，否則真實端點 422）", async () => {
    await generateImageWithAi({ prompt: "a red bicycle" });
    const last = (await mockControl("/__mock__/last?path=/v1/genai/black-forest-labs/flux.1-schnell")) as Record<string, unknown>;
    assert(JSON.stringify(Object.keys(last).sort()) === JSON.stringify(["prompt"]), `請求 body 應只有 prompt，實際：${JSON.stringify(last)}`);
    assert(last.prompt === "a red bicycle", "prompt 應原樣送出");
  });

  await check("圖片編輯 FLUX.1-kontext-dev 回傳 PNG base64", async () => {
    const out = await editImageWithAi({
      model: "black-forest-labs/flux.1-kontext-dev",
      imageBase64: TINY_PNG_B64,
      imageMime: "image/png",
      prompt: "enhance details",
    });
    assert(out.base64.startsWith("iVBOR"), "回傳應為 PNG base64");
  });

  await check("圖片編輯 Qwen Image Edit 回傳 PNG base64", async () => {
    const out = await editImageWithAi({
      model: "qwen/qwen-image-edit",
      imageBase64: TINY_PNG_B64,
      imageMime: "image/png",
      prompt: "change background to white",
    });
    assert(out.base64.startsWith("iVBOR"), "回傳應為 PNG base64");
  });

  await check("Nemotron OCR 回傳文字", async () => {
    const out = await ocrImageWithAi({ imageBase64: TINY_PNG_B64, imageMime: "image/png" });
    assert(out.text.includes("MOCK OCR"), `應含 mock 文字，實際：${out.text}`);
  });

  await check("連線測試：輕量聊天模型回傳耗時", async () => {
    const out = await testNvidiaConnection();
    assert(out.reply === "OK", `應回 OK，實際：${out.reply}`);
    assert(out.latencyMs >= 0, "應有耗時");
  });

  await check("連線測試無效金鑰時拋 KEY_INVALID", async () => {
    const saved = process.env.NVIDIA_API_KEY;
    process.env.NVIDIA_API_KEY = "invalid-key";
    try {
      await testNvidiaConnection();
      throw new Error("應拋錯但沒有");
    } catch (e) {
      assert(e instanceof AiError && e.code === "KEY_INVALID", `應為 KEY_INVALID，實際：${e instanceof Error ? e.message : e}`);
    } finally {
      process.env.NVIDIA_API_KEY = saved;
    }
  });

  await check("429 重試：失敗 2 次後成功（共呼叫 3 次）", async () => {
    const before = (await mockControl("/__mock__/counts")) as Record<string, number>;
    const base = before["/v1/genai/black-forest-labs/flux.1-schnell"] ?? 0;
    await mockControl("/__mock__/fail429", { path: "/v1/genai/black-forest-labs/flux.1-schnell", count: 2 });
    const out = await generateImageWithAi({ prompt: "retry test" });
    assert(out.base64.startsWith("iVBOR"), "重試後應成功");
    const after = (await mockControl("/__mock__/counts")) as Record<string, number>;
    assert((after["/v1/genai/black-forest-labs/flux.1-schnell"] ?? 0) - base === 3, "應共呼叫 3 次（2 次 429 + 1 次成功）");
  });

  await check("缺少金鑰時拋 KEY_MISSING", async () => {
    const saved = process.env.NVIDIA_API_KEY;
    delete process.env.NVIDIA_API_KEY;
    try {
      await generateImageWithAi({ prompt: "x" });
      throw new Error("應拋錯但沒有");
    } catch (e) {
      assert(e instanceof AiError && e.code === "KEY_MISSING", `應為 KEY_MISSING，實際：${e instanceof Error ? e.message : e}`);
    } finally {
      process.env.NVIDIA_API_KEY = saved;
    }
  });

  await check("無效金鑰時拋 KEY_INVALID", async () => {
    const saved = process.env.NVIDIA_API_KEY;
    process.env.NVIDIA_API_KEY = "invalid-key";
    try {
      await generateImageWithAi({ prompt: "x" });
      throw new Error("應拋錯但沒有");
    } catch (e) {
      assert(e instanceof AiError && e.code === "KEY_INVALID", `應為 KEY_INVALID，實際：${e instanceof Error ? e.message : e}`);
    } finally {
      process.env.NVIDIA_API_KEY = saved;
    }
  });

  await check("空提示詞時拋 BAD_INPUT（訊息為白話，不含原始 JSON）", async () => {
    try {
      await generateImageWithAi({ prompt: "   " });
      throw new Error("應拋錯但沒有");
    } catch (e) {
      assert(e instanceof AiError && e.code === "BAD_INPUT", `應為 BAD_INPUT，實際：${e instanceof Error ? e.message : e}`);
      assert(
        e instanceof AiError && !e.message.includes("{") && !e.message.includes("detail"),
        `錯誤訊息不應含原始 JSON，實際：${e instanceof Error ? e.message : e}`
      );
    }
  });

  await check("伺服器端速率限制：上限 2 次／分鐘，第 3 次被擋", async () => {
    process.env.NVIDIA_RATE_LIMIT_PER_MIN = "2";
    __testResetAiRateLimit();
    await generateImageWithAi({ prompt: "rate 1" });
    await generateImageWithAi({ prompt: "rate 2" });
    try {
      await generateImageWithAi({ prompt: "rate 3" });
      throw new Error("第 3 次應被速率限制但沒有");
    } catch (e) {
      assert(e instanceof AiError && e.code === "RATE_LIMITED", `應為 RATE_LIMITED，實際：${e instanceof Error ? e.message : e}`);
    } finally {
      delete process.env.NVIDIA_RATE_LIMIT_PER_MIN;
      __testResetAiRateLimit();
    }
  });

  console.log(`\nAI client tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
