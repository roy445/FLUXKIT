// 復古照片拼貼測試（node --loader tsx 執行）
// 執行：npm run test:photo-collage
// 純函式 + 錄製用 mock Canvas 2D context：證明 12 個拼貼模板在 9:16 與 1:1
// 都真的渲染（每格照片、月份／年份文字、齒孔／拍立得框、顆粒都有畫出來），
// 不是佔位符。真實像素與瀏覽器行為（字體、ctx.filter）需由協調員在瀏覽器中驗收。
import { strict as assert } from "node:assert";
import {
  COLLAGE_TEMPLATES,
  TEMPLATE_SIZES,
  collagePrice,
  templatesForCount,
  getCollageTemplate,
  defaultCollageTexts,
  drawPhotoCollage,
  type CollageTemplate,
  type TemplateSize,
} from "../src/lib/photo-collage";
import { taipeiParts } from "../src/lib/taipei";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

// ---------- 錄製用 mock Canvas（與 test-photo-templates.mts 同型） ----------

interface Call { name: string; args: unknown[]; font?: string; }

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
  private rec(name: string, ...args: unknown[]) { this.calls.push({ name, args, font: this.font }); }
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
const FAKE_PHOTOS: HTMLImageElement[] = Array.from({ length: 20 }, () => FAKE_PHOTO);

const RECAP_IDS = ["recap-16", "recap-12", "recap-9", "recap-20", "recap-6"];

function render(templateId: string, size: TemplateSize, photos: HTMLImageElement[] = FAKE_PHOTOS, showSafeZone = false) {
  const template = getCollageTemplate(templateId)!;
  const dims = TEMPLATE_SIZES[size];
  const canvas = new MockCanvas(dims.width, dims.height);
  drawPhotoCollage(canvas.ctx as unknown as CanvasRenderingContext2D, {
    template,
    size,
    photos,
    texts: { ...defaultCollageTexts(), caption: "測試註解" },
    filter: template.defaultFilter,
    showSafeZone,
  });
  return canvas.ctx;
}

function callsOf(ctx: MockCtx, name: string) {
  return ctx.calls.filter((c) => c.name === name);
}

// ---------- 1. 計價 ----------

check("計價：預設（12, 2）— 0→0、1→12、2→14、4→18、16→42、20→50", () => {
  assert.equal(collagePrice(0), 0);
  assert.equal(collagePrice(-3), 0);
  assert.equal(collagePrice(1), 12);
  assert.equal(collagePrice(2), 14);
  assert.equal(collagePrice(4), 18);
  assert.equal(collagePrice(16), 42);
  assert.equal(collagePrice(20), 50);
});

check("計價：自訂（base 10, per 5）— 1→10、4→25", () => {
  assert.equal(collagePrice(1, 10, 5), 10);
  assert.equal(collagePrice(4, 10, 5), 25);
  assert.equal(collagePrice(0, 10, 5), 0);
});

// ---------- 2. 模板查詢 ----------

check("查詢：templatesForCount — 4→grid-4＋polaroid-4；6→recap-6＋grid-6＋film-6；16→recap-16＋grid-16；7→無；20→recap-20", () => {
  assert.deepEqual(templatesForCount(4).map((t) => t.id), ["grid-4", "polaroid-4"]);
  assert.deepEqual(templatesForCount(6).map((t) => t.id), ["recap-6", "grid-6", "film-6"]);
  assert.deepEqual(templatesForCount(16).map((t) => t.id), ["recap-16", "grid-16"]);
  assert.deepEqual(templatesForCount(7), []);
  assert.deepEqual(templatesForCount(20).map((t) => t.id), ["recap-20"]);
  assert.deepEqual(templatesForCount(9).map((t) => t.id), ["recap-9", "grid-9"]);
  assert.deepEqual(templatesForCount(12).map((t) => t.id), ["recap-12", "grid-12"]);
});

check("查詢：getCollageTemplate 找得到、找不到回 undefined", () => {
  assert.equal(getCollageTemplate("recap-16")?.name, "月報 16 宮格");
  assert.equal(getCollageTemplate("nope"), undefined);
});

// ---------- 3. 模板定義 ----------

check("定義：正好 12 個模板，id 與名稱與規格一致", () => {
  assert.equal(COLLAGE_TEMPLATES.length, 12);
  assert.deepEqual(
    COLLAGE_TEMPLATES.map((t) => [t.id, t.name, t.photoCounts]),
    [
      ["recap-16", "月報 16 宮格", [16]],
      ["recap-12", "月報 12 宮格", [12]],
      ["recap-9", "月報 9 宮格", [9]],
      ["recap-20", "月報 20 宮格", [20]],
      ["recap-6", "月報 6 宮格", [6]],
      ["grid-4", "復古四格", [4]],
      ["grid-6", "復古六格", [6]],
      ["grid-9", "復古九宮格", [9]],
      ["grid-12", "復古十二格", [12]],
      ["grid-16", "復古十六格", [16]],
      ["film-6", "底片六格", [6]],
      ["polaroid-4", "拍立得四格", [4]],
    ],
  );
  for (const t of COLLAGE_TEMPLATES) {
    assert.ok(t.style.length > 0 && t.description.length > 0, `${t.id} 風格／說明為空`);
    assert.ok(t.defaults.month.length > 0 && t.defaults.year.length > 0, `${t.id} 預設月份／年份為空`);
  }
});

