// 照片套版（IG 生活風格）測試（node --loader tsx 執行）
// 執行：npm run test:photo-templates
// 純函式 + 錄製用 mock Canvas 2D context：證明 5 個套版在 9:16 與 1:1
// 都真的渲染（照片、標題、相框、顆粒都有畫出來），不是佔位符。
// 真實像素與瀏覽器行為（字體、ctx.filter）需由協調員在瀏覽器中驗收。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import {
  PHOTO_TEMPLATES,
  TEMPLATE_SIZES,
  coverPhotoRect,
  wrapTextLines,
  drawPhotoTemplate,
  getPhotoTemplate,
  type TemplateSize,
} from "../src/lib/photo-templates";
import { TOOLS, getTool, toolsByCategory } from "../src/lib/tools";
import {
  FEATURE_PHOTO_TEMPLATES,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_PHOTO_TEMPLATES,
} from "../src/lib/feature-settings";
import { calculateDynamicToolCost } from "../src/lib/pricing";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

// ---------- 錄製用 mock Canvas ----------

interface Call { name: string; args: unknown[]; }

class MockCtx {
  calls: Call[] = [];
  fillStyle: unknown = "";
  strokeStyle: unknown = "";
  lineWidth = 1;
  font = "16px sans-serif";
  textAlign: CanvasTextAlign = "left";
  textBaseline: CanvasTextBaseline = "top";
  globalAlpha = 1;
  filter = "none";
  shadowColor = "";
  shadowBlur = 0;
  shadowOffsetY = 0;
  canvas: MockCanvas;
  constructor(canvas: MockCanvas) { this.canvas = canvas; }
  private rec(name: string, ...args: unknown[]) { this.calls.push({ name, args }); }
  save() { this.rec("save"); }
  restore() { this.rec("restore"); }
  translate() { this.rec("translate"); }
  rotate() { this.rec("rotate"); }
  scale() { this.rec("scale"); }
  beginPath() { this.rec("beginPath"); }
  moveTo() { this.rec("moveTo"); }
  lineTo() { this.rec("lineTo"); }
  arcTo() { this.rec("arcTo"); }
  arc() { this.rec("arc"); }
  bezierCurveTo() { this.rec("bezierCurveTo"); }
  quadraticCurveTo() { this.rec("quadraticCurveTo"); }
  closePath() { this.rec("closePath"); }
  fill() { this.rec("fill"); }
  stroke() { this.rec("stroke"); }
  fillRect(x: number, y: number, w: number, h: number) { this.rec("fillRect", x, y, w, h); }
  rect(x: number, y: number, w: number, h: number) { this.rec("rect", x, y, w, h); }
  strokeRect(x: number, y: number, w: number, h: number) { this.rec("strokeRect", x, y, w, h); }
  clip() { this.rec("clip"); }
  drawImage(...args: unknown[]) { this.rec("drawImage", ...args); }
  fillText(text: string, x?: number, y?: number) { this.rec("fillText", text, x, y); }
  setLineDash(d: number[]) { this.rec("setLineDash", d); }
  measureText(text: string) {
    const m = /(\d+)px/.exec(this.font);
    const size = m ? Number(m[1]) : 16;
    // 中英混合以每字 0.55 個字高估算（只用來驗證斷行邏輯，不代表真實字寬）。
    return { width: [...text].length * size * 0.55 };
  }
  createPattern() { this.rec("createPattern"); return { __pattern: true }; }
  createRadialGradient() {
    this.rec("createRadialGradient");
    return { addColorStop: () => {} };
  }
  createImageData(w: number, h: number) {
    return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  }
  putImageData() { this.rec("putImageData"); }
}

class MockCanvas {
  width: number;
  height: number;
  ctx: MockCtx;
  constructor(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.ctx = new MockCtx(this);
  }
  getContext() { return this.ctx; }
}

// 顆粒磚用 document.createElement("canvas")；測試裡給一個假的。
(globalThis as unknown as { document: unknown }).document = {
  createElement: () => new MockCanvas(128, 128),
};

const FAKE_PHOTO = { naturalWidth: 1200, naturalHeight: 800 } as HTMLImageElement;

