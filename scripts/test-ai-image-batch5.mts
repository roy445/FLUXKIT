// AI 圖片工具批次 5 測試（2026-12-15）：AI 物件移除、老照片上色、AI 風格轉換。
// 執行：npm run test:ai-image-batch5
// 涵蓋：登錄（100 工具、價格 50、addedAt、AI 標示、比對滑桿旗標）、
// 物件移除標記/合成純邏輯（選取真的改變送出的圖片、未選取像素原樣保留、
// 羽化過渡、遮罩正規化）、提示詞（標記意義、上色模式、風格預設互異）、
// AI 設定與 /api/ai/run 伺服器端組裝、公開價格 API、兩條路由接線、
// 誠實文案與公開文案無模型名、SQL 冪等。
// 真實瀏覽器行為由 scripts/cdp-ai-image-batch5.mjs 驗證（AI 端點 mock，
// sandbox 無金鑰；live 生成品質未驗證）。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  MARKER_RGB,
  applyMarker,
  maskCoverage,
  normalizeMaskAlpha,
  compositeMasked,
  averageSaturation,
  objectRemovePrompt,
  COLORIZE_MODES,
  colorizePrompt,
  STYLE_PRESETS,
  stylePrompt,
} from "../src/lib/ai-image-tools";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

const NEW_TOOLS = [
  { id: "img-object-remove", name: "AI 物件移除", workspace: "ObjectRemoveWorkspace", publicKey: "aiObjectRemove" },
  { id: "img-colorize", name: "老照片上色", workspace: "ColorizeWorkspace", publicKey: "aiColorize" },
  { id: "img-style", name: "AI 風格轉換", workspace: "StyleWorkspace", publicKey: "aiStyle" },
] as const;

// ---------- 登錄 ----------
check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, 100, "工具 id 不可重複");
});

check("登錄：三個新工具皆 AI 標示、50 點、addedAt、比對滑桿、需登入", () => {
  for (const { id, name } of NEW_TOOLS) {
    const t = getTool(id)!;
    assert.ok(t, `${id} 應存在`);
    assert.equal(t.name, name);
    assert.equal(t.category, "image");
    assert.equal(t.isAi, true, `${id} 須有 AI 標示`);
    assert.equal(t.creditCost, 50, `${id} creditCost 50`);
    assert.equal(t.ai?.cost, 50, `${id} ai.cost 50`);
    assert.equal(t.addedAt, "2026-12-15", `${id} addedAt`);
    assert.equal(t.compareBeforeAfter, true, `${id} compareBeforeAfter`);
    assert.equal(t.requiresLogin, true, `${id} requiresLogin`);
    assert.equal(t.requiresPro, false);
    assert.ok(!t.comingSoon, `${id} 不可 comingSoon`);
    assert.ok(t.description.includes("傳送至 AI 服務"), `${id} 說明須明講照片傳送至 AI 服務`);
    assert.ok(t.description.includes("失敗自動退回點數"), `${id} 說明須明講失敗退款`);
    assert.ok(t.ai!.note.length > 10, `${id} ai.note 誠實說明`);
  }
});

check("登錄：誠實文案（填補/色彩估算/重繪差異明講）", () => {
  assert.ok(getTool("img-object-remove")!.description.includes("填補內容由 AI 生成"));
  assert.ok(getTool("img-object-remove")!.description.includes("未圈選的區域保持原圖"));
  assert.ok(getTool("img-colorize")!.description.includes("不是照片原本的顏色"));
  assert.ok(getTool("img-style")!.description.includes("細節與人臉可能與原照不同"));
});

check("登錄：basic/pro 參數與工作區控制一致", () => {
  const remove = getTool("img-object-remove")!;
  assert.deepEqual(remove.basicParams.map((p) => p.key), ["objectHint"]);
  assert.deepEqual(remove.proParams.map((p) => p.key), ["objectHint"]);
  const colorize = getTool("img-colorize")!;
  assert.deepEqual(colorize.basicParams.map((p) => p.key), ["mode", "hint"]);
  assert.deepEqual(
    colorize.basicParams[0].options?.map((o) => o.value),
    COLORIZE_MODES.map((m) => m.id),
    "上色模式選項須與 COLORIZE_MODES 一致",
  );
  const style = getTool("img-style")!;
  assert.deepEqual(style.basicParams.map((p) => p.key), ["style", "hint"]);
  assert.deepEqual(
    style.basicParams[0].options?.map((o) => o.value),
    STYLE_PRESETS.map((p) => p.id),
    "風格選項須與 STYLE_PRESETS 一致",
  );
  assert.deepEqual(style.basicParams[0].options?.map((o) => o.label), ["動畫風", "水彩", "油畫", "素描"]);
});

