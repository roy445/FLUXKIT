// 前後比對滑桿 opt-in 旗標測試（node --loader tsx 執行）
// 執行：npm run test:compare-flag
// 背景：通用 ToolWorkspace 曾用 `category === "image"` 一刀切，對所有圖片工具
// 都顯示 BeforeAfter——格式轉換（像素相同）、裁切（構圖不同）、拼貼（多張合
// 一張）等根本不該比對。改為每工具明確 opt-in：只有輸出是「同一張圖的視覺
// 修改版」、比對能幫助判斷效果的工具才開 compareBeforeAfter，預設關閉，
// 新工具不會意外拿到滑桿。元件接線檢查讀原始檔確認。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { TOOLS, getTool } from "../src/lib/tools";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

function src(path: string) {
  return readFileSync(path, "utf-8");
}

// 恰好 12 個工具開旗標：輸出是同一張輸入圖的視覺修改版，比對能判斷效果。
const KEEP = [
  "img-upscale",
  "img-repair",
  "img-bgremove",
  "img-effects",
  "img-tint",
  "img-threshold",
  "img-watermark",
  "img-watermark-remove",
  // AI 圖片批次 5（2026-12-15）：輸出皆為同一張圖的視覺修改版，開比對。
  "img-object-remove",
  "img-colorize",
  "img-style",
  // 隱私批次 7（2026-12-15）：人臉遮罩輸出是同一張圖的視覺修改版，開比對。
  "img-face-blur",
];

// 明確不開的圖片工具：像素相同只換格式／尺寸／構圖不同／多張合併或拆分／
// 非圖片輸出／沒有輸入圖／設計成品與原圖長寬比不同，比對無意義或誤導。
const NO_COMPARE_IMAGE = [
  "img-convert",
  "img-resize",
  "img-crop",
  "img-compress",
  "img-rotate",
  "img-collage",
  "img-split",
  "img-gif",
  "img-gif-compress",
  "img-ocr",
  "img-generate",
  "img-info",
  "img-template",
  "img-collage-monthly",
  // 圖片工具批次 1（2026-12-15）：擴圖比例改變、證件照裁切構圖不同、
  // QR／取色非同一張圖修改、加字是設計成品，皆不開比對滑桿。
  "img-outpaint",
  "img-id-photo",
  "img-qr",
  "img-palette",
  "img-text",
  // 隱私批次 7（2026-12-15）：相似查找多張分組、去 EXIF 像素相同，皆不開比對。
  "img-similar",
  "img-exif-strip",
];

check("registry: 恰好 12 個工具開啟 compareBeforeAfter", () => {
  for (const id of KEEP) assert.equal(getTool(id)?.compareBeforeAfter, true, id);
  const flagged = TOOLS.filter((t) => t.compareBeforeAfter === true).map((t) => t.id);
  assert.deepEqual(flagged.sort(), [...KEEP].sort(), "只能有這 12 個工具開旗標");
});

check("registry: 明確不比對的 21 個圖片工具旗標皆為 falsy", () => {
  for (const id of NO_COMPARE_IMAGE) {
    assert.ok(getTool(id), `${id} 應存在於工具註冊`);
    assert.ok(!getTool(id)?.compareBeforeAfter, `${id} 不應開啟比對`);
  }
});

check("registry: 全部非圖片工具旗標皆為 falsy", () => {
  const nonImage = TOOLS.filter((t) => t.category !== "image");
  assert.ok(nonImage.length > 0, "應有非圖片工具");
  for (const t of nonImage) {
    assert.ok(!t.compareBeforeAfter, `${t.id}（${t.category}）不應開啟比對`);
  }
});

check("registry: 全部圖片工具都已明確分類（開或不開皆有列入）", () => {
  const imageIds = TOOLS.filter((t) => t.category === "image").map((t) => t.id);
  assert.deepEqual(
    imageIds.sort(),
    [...KEEP, ...NO_COMPARE_IMAGE].sort(),
    "圖片工具清單若新增，須先決定比對旗標再更新此測試",
  );
});

// ---------- 元件接線 ----------
check("ToolWorkspace: showCompare 改用旗標，不再用 category === \"image\" 一刀切", () => {
  const s = src("src/components/ToolWorkspace.tsx");
  assert.ok(s.includes("tool.compareBeforeAfter === true"), "showCompare 須讀旗標");
  assert.ok(!s.includes('tool.category === "image"'), " blanket 圖片類規則應已移除");
  assert.ok(s.includes("<BeforeAfter beforeUrl={originalUrls[i]}"), "開旗標工具仍顯示滑桿");
  assert.ok(s.includes('checkerboard={toolId === "img-bgremove"}'), "去背棋盤格背景保留");
  assert.ok(s.includes("results.length === files.length"), "其餘顯示條件保留");
});

check("專用工作區：修復／浮水印／去浮水印保留滑桿，但以工具旗標為唯一依據", () => {
  for (const [path, toolConst, label] of [
    ["src/components/RepairWorkspace.tsx", "REPAIR_TOOL", "修復後"],
    ["src/components/WatermarkWorkspace.tsx", "WM_TOOL", "加浮水印後"],
    ["src/components/WatermarkRemoveWorkspace.tsx", "REMOVE_TOOL", "去浮水印後"],
  ] as const) {
    const s = src(path);
    assert.ok(s.includes("import { BeforeAfter }"), `${path} 應保留 BeforeAfter`);
    assert.ok(
      s.includes(`${toolConst}.compareBeforeAfter === true`),
      `${path} 須以 ${toolConst}.compareBeforeAfter 守門，而非寫死 true`,
    );
    assert.ok(s.includes(`afterLabel="${label}"`), `${path} 標籤不變`);
  }
});

check("專用工作區：照片套版／月報拼貼已移除 BeforeAfter，結果卡保留成功訊息與下載", () => {
  for (const [path, successText] of [
    ["src/components/PhotoTemplateWorkspace.tsx", "套版已匯出"],
    ["src/components/PhotoCollageWorkspace.tsx", "拼貼已匯出"],
  ] as const) {
    const s = src(path);
    assert.ok(!s.includes("BeforeAfter"), `${path} 不應再有 BeforeAfter`);
    assert.ok(!s.includes("第一張原圖"), `${path} 不應再拿第一張原圖比對整張拼貼`);
    assert.ok(s.includes(successText), `${path} 成功訊息保留`);
    assert.ok(s.includes("下載成品"), `${path} 下載按鈕保留`);
  }
});

check("CategoryStudio 落到通用工作區的套版／拼貼同樣受旗標守門", () => {
  // CategoryStudio 對 img-template / img-collage-monthly 不走專用工作區，
  // 而是落到 ToolWorkspace；旗標在 ToolWorkspace 守門即覆蓋此路徑。
  const s = src("src/components/CategoryStudio.tsx");
  assert.ok(!s.includes("PhotoTemplateWorkspace"), "CategoryStudio 不直連套版工作區");
  assert.ok(!s.includes("PhotoCollageWorkspace"), "CategoryStudio 不直連拼貼工作區");
  assert.ok(
    src("src/components/ToolWorkspace.tsx").includes("tool.compareBeforeAfter === true"),
    "通用工作區旗標守門覆蓋 CategoryStudio 落點",
  );
});

console.log(`\ncompare-flag: ${passed} checks passed`);
