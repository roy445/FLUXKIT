// Region / before-after unit tests (node --loader tsx 執行）
// 執行：npm run test:region
// 遮罩數學是純函式（不需瀏覽器）；元件接線檢查讀原始檔確認。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  clamp01,
  clampRect,
  clampSlider,
  compositePixels,
  displayToImage,
  ellipseToMaskArray,
  featherMask,
  maskBounds,
  maskFraction,
  normalizeRect,
  pointInPolygon,
  polygonToMaskArray,
  rectToMaskArray,
} from "../src/lib/engine/region";
import { getTool, TOOLS } from "../src/lib/tools";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

// ---------- 數值夾取 ----------
check("clamp01: 夾在 0–1", () => {
  assert.equal(clamp01(-0.5), 0);
  assert.equal(clamp01(0.5), 0.5);
  assert.equal(clamp01(1.5), 1);
  assert.equal(clamp01(NaN), 0);
});
check("clampSlider: 滑桿夾在 0–100", () => {
  assert.equal(clampSlider(-20), 0);
  assert.equal(clampSlider(50), 50);
  assert.equal(clampSlider(120), 100);
  assert.equal(clampSlider(NaN), 50);
});

// ---------- 框選矩形 ----------
check("normalizeRect: 反向拖曳仍得正矩形（兩點座標輸入）", () => {
  assert.deepEqual(normalizeRect(100, 80, 40, 40), { x: 40, y: 40, w: 60, h: 40 });
  assert.deepEqual(normalizeRect(10, 10, 10, 15), { x: 10, y: 10, w: 0, h: 5 });
});
check("clampRect: 超出圖片的框選被夾回圖片內，完全在外時寬高為 0", () => {
  assert.deepEqual(clampRect({ x: -10, y: -5, w: 50, h: 40 }, 100, 100), { x: 0, y: 0, w: 40, h: 35 });
  assert.deepEqual(clampRect({ x: 90, y: 90, w: 50, h: 50 }, 100, 100), { x: 90, y: 90, w: 10, h: 10 });
  assert.deepEqual(clampRect({ x: 200, y: 0, w: 10, h: 10 }, 100, 100), { x: 100, y: 0, w: 0, h: 10 });
});
check("rectToMaskArray: 框選範圍填 1，其餘為 0", () => {
  const m = rectToMaskArray({ x: 1, y: 1, w: 2, h: 2 }, 4, 4);
  assert.equal(m.length, 16);
  assert.equal(m[0], 0);
  assert.equal(m[5], 1);
  assert.equal(m[6], 1);
  assert.equal(m[9], 1);
  assert.equal(m[10], 1);
  assert.equal(m[15], 0);
});
check("maskBounds: 空遮罩回 null，有內容回外接矩形", () => {
  assert.equal(maskBounds(new Uint8Array(16), 4, 4), null);
  const m = rectToMaskArray({ x: 1, y: 2, w: 2, h: 1 }, 4, 4);
  assert.deepEqual(maskBounds(m, 4, 4), { x: 1, y: 2, w: 2, h: 1 });
});
check("displayToImage: 顯示座標按比例換算回原圖座標並夾取", () => {
  assert.deepEqual(displayToImage(100, 50, { left: 0, top: 0, width: 400, height: 200 }, 800, 400), { x: 200, y: 100 });
  assert.deepEqual(displayToImage(500, 300, { left: 0, top: 0, width: 400, height: 200 }, 800, 400), { x: 800, y: 400 });
  assert.deepEqual(displayToImage(-10, -10, { left: 0, top: 0, width: 400, height: 200 }, 800, 400), { x: 0, y: 0 });
});