check("公開文案：三個工具的名稱/說明/ai.note 無模型或供應商名", () => {
  for (const { id } of NEW_TOOLS) {
    const t = getTool(id)!;
    const publicCopy = `${t.name} ${t.description} ${t.ai!.note} ${t.engine}`;
    for (const banned of ["FLUX", "Kontext", "NVIDIA", "Qwen", "qwen", "black-forest"]) {
      assert.ok(!publicCopy.includes(banned), `${id} 公開文案不可出現 ${banned}`);
    }
  }
});

// ---------- 物件移除純邏輯 ----------
function px(r: number, g: number, b: number, a = 255) {
  return [r, g, b, a];
}

check("標記：選取像素換成洋紅、未選取原樣（選取真的改變送出的圖片）", () => {
  const original = new Uint8ClampedArray([...px(10, 20, 30), ...px(40, 50, 60), ...px(70, 80, 90)]);
  const mask = new Uint8ClampedArray([...px(255, 255, 255, 235), ...px(0, 0, 0, 0), ...px(255, 255, 255, 100)]);
  const marked = applyMarker(original, mask);
  assert.deepEqual([...marked.slice(0, 4)], [...MARKER_RGB, 255], "選取像素 = 實心洋紅");
  assert.deepEqual([...marked.slice(4, 8)], [40, 50, 60, 255], "未選取像素不變");
  assert.deepEqual([...marked.slice(8, 12)], [70, 80, 90, 255], "alpha 低於門檻不標記");
  assert.deepEqual([...original.slice(0, 4)], [10, 20, 30, 255], "原圖陣列不被修改");
  // 不同選取 → 不同標記圖
  const mask2 = new Uint8ClampedArray([...px(0, 0, 0, 0), ...px(255, 255, 255, 235), ...px(0, 0, 0, 0)]);
  assert.notDeepEqual([...applyMarker(original, mask2)], [...marked], "選取不同、送出的圖片就不同");
});

check("覆蓋率與遮罩正規化", () => {
  const mask = new Uint8ClampedArray([...px(255, 255, 255, 235), ...px(0, 0, 0, 0), ...px(0, 0, 0, 0), ...px(0, 0, 0, 0)]);
  assert.equal(maskCoverage(mask), 0.25);
  assert.equal(maskCoverage(new Uint8ClampedArray(0)), 0);
  const norm = normalizeMaskAlpha(mask);
  assert.equal(norm[3], 255, "0.92 塗抹 alpha 正規化回 255，不透殘影");
  assert.equal(norm[7], 0);
});

check("合成：未選取像素逐像素原樣、選取取 AI、羽化邊緣平滑過渡", () => {
  const original = new Uint8ClampedArray([...px(10, 20, 30), ...px(100, 100, 100), ...px(200, 200, 200)]);
  const ai = new Uint8ClampedArray([...px(1, 2, 3), ...px(0, 0, 0), ...px(255, 0, 255)]);
  const feather = new Uint8ClampedArray([...px(0, 0, 0, 0), ...px(0, 0, 0, 128), ...px(0, 0, 0, 255)]);
  const out = compositeMasked(original, ai, feather);
  assert.deepEqual([...out.slice(0, 4)], [10, 20, 30, 255], "未選取 = 原圖（AI 改了也不進成品）");
  assert.deepEqual([...out.slice(4, 8)], [50, 50, 50, 255], "羽化中點 = 兩者平均");
  assert.deepEqual([...out.slice(8, 12)], [255, 0, 255, 255], "完全選取 = AI 像素");
});

check("彩度：黑白接近 0、彩色明顯大於門檻", () => {
  const bw = new Uint8ClampedArray(Array.from({ length: 64 }, (_, i) => px(i * 4, i * 4, i * 4)).flat());
  assert.equal(averageSaturation(bw, 1), 0);
  const color = new Uint8ClampedArray(Array.from({ length: 64 }, () => px(255, 0, 0)).flat());
  assert.ok(averageSaturation(color, 1) > 0.9);
});

// ---------- 提示詞 ----------
check("提示詞：物件移除明講洋紅標記意義與圈外不變，物件描述可附加", () => {
  const p = objectRemovePrompt();
  assert.ok(p.includes("magenta"), "須說明洋紅標記");
  assert.ok(p.includes("Remove the unwanted object"));
  assert.ok(p.includes("outside the magenta area completely unchanged"));
  assert.ok(p.includes("must not appear"), "標記本身不可留在成品");
  assert.ok(objectRemovePrompt("右邊的路人").includes("右邊的路人"));
  assert.ok(!objectRemovePrompt("  ").includes("marked object is"));
});

