// 圖片工具批次 1 測試（2026-12-15）：AI 擴圖、證件照、QR Code、圖片取色、圖片加字。
// 執行：npm run test:image-tools-batch1
// 涵蓋：登錄（100 工具、價格、addedAt、AI 標示、無比對滑桿）、取色 median-cut、
// QR Wi-Fi 字串跳脫、證件照尺寸與 4×6 排版、擴圖幾何、後台設定預設、
// /api/jobs 伺服器端計價接線、公開設定 API 暴露、AI 設定與預設提示詞、
// 工作區接線（客製化元件、render-before-charge、誠實文案、無模型名）。
// 真實瀏覽器行為由 scripts/cdp-image-tools-batch1.mjs 驗證。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_ID_PHOTO,
  FEATURE_QR_CODE,
  FEATURE_PALETTE,
  FEATURE_IMAGE_TEXT,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_ID_PHOTO,
  DEFAULT_QR_CODE,
  DEFAULT_PALETTE,
  DEFAULT_IMAGE_TEXT,
} from "../src/lib/feature-settings";
import { extractPalette, rgbToHex } from "../src/lib/palette";
import {
  OUTPAINT_SHAPES,
  outpaintGeometry,
  ID_PHOTO_SIZES,
  ID_PHOTO_SHEET,
  idPhotoSheetLayout,
  buildWifiQrString,
  escapeWifiField,
} from "../src/lib/image-tools";
import { calculateDynamicToolCost } from "../src/lib/pricing";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

const NEW_TOOLS = [
  { id: "img-outpaint", price: 50, isAi: true },
  { id: "img-id-photo", price: 15, isAi: false },
  { id: "img-qr", price: 5, isAi: false },
  { id: "img-palette", price: 5, isAi: false },
  { id: "img-text", price: 8, isAi: false },
] as const;

// ---------- 1. 登錄 ----------
check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "工具 id 不可重複");
});

check("登錄：五個新工具皆圖片分類、價格正確、addedAt 2026-12-15、須登入、非 PRO", () => {
  for (const { id, price } of NEW_TOOLS) {
    const tool = getTool(id)!;
    assert.ok(tool, `找不到 ${id}`);
    assert.equal(tool.category, "image", id);
    assert.equal(tool.creditCost, price, id);
    assert.equal(tool.addedAt, "2026-12-15", id);
    assert.equal(tool.requiresLogin, true, id);
    assert.equal(tool.requiresPro, false, id);
    assert.equal(tool.comingSoon, undefined, id);
    assert.equal(tool.multiFile, false, id);
  }
});

check("登錄：只有擴圖是 AI（有 AI 標示與誠實說明），其餘四個不是 AI", () => {
  for (const { id, isAi } of NEW_TOOLS) {
    const tool = getTool(id)!;
    assert.equal(Boolean(tool.isAi), isAi, id);
    if (!isAi) {
      assert.equal(tool.ai, undefined, `${id} 不該有 AI 模式`);
      assert.ok(tool.description.includes("不使用 AI"), `${id} 說明須明講不使用 AI`);
    }
  }
  const outpaint = getTool("img-outpaint")!;
  assert.equal(outpaint.ai?.cost, 50);
  assert.ok(outpaint.ai!.note.includes("由 AI 生成"), "AI 說明須明講延伸區域由 AI 生成");
  assert.ok(outpaint.description.includes("傳送至 AI 服務"), "說明須明講照片會傳送至 AI 服務");
});

check("登錄：五個新工具都不開前後比對滑桿", () => {
  for (const { id } of NEW_TOOLS) {
    assert.ok(!getTool(id)!.compareBeforeAfter, `${id} 不應開啟比對`);
  }
});

check("登錄：公開文案沒有模型／供應商名稱", () => {
  const forbidden = ["NVIDIA", "FLUX.1", "FLUX.2", "Klein", "Super VL", "Super-VL", "Schnell", "Kontext", "Qwen", "Nemotron"];
  for (const { id } of NEW_TOOLS) {
    const tool = getTool(id)!;
    for (const w of forbidden) {
      assert.ok(!tool.name.includes(w) && !tool.description.includes(w), `${id} 文案不可提 ${w}`);
      assert.ok(!(tool.ai?.note ?? "").includes(w), `${id} AI 說明不可提 ${w}`);
    }
  }
  // 工作區元件同樣不可出現模型名（aiModel 只在管理後台顯示）。
  for (const f of [
    "src/components/OutpaintWorkspace.tsx",
    "src/components/IdPhotoWorkspace.tsx",
    "src/components/QrWorkspace.tsx",
    "src/components/PaletteWorkspace.tsx",
    "src/components/TextOnImageWorkspace.tsx",
    "src/components/image-tool-shared.tsx",
  ]) {
    for (const w of forbidden) {
      assert.ok(!src(f).includes(w), `${f} 不可提 ${w}`);
    }
    assert.ok(!src(f).includes("aiModel"), `${f} 不可渲染 aiModel`);
  }
});