// ---------- 羽化 ----------
check("featherMask: 半徑 0 不變，半徑 1 會擴散但不超過原範圍太多", () => {
  const m = new Uint8Array(25);
  m[12] = 255; // 5x5 中央一點
  assert.deepEqual(featherMask(m, 5, 5, 0), m);
  const f = featherMask(m, 5, 5, 1);
  assert.ok(f[12] > 0 && f[12] < 255, "中心應被攤薄");
  assert.ok(f[11] > 0 && f[13] > 0 && f[7] > 0 && f[17] > 0, "上下左右應擴散");
  assert.equal(f[0], 0, "角落不受影響");
});

// ---------- 合成 ----------
check("compositePixels: 遮罩 0 取原圖、255 取處理結果、中間值內插（含 alpha）", () => {
  const base = new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 255, 10, 20, 30, 255]);
  const proc = new Uint8ClampedArray([200, 210, 220, 0, 200, 210, 220, 0, 200, 210, 220, 0]);
  const mask = new Uint8Array([0, 128, 255]);
  const out = compositePixels(base, proc, mask);
  assert.deepEqual(Array.from(out.slice(0, 4)), [10, 20, 30, 255]);
  assert.deepEqual(Array.from(out.slice(4, 8)), [105, 115, 125, 127]);
  assert.deepEqual(Array.from(out.slice(8, 12)), [200, 210, 220, 0]);
});

// ---------- 工具註冊：哪些支援區域 ----------
check("registry: 恰好六個工具支援區域（升頻/去背/特效/色調/門檻/OCR）", () => {
  const expected = ["img-upscale", "img-bgremove", "img-effects", "img-tint", "img-threshold", "img-ocr"];
  for (const id of expected) assert.equal(getTool(id)?.supportsRegion, true, id);
  const imageTools = TOOLS.filter((t) => t.category === "image");
  assert.equal(imageTools.length, 22); // 18 原有 + img-watermark-remove + img-template + img-collage-monthly + img-gif-compress（vid-watermark / vid-watermark-remove 是影片類）
  for (const t of imageTools) {
    if (!expected.includes(t.id)) assert.equal(t.supportsRegion ?? false, false, `${t.id} 不應支援區域`);
  }
});

check("polygonToMaskArray: 套繩多邊形內為 1，外為 0；少於 3 點為空", () => {
  const tri = polygonToMaskArray([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }], 5, 5);
  assert.equal(tri[0], 1);
  assert.equal(tri[6], 1); // (1,1) 在三角形內
  assert.equal(tri[24], 0); // (4,4) 在外
  assert.equal(tri[18], 0); // (3,3) 在外
  assert.deepEqual(polygonToMaskArray([{ x: 0, y: 0 }, { x: 1, y: 1 }], 3, 3), new Uint8Array(9));
  assert.equal(pointInPolygon(1, 1, [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }]), true);
  assert.equal(pointInPolygon(4, 4, [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }]), false);
});
check("ellipseToMaskArray: 橢圓內為 1，外為 0", () => {
  const m = ellipseToMaskArray({ x: 0, y: 0, w: 4, h: 4 }, 5, 5);
  assert.equal(m[12], 1); // 中心 (2,2)
  assert.equal(m[0], 0); // 角落 (0,0)
  assert.equal(m[2], 1); // 上緣中點 (2,0) 附近
  assert.equal(maskFraction(m) > 0 && maskFraction(m) < 1, true);
  assert.equal(maskFraction(new Uint8Array(4)), 0);
});

