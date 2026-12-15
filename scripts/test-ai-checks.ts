// AI 客戶端測試（對 mock NVIDIA server，不連真實 API、不需金鑰）。
// 執行方式：node scripts/test-ai.mjs（會自動啟動 mock server 再跑本檔）
// 環境變數：MOCK_URL（mock server 位址）、NVIDIA_API_KEY 等由 test-ai.mjs 設定。

import {
  NVIDIA_MODELS,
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

  await check("模型註冊表：只有現行模型，已下架模型不在清單", () => {
    const ids = Object.keys(NVIDIA_MODELS);
    assert(ids.includes("black-forest-labs/flux.2-klein-4b"), "應含 flux.2-klein-4b");
    assert(ids.includes("nvidia/nemotron-3.5-super-vl-120b-a12b"), "應含 super-vl OCR 模型");
    for (const dead of ["flux.1-kontext", "flux.1-schnell", "flux.1-dev", "qwen-image-edit", "nemotron-ocr"]) {
      assert(!ids.some((id) => id.includes(dead)), `已下架模型 ${dead} 不應在註冊表`);
    }
    assert(
      NVIDIA_MODELS["black-forest-labs/flux.2-klein-4b"].endpoint === "/v1/genai/black-forest-labs/flux.2-klein-4b",
      "genai 端點路徑應正確"
    );
  });

  await check("文生圖 FLUX.2 Klein 回傳 JPEG base64 與 image/jpeg mime", async () => {
    const out = await generateImageWithAi({ prompt: "a cute orange cat" });
    assert(out.base64.startsWith("/9j/"), "回傳應為 JPEG base64（官方文件記載）");
    assert(out.mime === "image/jpeg", `mime 應為 image/jpeg，實際：${out.mime}`);
    assert(out.latencyMs >= 0, "應有耗時");
  });

  await check("文生圖請求只送 prompt（不送額外欄位，否則真實端點 422）", async () => {
    await generateImageWithAi({ prompt: "a red bicycle" });
    const last = (await mockControl("/__mock__/last?path=/v1/genai/black-forest-labs/flux.2-klein-4b")) as Record<string, unknown>;
    assert(JSON.stringify(Object.keys(last).sort()) === JSON.stringify(["prompt"]), `請求 body 應只有 prompt，實際：${JSON.stringify(last)}`);
    assert(last.prompt === "a red bicycle", "prompt 應原樣送出");
  });

  await check("圖片編輯 FLUX.2 Klein：mode=Image Editing、image 為 data URI 陣列", async () => {
    const out = await editImageWithAi({
      model: "black-forest-labs/flux.2-klein-4b",
      imageBase64: TINY_PNG_B64,
      imageMime: "image/png",
      prompt: "enhance details",
    });
    assert(out.base64.startsWith("/9j/"), "回傳應為 JPEG base64");
    assert(out.mime === "image/jpeg", "mime 應為 image/jpeg");
    const last = (await mockControl("/__mock__/last?path=/v1/genai/black-forest-labs/flux.2-klein-4b")) as Record<string, unknown>;
    assert(last.mode === "Image Editing", `mode 應為 Image Editing，實際：${String(last.mode)}`);
    assert(Array.isArray(last.image) && last.image.length === 1, "image 應為單元素陣列");
    assert(String((last.image as unknown[])[0]).startsWith("data:image/png;base64,"), "image[0] 應為 data URI");
    assert(
      JSON.stringify(Object.keys(last).sort()) === JSON.stringify(["image", "mode", "prompt"]),
      `編輯請求只送 mode/prompt/image，實際：${JSON.stringify(Object.keys(last))}`
    );
  });

  await check("CONTENT_FILTERED 不當成功：拋 UPSTREAM（呼叫端據此退款）", async () => {
    await mockControl("/__mock__/filtered", { path: "/v1/genai/black-forest-labs/flux.2-klein-4b", count: 1 });
    try {
      await generateImageWithAi({ prompt: "filtered test" });
      throw new Error("應拋錯但沒有");
    } catch (e) {
      assert(e instanceof AiError && e.code === "UPSTREAM", `應為 UPSTREAM，實際：${e instanceof Error ? e.message : e}`);
    }
  });

  await check("410 已下架：白話訊息明講下架＋聯繫管理員，絕不叫使用者檢查輸入", async () => {
    await mockControl("/__mock__/failStatus", { path: "/v1/genai/black-forest-labs/flux.2-klein-4b", count: 1, status: 410 });
    try {
      await generateImageWithAi({ prompt: "gone test" });
      throw new Error("應拋錯但沒有");
    } catch (e) {
      assert(e instanceof AiError, "應為 AiError（/api/ai/run 據此走 failJob 退款）");
      assert(e instanceof AiError && e.status === 410, `status 應為 410，實際：${e instanceof AiError ? e.status : "?"}`);
      assert(e instanceof AiError && e.message.includes("已下架"), `訊息應明講已下架，實際：${e instanceof Error ? e.message : e}`);
      assert(e instanceof AiError && e.message.includes("聯繫管理員"), "訊息應請使用者聯繫管理員");
      assert(e instanceof AiError && !e.message.includes("檢查輸入") && !e.message.includes("檢查提示詞"), "下架不是輸入錯誤，不可叫使用者檢查輸入");
    }
  });

  await check("404 找不到功能：訊息明講可能已下架，不叫使用者檢查輸入", async () => {
    await mockControl("/__mock__/failStatus", { path: "/v1/genai/black-forest-labs/flux.2-klein-4b", count: 1, status: 404 });
    try {
      await editImageWithAi({
        model: "black-forest-labs/flux.2-klein-4b",
        imageBase64: TINY_PNG_B64,
        imageMime: "image/png",
        prompt: "not found test",
      });
      throw new Error("應拋錯但沒有");
    } catch (e) {
      assert(e instanceof AiError && e.status === 404, "status 應為 404");
      assert(e instanceof AiError && e.message.includes("已下架"), `訊息應提及已下架，實際：${e instanceof Error ? e.message : e}`);
      assert(e instanceof AiError && !e.message.includes("檢查"), "404 不可叫使用者檢查輸入");
    }
  });

  await check("AI OCR（視覺模型）回傳文字，請求形狀為 image_url data URI", async () => {
    const out = await ocrImageWithAi({ imageBase64: TINY_PNG_B64, imageMime: "image/png" });
    assert(out.text.includes("MOCK OCR"), `應含 mock 文字，實際：${out.text}`);
    const last = (await mockControl("/__mock__/last?path=/v1/chat/completions")) as Record<string, unknown>;
    assert(last.model === "nvidia/nemotron-3.5-super-vl-120b-a12b", `OCR 模型應為 super-vl，實際：${String(last.model)}`);
    const msgs = last.messages as Array<Record<string, unknown>>;
    const content = msgs[0].content as Array<Record<string, unknown>>;
    const imgPart = content.find((c) => c.type === "image_url") as Record<string, unknown> | undefined;
    const url = (imgPart?.image_url as Record<string, unknown> | undefined)?.url;
    assert(typeof url === "string" && url.startsWith("data:image/png;base64,"), "image_url.url 應為 data URI");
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
    const base = before["/v1/genai/black-forest-labs/flux.2-klein-4b"] ?? 0;
    await mockControl("/__mock__/fail429", { path: "/v1/genai/black-forest-labs/flux.2-klein-4b", count: 2 });
    const out = await generateImageWithAi({ prompt: "retry test" });
    assert(out.base64.startsWith("/9j/"), "重試後應成功");
    const after = (await mockControl("/__mock__/counts")) as Record<string, number>;
    assert((after["/v1/genai/black-forest-labs/flux.2-klein-4b"] ?? 0) - base === 3, "應共呼叫 3 次（2 次 429 + 1 次成功）");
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