// ---------- 2. 取色 median-cut ----------
function syntheticPixels(blocks: { rgb: [number, number, number]; count: number }[]): Uint8ClampedArray {
  const total = blocks.reduce((a, b) => a + b.count, 0);
  const data = new Uint8ClampedArray(total * 4);
  let i = 0;
  for (const b of blocks) {
    for (let n = 0; n < b.count; n++) {
      data[i] = b.rgb[0];
      data[i + 1] = b.rgb[1];
      data[i + 2] = b.rgb[2];
      data[i + 3] = 255;
      i += 4;
    }
  }
  return data;
}

check("取色：已知色塊的主色與覆蓋率正確回收，總和約 100%", () => {
  const data = syntheticPixels([
    { rgb: [255, 0, 0], count: 500 },
    { rgb: [0, 128, 255], count: 300 },
    { rgb: [0, 200, 0], count: 200 },
  ]);
  const colors = extractPalette(data, 6);
  const byHex = new Map(colors.map((c) => [c.hex, c]));
  assert.ok(byHex.has("#FF0000"), `應有紅色，實際 ${colors.map((c) => c.hex).join(",")}`);
  assert.ok(byHex.has("#0080FF"), "應有藍色");
  assert.ok(byHex.has("#00C800"), "應有綠色");
  assert.ok(Math.abs(byHex.get("#FF0000")!.percent - 50) <= 1, "紅色約 50%");
  assert.ok(Math.abs(byHex.get("#0080FF")!.percent - 30) <= 1, "藍色約 30%");
  const sum = colors.reduce((a, c) => a + c.percent, 0);
  assert.ok(Math.abs(sum - 100) <= 1, `覆蓋率總和約 100，實際 ${sum}`);
  assert.equal(colors[0].hex, "#FF0000", "依覆蓋率排序，第一名是紅色");
});

check("取色：純色圖只回一色 100%（不湊數）；透明像素不計入", () => {
  const solid = syntheticPixels([{ rgb: [18, 52, 86], count: 400 }]);
  const colors = extractPalette(solid, 6);
  assert.equal(colors.length, 1);
  assert.equal(colors[0].hex, "#123456");
  assert.equal(colors[0].percent, 100);

  const withTransparent = syntheticPixels([{ rgb: [255, 255, 255], count: 100 }]);
  const transparent = new Uint8ClampedArray(100 * 4); // alpha 全 0
  const merged = new Uint8ClampedArray(withTransparent.length + transparent.length);
  merged.set(withTransparent);
  merged.set(transparent, withTransparent.length);
  const c2 = extractPalette(merged, 4);
  assert.equal(c2.length, 1);
  assert.equal(c2[0].hex, "#FFFFFF");
  assert.equal(c2[0].percent, 100);
  assert.equal(extractPalette(new Uint8ClampedArray(0), 6).length, 0);
  assert.equal(rgbToHex(255, 128, 0), "#FF8000");
});

// ---------- 3. QR Wi-Fi 字串 ----------
check("QR：Wi-Fi 字串格式與跳脫（\\ ; , \" :）", () => {
  assert.equal(
    buildWifiQrString({ ssid: "HomeWiFi", password: "secret123", encryption: "WPA" }),
    "WIFI:T:WPA;S:HomeWiFi;P:secret123;;",
  );
  assert.equal(
    buildWifiQrString({ ssid: "Cafe;5G", password: 'p@ss:word,"x"', encryption: "WPA" }),
    'WIFI:T:WPA;S:Cafe\\;5G;P:p@ss\\:word\\,\\"x\\";;',
  );
  assert.equal(
    buildWifiQrString({ ssid: "OpenNet", password: "", encryption: "nopass" }),
    "WIFI:T:nopass;S:OpenNet;;",
  );
  assert.equal(
    buildWifiQrString({ ssid: "Old", password: "abcde", encryption: "WEP" }),
    "WIFI:T:WEP;S:Old;P:abcde;;",
  );
  assert.equal(escapeWifiField("a\\b"), "a\\\\b");
});