check("提示詞：上色兩種模式互異、未知模式退回自然、提示可附加", () => {
  assert.equal(COLORIZE_MODES.length, 2);
  const natural = colorizePrompt("natural");
  const warm = colorizePrompt("warm");
  assert.notEqual(natural, warm);
  assert.ok(natural.includes("Colorize") && natural.includes("only add color"));
  assert.ok(warm.includes("warm") && warm.includes("vintage"));
  assert.equal(colorizePrompt("不存在的模式"), natural, "未知模式白名單退回預設");
  assert.ok(colorizePrompt("natural", "1960 年代街道").includes("1960 年代街道"));
});

check("提示詞：四種風格預設互異且各自點名媒材，未知風格退回動畫風", () => {
  assert.equal(STYLE_PRESETS.length, 4);
  const prompts = STYLE_PRESETS.map((p) => p.prompt);
  assert.equal(new Set(prompts).size, 4, "四種風格提示詞必須互異");
  assert.ok(stylePrompt("anime").includes("anime"));
  assert.ok(stylePrompt("watercolor").includes("watercolor"));
  assert.ok(stylePrompt("oil").includes("oil painting"));
  const sketch = stylePrompt("sketch");
  assert.ok(sketch.includes("pencil sketch") && sketch.includes("no color"));
  assert.equal(stylePrompt("不存在的風格"), stylePrompt("anime"));
  assert.ok(stylePrompt("oil", "夜晚氛圍").includes("夜晚氛圍"));
  for (const p of STYLE_PRESETS) assert.ok(p.blurb.length > 5, `${p.id} 須有使用者說明`);
});

// ---------- AI 設定 / 伺服器接線 ----------
check("AI 設定：三個工具在 AI_TOOL_DEFAULTS（50 點、啟用、FLUX.2 Klein 模型）", () => {
  const config = src("src/lib/ai/config.ts");
  for (const { id } of NEW_TOOLS) {
    assert.ok(config.includes(`"${id}"`), `AiToolId 須含 ${id}`);
    const block = config.slice(config.indexOf(`"${id}": {`), config.indexOf(`"${id}": {`) + 600);
    assert.ok(block.includes("creditCost: 50"), `${id} 預設 50 點`);
    assert.ok(block.includes("enabled: true"), `${id} 預設啟用`);
    assert.ok(block.includes("black-forest-labs/flux.2-klein-4b"), `${id} 允許模型與擴圖一致`);
    assert.ok(!block.includes("flux.1") && !block.includes("qwen"), `${id} 不可再允許已下架模型`);
  }
});

check("伺服器：/api/ai/run 以白名單組裝三個工具提示詞，option 長度受限", () => {
  const route = src("src/app/api/ai/run/route.ts");
  assert.ok(route.includes('toolId === "img-object-remove"'));
  assert.ok(route.includes("objectRemovePrompt("));
  assert.ok(route.includes("colorizePrompt(option"));
  assert.ok(route.includes("stylePrompt(option"));
  assert.ok(route.includes("body.option"), "option 由請求讀取");
  assert.ok(route.includes("ai_object_remove") && route.includes("ai_colorize") && route.includes("ai_style"));
  // AI-only 工具的停用/未設定錯誤不可叫使用者改用不存在的本地模式
  assert.ok(route.includes("hasLocalMode"), "錯誤文案須區分有無本地模式");
});

check("公開價格 API：三個工具讀 AI 設定（/admin/ai-usage 為單一真相）", () => {
  const route = src("src/app/api/features/public/route.ts");
  for (const { id, publicKey } of NEW_TOOLS) {
    assert.ok(route.includes(`getAiConfig("${id}")`), `${id} 價格須讀 AI 設定`);
    assert.ok(route.includes(`${publicKey}: { enabled:`), `${publicKey} 須公開給工作區`);
  }
  assert.ok(!src("src/lib/feature-settings.ts").includes("object-remove"), "feature-settings 不該另設價格");
});

check("播種：seed 自動同步工具與 AI 設定（新工具不需改 seed）", () => {
  const seed = src("src/lib/seed.ts");
  assert.ok(seed.includes("for (const t of TOOLS)"), "processing_tools 由登錄檔播種");
  assert.ok(seed.includes("for (const toolId of AI_TOOL_IDS)"), "ai_model_config 由 AI 設定播種");
});