// ---------- 元件接線 ----------
check("ToolWorkspace: 區域卡片只在單張圖片時出現，遮罩畫布轉檔後傳進 processTool，結果顯示 BeforeAfter", () => {
  const src = readFileSync("src/components/ToolWorkspace.tsx", "utf-8");
  assert.ok(src.includes("tool.supportsRegion && files.length === 1"));
  assert.ok(src.includes("<RegionSelector file={files[0]} onMaskChange={handleRegionMask}"));
  assert.ok(src.includes("maskCanvasToFile(maskCanvas)"));
  // 進度回報現在經背景執行器的 report（單調保證），遮罩照樣傳進 processTool。
  assert.ok(src.includes("processTool(toolId, files, params, report, regionMask)"));
  assert.ok(src.includes("<BeforeAfter beforeUrl={originalUrls[i]}"));
  assert.ok(src.includes("checkerboard={toolId === \"img-bgremove\"}"));
  assert.ok(src.includes("results.length === files.length"));
});
check("RepairWorkspace: 上傳 → 選取步驟 → 確認處理 → 完成，修復引擎維持 inpaintImage", () => {
  const src = readFileSync("src/components/RepairWorkspace.tsx", "utf-8");
  assert.ok(src.includes("import { BeforeAfter }"));
  assert.ok(src.includes("<BeforeAfter beforeUrl={originalUrl}"));
  assert.ok(!src.includes("setCompare"), "舊的切換式比對應已移除");
  assert.ok(!src.includes("查看原圖遮罩"), "舊的切換按鈕應已移除");
  assert.ok(src.includes("<SelectionStep"), "修復流程改用專用選取步驟");
  assert.ok(src.includes("handleConfirm"), "選取確認後才開始修復");
  assert.ok(src.includes("inpaintImage(file, maskFile"), "修復引擎維持既有 inpaintImage");
  assert.ok(src.includes("<StepIndicator current={1}"), "步驟指示器從上傳開始");
  assert.ok(!src.includes("onMouseDown"), "舊的畫布手繪遮罩已由 SelectionStep 取代");
});
check("RegionSelector: 畫筆 + 框選 + 套繩 + 圓圈 + 復原/清除，遮罩以紅色通道 >128 為準（白筆）", () => {
  const src = readFileSync("src/components/RegionSelector.tsx", "utf-8");
  assert.ok(src.includes("onMaskChange: (maskCanvas: HTMLCanvasElement | null, hasMask: boolean) => void"));
  assert.ok(src.includes("onPointerDown"));
  assert.ok(src.includes("maskCanvasHasContent"));
  assert.ok(src.includes("rgba(255,255,255,0.92)"), "遮罩以白色塗抹（紅色通道 255）");
  assert.ok(src.includes("commit()"), "遮罩只在放開時回傳");
  assert.ok(src.includes('"lasso"'), "套繩模式");
  assert.ok(src.includes('"ellipse"'), "圓圈模式");
  assert.ok(src.includes("fillPolygon"), "套繩放開後閉合填滿");
  assert.ok(src.includes("ctx.ellipse"), "圓圈以橢圓填滿");
  assert.ok(src.includes("Lasso"), "套繩圖示");
});
check("SelectionStep: 專用選取步驟，四種工具 + 步驟指示器 + 未選取時擋下確認", () => {
  const src = readFileSync("src/components/SelectionStep.tsx", "utf-8");
  assert.ok(src.includes("export function SelectionStep"));
  assert.ok(src.includes("export function StepIndicator"));
  assert.ok(src.includes('["上傳", "選取範圍", "確認處理", "完成"]') || src.includes('DEFAULT_STEPS'));
  assert.ok(src.includes("<RegionSelector"), "選取步驟內嵌 RegionSelector");
  assert.ok(src.includes("onConfirm: (maskCanvas: HTMLCanvasElement) => void"), "確認回傳遮罩畫布");
  assert.ok(src.includes("請先選取要處理的範圍"), "未選取時有明確提示");
  assert.ok(src.includes("disabled={disabled || !hasMask || !maskCanvas}"), "未選取時確認按鈕停用");
});
check("BeforeAfter: 拖曳 + 鍵盤 + role=slider，夾取共用 clampSlider", () => {
  const src = readFileSync("src/components/BeforeAfter.tsx", "utf-8");
  assert.ok(src.includes('role="slider"'));
  assert.ok(src.includes("clampSlider"));
  assert.ok(src.includes("aria-valuenow"));
});

console.log(`\nregion: ${passed} checks passed`);