// ---------- 4. 證件照尺寸與排版 ----------
check("證件照：一吋 295×413、二吋 413×531（300dpi）", () => {
  const one = ID_PHOTO_SIZES.find((s) => s.id === "1inch")!;
  const two = ID_PHOTO_SIZES.find((s) => s.id === "2inch")!;
  assert.deepEqual([one.pxW, one.pxH], [295, 413]);
  assert.deepEqual([two.pxW, two.pxH], [413, 531]);
  assert.deepEqual([one.cmW, one.cmH], [2.5, 3.5]);
  assert.deepEqual([two.cmW, two.cmH], [3.5, 4.5]);
});

check("證件照：4×6 排版（1800×1200）格子全部落在紙內且不重疊", () => {
  assert.deepEqual([ID_PHOTO_SHEET.pxW, ID_PHOTO_SHEET.pxH], [1800, 1200]);
  for (const size of ID_PHOTO_SIZES) {
    const layout = idPhotoSheetLayout(size);
    assert.equal(layout.positions.length, layout.count);
    assert.ok(layout.count >= 4, `${size.id} 至少排 4 張`);
    for (const pos of layout.positions) {
      assert.ok(pos.x >= 0 && pos.y >= 0, "位置不可為負");
      assert.ok(pos.x + size.pxW <= 1800, `${size.id} 右邊超出紙`);
      assert.ok(pos.y + size.pxH <= 1200, `${size.id} 下邊超出紙`);
    }
    // 不重疊：任兩格矩形不相交。
    for (let i = 0; i < layout.positions.length; i++) {
      for (let j = i + 1; j < layout.positions.length; j++) {
        const a = layout.positions[i];
        const b = layout.positions[j];
        const overlap =
          a.x < b.x + size.pxW && b.x < a.x + size.pxW && a.y < b.y + size.pxH && b.y < a.y + size.pxH;
        assert.ok(!overlap, `${size.id} 格子 ${i}/${j} 重疊`);
      }
    }
  }
  // 一吋 5×2=10 張、二吋 4×2=8 張（gap 24）。
  assert.equal(idPhotoSheetLayout(ID_PHOTO_SIZES[0]).count, 10);
  assert.equal(idPhotoSheetLayout(ID_PHOTO_SIZES[1]).count, 8);
});

// ---------- 5. 擴圖幾何 ----------
check("擴圖：直式照片延伸 16:9，畫布比例正確、原圖置中不縮放", () => {
  const shape = OUTPAINT_SHAPES.find((s) => s.id === "16:9")!;
  const geo = outpaintGeometry(600, 900, shape);
  assert.equal(geo.extends, true);
  assert.ok(Math.abs(geo.canvasW / geo.canvasH - 16 / 9) < 0.01, "畫布比例 16:9");
  assert.equal(geo.canvasH, 900, "高度不變（左右延伸）");
  assert.equal(geo.origW, 600);
  assert.equal(geo.origH, 900);
  assert.ok(Math.abs(geo.origX - (geo.canvasW - 600) / 2) <= 1, "原圖水平置中");
  assert.equal(geo.origY, 0);
  assert.equal(geo.scaledDown, false);
});

check("擴圖：橫式照片延伸 9:16（上下延伸）；已符合比例時 extends=false", () => {
  const tall = OUTPAINT_SHAPES.find((s) => s.id === "9:16")!;
  const geo = outpaintGeometry(1600, 900, tall);
  assert.equal(geo.canvasW, 1600, "寬度不變（上下延伸）");
  assert.ok(Math.abs(geo.canvasW / geo.canvasH - 9 / 16) < 0.01);
  assert.ok(Math.abs(geo.origY - (geo.canvasH - 900) / 2) <= 1, "原圖垂直置中");

  const wide = OUTPAINT_SHAPES.find((s) => s.id === "16:9")!;
  const same = outpaintGeometry(1600, 900, wide);
  assert.equal(same.extends, false, "已是 16:9 不該再延伸收費");
  const square = OUTPAINT_SHAPES.find((s) => s.id === "1:1")!;
  assert.equal(outpaintGeometry(1000, 1000, square).extends, false);
  assert.equal(outpaintGeometry(1000, 1000, wide).extends, true);
});

check("擴圖：超大照片畫布長邊夾在 4096，原圖等比縮小並標記", () => {
  const shape = OUTPAINT_SHAPES.find((s) => s.id === "16:9")!;
  const geo = outpaintGeometry(6000, 4000, shape);
  assert.ok(Math.max(geo.canvasW, geo.canvasH) <= 4096);
  assert.equal(geo.scaledDown, true);
  assert.ok(Math.abs(geo.origW / geo.origH - 6000 / 4000) < 0.01, "原圖比例不變");
});