function render(templateId: string, size: TemplateSize, showSafeZone = false) {
  const template = getPhotoTemplate(templateId)!;
  const dims = TEMPLATE_SIZES[size];
  const canvas = new MockCanvas(dims.width, dims.height);
  drawPhotoTemplate(canvas.ctx as unknown as CanvasRenderingContext2D, {
    template,
    size,
    photo: FAKE_PHOTO,
    texts: { ...template.defaults, headline: "測試標題十二字", caption: "測試內文", eyebrow: "TEST", datestamp: "2026.12.07" },
    photoSlot: { zoom: 1, offsetX: 0, offsetY: 0, filter: "warm" },
    stickers: [],
    showSafeZone,
  });
  return canvas.ctx;
}

function callsOf(ctx: MockCtx, name: string) {
  return ctx.calls.filter((c) => c.name === name);
}

// ---------- 1. 工具登錄 ----------

check("登錄：img-template 在 TOOLS，分類 圖片工具，12 點，非 PRO、非 AI", () => {
  const tool = getTool("img-template");
  assert.ok(tool, "找不到 img-template");
  assert.equal(tool.category, "image");
  assert.equal(tool.creditCost, 12);
  assert.equal(tool.isAi, undefined);
  assert.equal(tool.requiresPro, false);
  assert.equal(tool.addedAt, "2026-12-07");
  assert.equal(tool.comingSoon, undefined);
  assert.deepEqual(tool.outputFormats, ["PNG", "JPG"]);
  assert.ok(toolsByCategory("image").some((t) => t.id === "img-template"));
  assert.equal(TOOLS.length, 100);
});

// ---------- 2. 模板定義 ----------

check("定義：5 個套版，id 唯一，各有且只有一個照片插槽", () => {
  assert.equal(PHOTO_TEMPLATES.length, 5);
  assert.deepEqual(PHOTO_TEMPLATES.map((t) => t.id), ["minimal", "travel", "food", "daily", "film"]);
  for (const t of PHOTO_TEMPLATES) {
    assert.equal(t.layers.filter((l) => l.type === "photo").length, 1, `${t.id} 照片插槽數量`);
    assert.ok(t.layers.some((l) => l.type === "text" && "slot" in l && l.slot === "headline"), `${t.id} 沒有標題`);
    assert.ok(t.defaults.headline.length > 0, `${t.id} 預設標題為空`);
  }
});

check("定義：所有圖層座標都在 0–1 內，貼紙位置索引有效", () => {
  for (const t of PHOTO_TEMPLATES) {
    for (const l of t.layers) {
      if ("x" in l) {
        assert.ok(l.x >= 0 && l.x <= 1 && l.y >= 0 && l.y <= 1, `${t.id} 圖層座標越界`);
        assert.ok(l.w > 0 && l.w <= 1, `${t.id} 圖層寬度越界`);
        if ("h" in l && typeof l.h === "number") assert.ok(l.h > 0 && l.h <= 1, `${t.id} 圖層高度越界`);
      }
      if (l.type === "sticker") {
        assert.ok(t.stickerSpots[l.spot], `${t.id} 貼紙位置 ${l.spot} 不存在`);
      }
    }
  }
});

check("定義：兩種尺寸（story 1080×1920、post 1080×1080）", () => {
  assert.deepEqual(TEMPLATE_SIZES.story, { width: 1080, height: 1920, label: "限時動態 9:16" });
  assert.deepEqual(TEMPLATE_SIZES.post, { width: 1080, height: 1080, label: "貼文 1:1" });
});

// ---------- 3. cover-fit 數學 ----------

check("cover-fit：正方形照片填滿 9:16 插槽（裁左右）", () => {
  const r = coverPhotoRect(1000, 1000, 1080, 1920, 1, 0, 0);
  assert.equal(r.dw, 1920);
  assert.equal(r.dh, 1920);
  assert.equal(r.dx, -420);
  assert.equal(r.dy, 0);
});

check("cover-fit：zoom 2 放大兩倍，位移會被夾住不露底", () => {
  const r = coverPhotoRect(1000, 1000, 1080, 1080, 2, 0, 0);
  assert.equal(r.dw, 2160);
  assert.equal(r.dx, -540);
  const shifted = coverPhotoRect(1000, 1000, 1080, 1080, 1, 0.5, 0.5);
  // 圖片剛好蓋滿插槽時位移無效（dx 仍為 0，不會露底色）。
  assert.equal(shifted.dx, 0);
  assert.equal(shifted.dy, 0);
  const zoomed = coverPhotoRect(1000, 1000, 1080, 1080, 2, 0.5, 0);
  assert.ok(zoomed.dx <= 0 && zoomed.dx + zoomed.dw >= 1080, "放大後位移仍蓋滿插槽");
});