check("定義：photoCounts 非空、每數 1–20；cell 層數等於每張宣告數、index 0..count-1 各出現一次", () => {
  for (const t of COLLAGE_TEMPLATES) {
    assert.ok(t.photoCounts.length >= 1, `${t.id} photoCounts 為空`);
    for (const n of t.photoCounts) {
      assert.ok(Number.isInteger(n) && n >= 1 && n <= 20, `${t.id} 張數 ${n} 越界`);
      const cells = t.layers.filter((l) => l.type === "cell");
      assert.equal(cells.length, n, `${t.id} cell 層數 ${cells.length} ≠ ${n}`);
      const indices = cells.map((l) => (l as Extract<typeof l, { type: "cell" }>).index).sort((a, b) => a - b);
      assert.deepEqual(indices, Array.from({ length: n }, (_, i) => i), `${t.id} cell index 不連續`);
    }
  }
});

check("定義：所有圖層座標都在 0–1 內（cell／shape／text）", () => {
  for (const t of COLLAGE_TEMPLATES) {
    for (const l of t.layers) {
      if ("x" in l) {
        assert.ok(l.x >= 0 && l.x <= 1 && l.y >= 0 && l.y <= 1, `${t.id} 圖層座標越界 (${l.x}, ${l.y})`);
        assert.ok(l.w > 0 && l.w <= 1, `${t.id} 圖層寬度越界`);
        assert.ok(l.x + l.w <= 1 + 1e-9, `${t.id} 圖層右緣越界`);
        if ("h" in l && typeof l.h === "number") {
          assert.ok(l.h > 0 && l.h <= 1, `${t.id} 圖層高度越界`);
          assert.ok(l.y + l.h <= 1 + 1e-9, `${t.id} 圖層底緣越界`);
        }
      }
    }
  }
});

check("定義：月報模板有 month／year 文字層，非月報模板沒有", () => {
  for (const t of COLLAGE_TEMPLATES) {
    const textSlots = t.layers
      .filter((l): l is Extract<typeof l, { type: "text" }> => l.type === "text" && "slot" in l)
      .map((l) => l.slot);
    if (RECAP_IDS.includes(t.id)) {
      assert.ok(textSlots.includes("month") && textSlots.includes("year"), `${t.id} 缺月份／年份文字層`);
    } else {
      assert.ok(!textSlots.includes("month") && !textSlots.includes("year"), `${t.id} 不應有月份／年份文字層`);
    }
  }
});

check("定義：兩種尺寸（story 1080×1920、post 1080×1080）", () => {
  assert.deepEqual(TEMPLATE_SIZES.story, { width: 1080, height: 1920, label: "限時動態 9:16" });
  assert.deepEqual(TEMPLATE_SIZES.post, { width: 1080, height: 1080, label: "貼文 1:1" });
});

// ---------- 4. 預設文字（台北月份） ----------

check("預設文字：month 是目前台北月份、year 是目前台北年份、caption 為空", () => {
  const now = taipeiParts(new Date());
  const texts = defaultCollageTexts();
  assert.equal(texts.month, `${now.m}月`);
  assert.equal(texts.year, `${now.y}`);
  assert.equal(texts.caption, "");
});

// ---------- 5. 每個模板 × 兩種尺寸都真的渲染 ----------

for (const t of COLLAGE_TEMPLATES) {
  for (const size of ["story", "post"] as TemplateSize[]) {
    check(`渲染：${t.name}（${t.id}）${size === "story" ? "9:16" : "1:1"} 畫出 ${t.photoCounts[0]} 張照片`, () => {
      const ctx = render(t.id, size);
      const drawn = callsOf(ctx, "drawImage").length;
      assert.equal(drawn, t.photoCounts[0], `照片數 ${drawn} ≠ ${t.photoCounts[0]}`);
      // 背景一定有畫。
      assert.ok(callsOf(ctx, "fillRect").length >= 1, "沒有畫任何色塊（背景）");
      // 所有文字都在畫布內（不裁切）。
      const dims = TEMPLATE_SIZES[size];
      for (const c of callsOf(ctx, "fillText")) {
        const x = Number(c.args[1]);
        const y = Number(c.args[2]);
        assert.ok(x >= 0 && x <= dims.width, `文字 x=${x} 越界（${dims.width}）`);
        assert.ok(y >= 0 && y <= dims.height, `文字 y=${y} 越界（${dims.height}）`);
      }
      // 安全區預設不畫。
      assert.ok(!callsOf(ctx, "fillText").some((c) => String(c.args[0]).includes("安全區")), "沒開安全區卻畫了標籤");
    });
  }
}