// ---------- 6. 後台設定與計價接線 ----------
check("設定：四個新 key 與預設價格（15/5/5/8）", () => {
  assert.equal(FEATURE_ID_PHOTO, "feature_id_photo");
  assert.equal(FEATURE_QR_CODE, "feature_qr_code");
  assert.equal(FEATURE_PALETTE, "feature_palette");
  assert.equal(FEATURE_IMAGE_TEXT, "feature_image_text");
  assert.deepEqual(DEFAULT_ID_PHOTO, { enabled: true, pricePoints: 15 });
  assert.deepEqual(DEFAULT_QR_CODE, { enabled: true, pricePoints: 5 });
  assert.deepEqual(DEFAULT_PALETTE, { enabled: true, pricePoints: 5 });
  assert.deepEqual(DEFAULT_IMAGE_TEXT, { enabled: true, pricePoints: 8 });
  for (const k of [FEATURE_ID_PHOTO, FEATURE_QR_CODE, FEATURE_PALETTE, FEATURE_IMAGE_TEXT]) {
    assert.ok((FEATURE_SETTING_KEYS as readonly string[]).includes(k), `${k} 須登錄`);
    assert.ok(k in FEATURE_DEFAULTS, `${k} 須有預設值`);
  }
  assert.equal(FEATURE_SETTING_KEYS.length, 43);
});

check("計價：管理員覆寫價取代登錄價（非相加）", () => {
  const tool = getTool("img-id-photo")!;
  const overridden = calculateDynamicToolCost(tool, {}, 1, false, { isFreeTrial: false, discountPercent: 0 }, 20);
  assert.equal(overridden.totalCost, 20);
  const def = calculateDynamicToolCost(tool, {}, 1, false, { isFreeTrial: false, discountPercent: 0 });
  assert.equal(def.totalCost, 15);
});

check("接線：/api/jobs 四個工具都有開關與單價區塊並進覆寫鏈", () => {
  const route = src("src/app/api/jobs/route.ts");
  for (const [toolId, getter, priceVar] of [
    ["img-id-photo", "getIdPhotoSettings", "idPhotoPrice"],
    ["img-qr", "getQrCodeSettings", "qrCodePrice"],
    ["img-palette", "getPaletteSettings", "palettePrice"],
    ["img-text", "getImageTextSettings", "imageTextPrice"],
  ] as const) {
    assert.ok(route.includes(`tool.id === "${toolId}"`), `jobs route 沒有 ${toolId} 區塊`);
    assert.ok(route.includes(getter), `jobs route 沒有引用 ${getter}`);
    assert.ok(route.includes(priceVar), `jobs route 沒有 ${priceVar}`);
  }
  assert.ok(
    route.includes("docMediaCompressPrice ?? idPhotoPrice ?? qrCodePrice ?? palettePrice ?? imageTextPrice"),
    "覆寫鏈須包含四個新價格",
  );
});

check("接線：公開設定 API 暴露四個價格 + AI 擴圖價格（單一真相來源）", () => {
  const route = src("src/app/api/features/public/route.ts");
  for (const key of ["idPhoto", "qrCode", "palette", "imageText", "aiOutpaint"]) {
    assert.ok(route.includes(`${key}: { enabled:`), `公開 API 沒有 ${key}`);
  }
  assert.ok(route.includes('getAiConfig("img-outpaint")'), "AI 擴圖價格須讀 AI 設定");
});

check("接線：/admin/features 有 19–22 區；seed 與 SQL 都有四個設定（SQL 冪等、無 // 註解）", () => {
  const page = src("src/app/admin/features/page.tsx");
  for (const [title, key] of [
    ["19. 證件照製作", "FEATURE_ID_PHOTO"],
    ["20. QR Code 產生 / 辨識", "FEATURE_QR_CODE"],
    ["21. 圖片取色", "FEATURE_PALETTE"],
    ["22. 圖片加字", "FEATURE_IMAGE_TEXT"],
  ] as const) {
    assert.ok(page.includes(title), `管理頁沒有「${title}」區`);
    assert.ok(page.includes(key), `管理頁沒有 ${key}`);
  }
  assert.ok(page.includes("22 項功能"), "管理頁須為 22 項功能");
  const seed = src("src/lib/seed.ts");
  const sql = src("scripts/sql/image-tools-batch1.sql");
  assert.ok(existsSync("scripts/sql/image-tools-batch1.sql"));
  for (const k of ["feature_id_photo", "feature_qr_code", "feature_palette", "feature_image_text"]) {
    assert.ok(seed.includes(k), `seed 沒有 ${k}`);
    assert.ok(sql.includes(k), `SQL 沒有 ${k}`);
  }
  assert.ok(sql.includes("on conflict (key) do nothing"), "SQL 必須冪等");
  assert.ok(!sql.includes("//"), "SQL 不可用 // 註解");
  assert.ok(sql.includes("自我檢查"));
});