// ---------- 4. 斷行 ----------

check("斷行：長標題會斷成多行，每行不超過 maxWidth", () => {
  const canvas = new MockCanvas(1080, 1080);
  const ctx = canvas.ctx as unknown as CanvasRenderingContext2D;
  ctx.font = "400 20px sans-serif";
  const lines = wrapTextLines(ctx, "這是一段很長很長很長很長的標題文字", 100, 3);
  assert.ok(lines.length > 1, "應斷成多行");
  assert.ok(lines.length <= 3);
  for (const line of lines.slice(0, -1)) {
    assert.ok(ctx.measureText(line).width <= 100, `行太寬：${line}`);
  }
});

check("斷行：超過 maxLines 時最後一行加省略號", () => {
  const canvas = new MockCanvas(1080, 1080);
  const ctx = canvas.ctx as unknown as CanvasRenderingContext2D;
  ctx.font = "400 20px sans-serif";
  const lines = wrapTextLines(ctx, "這是一段很長很長很長很長很長很長很長的標題文字", 100, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines[1]!.endsWith("…"));
});

// ---------- 5. 每個套版 × 兩種尺寸都真的渲染 ----------

for (const t of PHOTO_TEMPLATES) {
  for (const size of ["story", "post"] as TemplateSize[]) {
    check(`渲染：${t.name}（${t.id}）${size === "story" ? "9:16" : "1:1"} 有照片、有標題`, () => {
      const ctx = render(t.id, size);
      assert.ok(callsOf(ctx, "drawImage").length >= 1, "沒有畫照片");
      const texts = callsOf(ctx, "fillText").map((c) => c.args[0]);
      assert.ok(texts.includes("測試標題十二字"), `標題沒畫出來：${JSON.stringify(texts)}`);
      assert.ok(callsOf(ctx, "fillRect").length >= 1, "沒有畫任何色塊（背景／色帶）");
      // 安全區預設不畫。
      assert.ok(!callsOf(ctx, "setLineDash").some((c) => JSON.stringify(c.args[0]) === "[10,8]"), "沒開安全區卻畫了安全區虛線");
    });
  }
}

check("渲染：限時動態的眉標文字落在安全區內（頂部 13% 之下）", () => {
  for (const t of PHOTO_TEMPLATES) {
    if (!t.defaults.eyebrow) continue;
    const ctx = render(t.id, "story");
    const eyebrow = callsOf(ctx, "fillText").find((c) => c.args[0] === "TEST");
    assert.ok(eyebrow, `${t.id} 眉標沒畫出來`);
    assert.ok(Number(eyebrow.args[2]) >= 0.135 * 1920, `${t.id} 眉標 y=${eyebrow.args[2]}，在安全區外（會被 IG 介面遮住）`);
  }
});

check("渲染：底片時光有顆粒（createPattern）與暗角（createRadialGradient）", () => {
  const ctx = render("film", "story");
  assert.ok(callsOf(ctx, "createPattern").length >= 1, "顆粒沒畫");
  assert.ok(callsOf(ctx, "createRadialGradient").length >= 1, "暗角沒畫");
});

check("渲染：日常手寫有拍立得白框（寬度超過 0.7 畫布寬的大白框）", () => {
  const ctx = render("daily", "post");
  const wide = callsOf(ctx, "fillRect").filter((c) => Number(c.args[2]) >= 750);
  assert.ok(wide.length >= 2, "背景與拍立得白框兩個大色塊不足");
});

check("渲染：安全區開啟時畫虛線、關閉時不畫（預覽專用，不進匯出）", () => {
  const on = render("minimal", "story", true);
  assert.ok(callsOf(on, "setLineDash").some((c) => JSON.stringify(c.args[0]) === "[10,8]"), "安全區虛線沒畫");
  assert.ok(callsOf(on, "fillText").some((c) => String(c.args[0]).includes("安全區")), "安全區標籤沒畫");
  const off = render("minimal", "story", false);
  assert.ok(!callsOf(off, "fillText").some((c) => String(c.args[0]).includes("安全區")), "沒開安全區卻畫了標籤");
});

