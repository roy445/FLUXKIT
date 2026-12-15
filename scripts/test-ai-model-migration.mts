// AI 模型遷移測試（2026-12-15）：FLUX.1 下架（410）緊急更換。
// 執行：npm run test:ai-model-migration
// 涵蓋：9 個 AI 工具的預設/允許模型皆為現行模型、已下架模型不得出現
// 在任何執行路徑、DB 舊設定列的守門（getAiConfig 退回預設）、
// 410/404 白話訊息、失敗退款路徑（AiError → failJob → refundCredits）、
// tools.ts aiModel 顯示值、遷移 SQL 冪等且只改 model、公開文案無模型名。
// 真實端點呼叫由 scripts/test-ai.mjs 對 mock 驗證（新 schema 形狀）；
// sandbox 無金鑰，live 端點未驗證，需 Wei 部署後實測。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { getTool } from "../src/lib/tools";

const src = (p: string) => readFileSync(p, "utf8");
let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS ${name}`);
}

const EDIT_TOOLS = ["img-upscale", "img-repair", "img-bgremove", "img-outpaint", "img-object-remove", "img-colorize", "img-style"];
const DEAD = ["flux.1-kontext-dev", "flux.1-schnell", "flux.1-dev", "qwen/qwen-image-edit", "nemotron-ocr-v1"];

check("config：8 個圖片工具預設/允許皆 FLUX.2 Klein，OCR 為 Super VL", () => {
  const config = src("src/lib/ai/config.ts");
  for (const id of [...EDIT_TOOLS, "img-generate"]) {
    const block = config.slice(config.indexOf(`"${id}": {`), config.indexOf(`"${id}": {`) + 400);
    assert.ok(block.includes('defaultModel: "black-forest-labs/flux.2-klein-4b"'), `${id} 預設模型`);
    assert.ok(block.includes('allowedModels: ["black-forest-labs/flux.2-klein-4b"]'), `${id} 允許清單只有現行模型`);
  }
  const ocr = config.slice(config.indexOf('"img-ocr": {'), config.indexOf('"img-ocr": {') + 400);
  assert.ok(ocr.includes('defaultModel: "nvidia/nemotron-3.5-super-vl-120b-a12b"'), "img-ocr 預設模型");
  assert.ok(ocr.includes('allowedModels: ["nvidia/nemotron-3.5-super-vl-120b-a12b"]'), "img-ocr 允許清單");
  for (const dead of DEAD) assert.ok(!config.includes(dead), `config 不可含已下架模型 ${dead}`);
});

check("價格不變：AI 工具點數與遷移前一致", () => {
  const config = src("src/lib/ai/config.ts");
  const costs: Record<string, number> = {
    "img-upscale": 60, "img-repair": 50, "img-bgremove": 40, "img-ocr": 30,
    "img-outpaint": 50, "img-object-remove": 50, "img-colorize": 50, "img-style": 50, "img-generate": 40,
  };
  for (const [id, cost] of Object.entries(costs)) {
    const block = config.slice(config.indexOf(`"${id}": {`), config.indexOf(`"${id}": {`) + 600);
    assert.ok(block.includes(`creditCost: ${cost}`), `${id} 應為 ${cost} 點`);
  }
});

check("DB 守門：getAiConfig 對不在允許清單的舊模型退回程式預設", () => {
  const config = src("src/lib/ai/config.ts");
  assert.ok(
    config.includes("model: def.allowedModels.includes(model) ? model : def.defaultModel"),
    "舊設定列（已下架模型）必須退回預設，部署後不需先跑 SQL"
  );
  const patch = src("src/app/api/admin/ai-usage/route.ts");
  assert.ok(patch.includes("def.allowedModels.includes(model"), "後台 PATCH 必須驗證允許清單");
  const seed = src("src/lib/seed.ts");
  assert.ok(seed.includes("onConflictDoNothing"), "seed 只補缺、不覆寫管理員設定（故需守門而非靠 seed）");
});

check("執行路徑無已下架模型（nvidia.ts / run route / tools aiModel）", () => {
  const nvidia = src("src/lib/ai/nvidia.ts");
  // 註解中的下架警告可以提舊名；執行字串（endpoint/model 值）不可以。
  for (const dead of DEAD) {
    assert.ok(!nvidia.includes(`"/v1/genai/black-forest-labs/${dead}"`), `endpoint 不可指向 ${dead}`);
    assert.ok(!nvidia.includes(`model: "nvidia/${dead}"`) && !nvidia.includes(`model: "${dead}"`), `model 值不可為 ${dead}`);
  }
  assert.ok(nvidia.includes('endpoint: "/v1/genai/black-forest-labs/flux.2-klein-4b"'));
  assert.ok(nvidia.includes('model: "nvidia/nemotron-3.5-super-vl-120b-a12b"'));
  const route = src("src/app/api/ai/run/route.ts");
  for (const dead of DEAD) assert.ok(!route.includes(dead), `run route 不可含 ${dead}`);
  for (const id of [...EDIT_TOOLS, "img-generate"]) {
    assert.equal(getTool(id)?.aiModel, "FLUX.2-Klein-4B", `${id} aiModel 顯示值`);
  }
  assert.equal(getTool("img-ocr")?.aiModel, "Nemotron-3.5-Super-VL / Tesseract-LSTM");
});

check("請求形狀：編輯 mode+image 陣列、生成只送 prompt、OCR image_url", () => {
  const nvidia = src("src/lib/ai/nvidia.ts");
  assert.ok(nvidia.includes('mode: "Image Editing"'), "編輯須帶 mode");
  assert.ok(nvidia.includes("image: [dataUrl]"), "image 須為 data URI 陣列");
  assert.ok(nvidia.includes("{ prompt: opts.prompt }"), "生成只送 prompt");
  assert.ok(nvidia.includes('image_url: { url: dataUrl }'), "OCR 須用 image_url data URI");
  assert.ok(nvidia.includes("CONTENT_FILTERED"), "被過濾結果不可當成功");
});

check("410/404 訊息：明講下架＋聯繫管理員，不叫使用者檢查輸入", () => {
  const nvidia = src("src/lib/ai/nvidia.ts");
  assert.ok(nvidia.includes('case 410:') && nvidia.includes("AI 服務已下架此功能，請聯繫管理員"));
  assert.ok(nvidia.includes("AI 服務找不到對應功能（可能已下架），請聯繫管理員"));
});

check("退款路徑：AiError（含 410）走 failJob 原子退款，成功才扣點", () => {
  const route = src("src/app/api/ai/run/route.ts");
  assert.ok(route.includes("async function failJob"), "須有 failJob");
  assert.ok(route.includes("await refundCredits(user.id, cost, job.id"), "failJob 須退款");
  assert.ok(route.includes('eq(processingJobs.status, "processing")'), "退款須原子轉移（只退一次）");
  assert.ok(route.includes("if (e instanceof AiError)"), "AiError 須進 failJob");
  assert.ok(route.includes("return failJob(e.message, status, e.status)"), "410 訊息原樣回給使用者並退款");
});

check("遷移 SQL：冪等、只改 model、涵蓋 9 工具、附驗證查詢", () => {
  const sql = src("scripts/sql/ai-model-migration-2026-12-15.sql");
  assert.ok(sql.includes("UPDATE ai_model_config"));
  assert.ok(sql.includes("model <> 'black-forest-labs/flux.2-klein-4b'"), "冪等條件");
  assert.ok(sql.includes("model <> 'nvidia/nemotron-3.5-super-vl-120b-a12b'"), "冪等條件");
  for (const id of [...EDIT_TOOLS, "img-generate", "img-ocr"]) {
    assert.ok(sql.includes(`'${id}'`), `SQL 須涵蓋 ${id}`);
  }
  assert.ok(!/SET[^;]*credit_cost\s*=/.test(sql), "不可改價格");
  assert.ok(!/SET[^;]*enabled\s*=/.test(sql), "不可改開關");
  assert.ok(sql.includes("SELECT tool_id, model, enabled, credit_cost"), "附驗證查詢");
});

check("公開文案無新模型名（tools 描述/名稱不含 FLUX.2/Klein/Super VL）", () => {
  for (const id of [...EDIT_TOOLS, "img-generate", "img-ocr"]) {
    const t = getTool(id);
    assert.ok(t, id);
    const pub = `${t.name} ${t.description} ${t.ai?.note ?? ""}`;
    for (const banned of ["FLUX", "Klein", "Super VL", "Nemotron", "NVIDIA", "Qwen"]) {
      assert.ok(!pub.includes(banned), `${id} 公開文案不可含 ${banned}`);
    }
    assert.ok(t.isAi, `${id} 須有 AI 標示`);
  }
});

check("img-watermark-remove 為本地傳統演算法，不受模型下架影響", () => {
  const t = getTool("img-watermark-remove");
  assert.ok(t && !t.isAi && !t.aiModel, "去浮水印無 AI 模式");
  assert.ok(t.engine.includes("傳統演算法"), "引擎為本地擴散填補");
});

console.log(`\nAI model migration tests: ${passed} passed, 0 failed`);