// ---------- 7. AI 擴圖接線 ----------
check("AI：img-outpaint 在 AI 設定（50 點、現行允許模型）與 /api/ai/run 預設提示", () => {
  const config = src("src/lib/ai/config.ts");
  assert.ok(config.includes('"img-outpaint"'), "AiToolId 須含 img-outpaint");
  assert.ok(config.includes("延伸區域由 AI 生成，原圖部分保持原樣"), "誠實說明須在 AI 設定");
  const route = src("src/app/api/ai/run/route.ts");
  assert.ok(route.includes('toolId === "img-outpaint"'), "ai/run 須有擴圖分支");
  assert.ok(route.includes("ai_outpaint"), "輸出檔名基底 ai_outpaint（副檔名依實際 mime：jpg/png）");
  assert.ok(route.includes("center must stay completely unchanged"), "預設提示須要求中央原圖不變");
  // 擴圖不另設 feature-settings 價格（單一真相來源 = AI 設定）。
  assert.ok(!src("src/lib/feature-settings.ts").includes("outpaint"), "feature-settings 不該有擴圖價格");
});

check("AI：擴圖工作區墊邊、合成貼回原圖、只送 prompt+image", () => {
  const ws = src("src/components/OutpaintWorkspace.tsx");
  assert.ok(ws.includes("runAiTool"), "須走 runAiTool");
  assert.ok(ws.includes("drawPadded"), "須先墊邊");
  assert.ok(ws.includes("geoSnapshot.origX"), "合成須把原圖貼回中央位置");
  assert.ok(ws.includes("AI 生成"), "須有 AI 標示");
  assert.ok(ws.includes("傳送至 AI 服務"), "須明講照片傳送至 AI 服務");
  assert.ok(!ws.includes("aspect_ratio") && !ws.includes("seed:"), "不可發明額外請求欄位");
});

// ---------- 8. 工作區接線與誠實文案 ----------
check("接線：工具頁與分類工作室都路由五個客製化工作區", () => {
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  const studio = src("src/components/CategoryStudio.tsx");
  for (const comp of [
    "OutpaintWorkspace",
    "IdPhotoWorkspace",
    "QrWorkspace",
    "PaletteWorkspace",
    "TextOnImageWorkspace",
  ]) {
    assert.ok(page.includes(`<${comp} />`), `工具頁沒有路由 ${comp}`);
    assert.ok(studio.includes(`<${comp} key={tool.id} />`), `分類工作室沒有路由 ${comp}`);
  }
});

check("誠實：各工作區明講限制（換底單色、QR 辨識失敗不扣點、Wi-Fi 明文、取色平均色）", () => {
  assert.ok(src("src/components/IdPhotoWorkspace.tsx").includes("單色背景"), "證件照須明講換底適合單色背景");
  assert.ok(src("src/components/IdPhotoWorkspace.tsx").includes("沒有臉部自動偵測"), "證件照不可假裝有臉部偵測");
  const qr = src("src/components/QrWorkspace.tsx");
  assert.ok(qr.includes("找不到 QR Code"), "QR 辨識失敗須明講");
  assert.ok(qr.includes("沒有扣點"), "QR 辨識失敗須明講不扣點");
  assert.ok(qr.includes("密碼明文"), "Wi-Fi QR 須明講密碼明文");
  assert.ok(src("src/components/PaletteWorkspace.tsx").includes("平均色"), "取色須明講主色是平均色");
  assert.ok(src("src/components/TextOnImageWorkspace.tsx").includes("原圖解析度"), "加字須明講原圖解析度");
});

check("收費：共用流程先渲染才 POST /api/jobs，成功 PATCH completed、失敗 PATCH failed", () => {
  const shared = src("src/components/image-tool-shared.tsx");
  const renderIdx = shared.indexOf("await args.render(report)");
  const postIdx = shared.indexOf('fetch("/api/jobs"');
  assert.ok(renderIdx > 0 && postIdx > renderIdx, "render 必須在 POST /api/jobs 之前");
  assert.ok(shared.includes('status: "completed"'));
  assert.ok(shared.includes('status: "failed"'));
  // QR 辨識：解碼在建立任務之前（找不到不扣點）。
  const qr = src("src/components/QrWorkspace.tsx");
  assert.ok(qr.indexOf("decodeQrFromFile(f)") < qr.indexOf('params: { mode: "decode" }'));
});

console.log(`\nimage-tools-batch1: ${passed} checks passed`);