check("渲染：沒有照片時畫空白插槽提示（不拋錯）", () => {
  const template = getPhotoTemplate("minimal")!;
  const canvas = new MockCanvas(1080, 1920);
  drawPhotoTemplate(canvas.ctx as unknown as CanvasRenderingContext2D, {
    template,
    size: "story",
    photo: null,
    texts: template.defaults,
    photoSlot: { zoom: 1, offsetX: 0, offsetY: 0, filter: "none" },
    stickers: [],
  });
  assert.ok(callsOf(canvas.ctx, "fillText").some((c) => String(c.args[0]).includes("上傳照片")), "空白插槽提示沒畫");
});

// ---------- 6. 管理員設定 ----------

check("設定：feature_photo_templates 預設值與 5 個套版 id 一致", () => {
  assert.equal(FEATURE_PHOTO_TEMPLATES, "feature_photo_templates");
  assert.ok((FEATURE_SETTING_KEYS as readonly string[]).includes(FEATURE_PHOTO_TEMPLATES));
  assert.equal((FEATURE_DEFAULTS[FEATURE_PHOTO_TEMPLATES] as typeof DEFAULT_PHOTO_TEMPLATES).pricePoints, 12);
  assert.deepEqual(DEFAULT_PHOTO_TEMPLATES.templates.map((t) => t.id), PHOTO_TEMPLATES.map((t) => t.id));
  assert.ok(DEFAULT_PHOTO_TEMPLATES.templates.every((t) => t.active));
});

// ---------- 7. 計價覆寫 ----------

check("計價：管理員單價覆寫生效（20 點），未覆寫用登錄價 12 點", () => {
  const tool = getTool("img-template")!;
  const overridden = calculateDynamicToolCost(tool, {}, 1, false, { isFreeTrial: false, discountPercent: 0 }, 20);
  assert.equal(overridden.totalCost, 20);
  const def = calculateDynamicToolCost(tool, {}, 1, false, { isFreeTrial: false, discountPercent: 0 });
  assert.equal(def.totalCost, 12);
});

// ---------- 8. 接線（讀原始檔確認） ----------

function src(rel: string) {
  return readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
}

check("接線：工具頁把 img-template 交給 PhotoTemplateWorkspace", () => {
  assert.ok(existsSync(new URL("../src/components/PhotoTemplateWorkspace.tsx", import.meta.url)));
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  assert.ok(page.includes('tool.id === "img-template" ? <PhotoTemplateWorkspace />'));
});

check("接線：/api/jobs 伺服器端強制檢查套版開關與單價", () => {
  const route = src("src/app/api/jobs/route.ts");
  assert.ok(route.includes("getPhotoTemplatesSettings"));
  assert.ok(route.includes("此套版目前未開放"));
  assert.ok(route.includes("照片套版功能目前暫停開放"));
});

check("接線：公開設定 API 回傳 photoTemplates（前台顯示價格與可選套版）", () => {
  const route = src("src/app/api/features/public/route.ts");
  assert.ok(route.includes("photoTemplates"));
  assert.ok(route.includes("getPhotoTemplatesSettings"));
});

check("接線：/admin/features 有照片套版區（開關＋單價＋各套版開關）", () => {
  const page = src("src/app/admin/features/page.tsx");
  assert.ok(page.includes("FEATURE_PHOTO_TEMPLATES"));
  assert.ok(page.includes("照片套版"));
  assert.ok(page.includes("每次匯出點數"));
});

check("接線：seed 與 SQL 都有 feature_photo_templates（SQL 冪等、無 // 註解）", () => {
  const seed = src("src/lib/seed.ts");
  assert.ok(seed.includes("feature_photo_templates"));
  const sql = src("scripts/sql/photo-templates.sql");
  assert.ok(sql.includes("on conflict (key) do nothing"));
  assert.ok(!sql.includes("//"), "SQL 不可用 // 註解（PostgreSQL 會報 42601）");
  assert.ok(sql.includes("self-check") || sql.includes("自我檢查"));
});

console.log(`\nphoto-templates: ${passed} checks passed`);