check("渲染：月報模板畫出月份與年份文字（9:16 與 1:1）", () => {
  const texts = defaultCollageTexts();
  for (const id of RECAP_IDS) {
    for (const size of ["story", "post"] as TemplateSize[]) {
      const ctx = render(id, size);
      const drawn = callsOf(ctx, "fillText").map((c) => c.args[0]);
      assert.ok(drawn.includes(texts.month), `${id} ${size} 月份「${texts.month}」沒畫出來：${JSON.stringify(drawn)}`);
      assert.ok(drawn.includes(texts.year), `${id} ${size} 年份「${texts.year}」沒畫出來`);
      assert.ok(drawn.includes("retro"), `${id} ${size} 「retro」沒畫出來`);
      assert.ok(drawn.includes("測試註解"), `${id} ${size} 註解沒畫出來`);
    }
  }
});

check("渲染：9:16 月份大字底緣在 IG 安全區內（底部 0.86 之上）", () => {
  const texts = defaultCollageTexts();
  for (const id of RECAP_IDS) {
    const ctx = render(id, "story");
    const month = callsOf(ctx, "fillText").find((c) => c.args[0] === texts.month)!;
    assert.ok(month, `${id} 月份沒畫出來`);
    const size = Number(/(\d+)px/.exec(month.font ?? "")?.[1] ?? 0);
    const bottom = Number(month.args[2]) + size;
    assert.ok(bottom <= 0.86 * 1920, `${id} 月份底緣 ${bottom}，超出 IG 安全區（1651）`);
  }
});

check("渲染：底片六格有齒孔（16 個圓角小孔）＋顆粒＋暗角", () => {
  const ctx = render("film-6", "story");
  // 齒孔是 16 個圓角 rect（8 上＋8 下），以 path＋fill() 畫出（非 fillRect）。
  assert.ok(callsOf(ctx, "fill").length >= 16, `齒孔數 ${callsOf(ctx, "fill").length} 不足 16`);
  assert.ok(callsOf(ctx, "createPattern").length >= 1, "顆粒沒畫");
  assert.ok(callsOf(ctx, "createRadialGradient").length >= 1, "暗角沒畫");
});

check("渲染：拍立得四格有白框（大白 fillRect）與微傾斜（rotate 呼叫）", () => {
  const ctx = render("polaroid-4", "post");
  const wide = callsOf(ctx, "fillRect").filter((c) => Number(c.args[2]) >= 400);
  assert.ok(wide.length >= 4, "拍立得白框不足 4 個");
  assert.ok(callsOf(ctx, "rotate").length >= 4, "微傾斜 rotate 不足 4 次");
});

check("渲染：安全區開啟時畫虛線、關閉時不畫（預覽專用，不進匯出）", () => {
  const on = render("recap-16", "story", FAKE_PHOTOS, true);
  assert.ok(callsOf(on, "setLineDash").some((c) => JSON.stringify(c.args[0]) === "[10,8]"), "安全區虛線沒畫");
  assert.ok(callsOf(on, "fillText").some((c) => String(c.args[0]).includes("安全區")), "安全區標籤沒畫");
  const off = render("recap-16", "story", FAKE_PHOTOS, false);
  assert.ok(!callsOf(off, "fillText").some((c) => String(c.args[0]).includes("安全區")), "沒開安全區卻畫了標籤");
});

check("渲染：0 張照片時不拋錯、每格都畫空白插槽（照片 1…N 提示）", () => {
  for (const t of COLLAGE_TEMPLATES) {
    const ctx = render(t.id, "post", []);
    assert.equal(callsOf(ctx, "drawImage").length, 0, `${t.id} 沒照片卻畫了照片`);
    const placeholders = callsOf(ctx, "fillText").filter((c) => String(c.args[0]).startsWith("照片 "));
    assert.equal(placeholders.length, t.photoCounts[0], `${t.id} 空白插槽數 ${placeholders.length} ≠ ${t.photoCounts[0]}`);
  }
});

check("渲染：缺幾張照片時只畫現有的、其餘畫插槽（不拋錯）", () => {
  const ctx = render("grid-4", "post", [FAKE_PHOTO, FAKE_PHOTO]);
  assert.equal(callsOf(ctx, "drawImage").length, 2);
  const placeholders = callsOf(ctx, "fillText").filter((c) => String(c.args[0]).startsWith("照片 "));
  assert.equal(placeholders.length, 2);
});

console.log(`\nphoto-collage: ${passed} checks passed`);