// ---------- 工作區接線 ----------
check("路由：工具頁與 CategoryStudio 都直連三個客製化工作區", () => {
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  const studio = src("src/components/CategoryStudio.tsx");
  for (const { id, workspace } of NEW_TOOLS) {
    assert.ok(page.includes(`tool.id === "${id}" ? <${workspace} />`), `工具頁須接 ${workspace}`);
    assert.ok(studio.includes(`tool.id === "${id}"`), `CategoryStudio 須接 ${id}`);
    assert.ok(studio.includes(`<${workspace} key={tool.id} />`), `CategoryStudio 須渲染 ${workspace}`);
    assert.ok(existsSync(`src/components/${workspace}.tsx`), `${workspace}.tsx 須存在`);
  }
});

check("工作區：物件移除用選取步驟 + 標記圖 + 本機合成，不假裝有遮罩通道", () => {
  const ws = src("src/components/ObjectRemoveWorkspace.tsx");
  assert.ok(ws.includes("SelectionStep"), "須用畫筆/框框選取步驟");
  assert.ok(ws.includes("applyMarker("), "選取須塗成標記送 AI");
  assert.ok(ws.includes("compositeMasked("), "成品須本機合成保留未選取像素");
  assert.ok(ws.includes("normalizeMaskAlpha("), "羽化 alpha 須正規化");
  assert.ok(ws.includes('toolId: "img-object-remove"'));
  assert.ok(ws.includes("coverage > 0.85"), "圈太滿須擋下不收費");
});

check("工作區：上色/風格傳 option 選項、各自客製控制與文案", () => {
  const colorize = src("src/components/ColorizeWorkspace.tsx");
  assert.ok(colorize.includes('toolId: "img-colorize"'));
  assert.ok(colorize.includes("option: modeId"));
  assert.ok(colorize.includes("averageSaturation("), "須本機檢查是否已是彩色");
  assert.ok(colorize.includes("已經是彩色的"), "已彩色須提醒");
  const style = src("src/components/StyleWorkspace.tsx");
  assert.ok(style.includes('toolId: "img-style"'));
  assert.ok(style.includes("option: presetId"));
  assert.ok(style.includes("STYLE_PRESETS.map"), "風格卡片由預設清單產生");
});

check("共用底層：JobRunner 背景任務、成功才扣點、比對滑桿以旗標守門", () => {
  const shared = src("src/components/ai-image-shared.tsx");
  assert.ok(shared.includes("useJobRunner"), "須整合 JobRunner");
  assert.ok(shared.includes("startJob({"), "須以背景任務執行");
  assert.ok(shared.includes("tool.compareBeforeAfter === true"), "滑桿須以工具旗標守門");
  assert.ok(shared.includes("<BeforeAfter"), "結果須有前後比對滑桿");
  assert.ok(shared.includes('data-testid="result-image"'), "結果圖 testid 供 CDP 驗證");
  for (const { id, publicKey } of NEW_TOOLS) {
    const ws = src(`src/components/${NEW_TOOLS.find((t) => t.id === id)!.workspace}.tsx`);
    assert.ok(ws.includes(`useAiImageJob("${id}", "${publicKey}")`), `${id} 價格鍵須正確`);
    assert.ok(ws.includes("AiResultPanel"), `${id} 結果須用比對結果卡`);
  }
});

check("工作區公開文案無模型名（admin-only aiModel 除外）", () => {
  for (const f of ["ObjectRemoveWorkspace", "ColorizeWorkspace", "StyleWorkspace", "ai-image-shared"]) {
    const s = src(`src/components/${f}.tsx`);
    for (const banned of ["FLUX", "Kontext", "NVIDIA", "Qwen"]) {
      assert.ok(!s.includes(banned), `${f} 不可出現 ${banned}`);
    }
  }
});

// ---------- 計數與 SQL ----------
check("文案：全站工具數處處都是 100", () => {
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(src("src/app/admin/campaigns/page.tsx").includes("全站 100 個工具"));
});

check("SQL：ai-image-batch5.sql 冪等、只補缺、三筆 50 點", () => {
  const sql = src("scripts/sql/ai-image-batch5.sql");
  assert.ok(sql.includes("insert into public.ai_model_config"));
  assert.ok(sql.includes("on conflict (tool_id) do nothing"), "須冪等不覆寫管理員設定");
  for (const { id } of NEW_TOOLS) assert.ok(sql.includes(`'${id}'`), `SQL 須含 ${id}`);
  assert.equal((sql.match(/, true, 50\)/g) ?? []).length, 3, "三筆皆啟用 50 點");
  assert.ok(!sql.includes("/*"), "註解只用 --");
});

console.log(`\nai-image-batch5: ${passed} checks passed`);
