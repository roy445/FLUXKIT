// PDF 工具批次 8 測試（2026-12-15）：PDF 表格擷取、掃描 PDF 變可搜尋。
// 執行：npm run test:pdf-tools-batch8
// 涵蓋：登錄（100 工具、價格 15/20、addedAt、AI 標示與 pdf-ocr 一致、
// 無比對滑桿、誠實文案、無模型/供應商名）、表格座標分群（合成定位
// 文字：對齊表格、靠右數字欄、多字合併、內文不誤判、標題列排除）、
// CSV 跳脫與 BOM、XLSX 真寫入讀回、OCR 文字過濾與座標換算、
// 不可見文字層（Tr 3）真嵌入、後台設定預設、/api/jobs 計價接線。
// 真實瀏覽器行為（真 PDF 擷取/OCR/可搜尋驗證）由
// scripts/cdp-pdf-tools-batch8.mjs 驗證。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { PDFDocument, StandardFonts, TextRenderingMode, setTextRenderingMode } from "pdf-lib";
import * as XLSX from "xlsx";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_PDF_TABLE,
  FEATURE_PDF_SEARCHABLE,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_PDF_TABLE,
  DEFAULT_PDF_SEARCHABLE,
} from "../src/lib/feature-settings";
import {
  PDF_TABLE_MAX_PAGES,
  PDF_SEARCHABLE_MAX_PAGES,
  clusterRows,
  detectTablesOnPage,
  detectTables,
  tablesToCsv,
  usableOcrWords,
  ocrWordPlacement,
  type PositionedText,
} from "../src/lib/pdf-tools";
import { buildTableFile } from "../src/lib/engine/pdf-tools";
import { calculateDynamicToolCost } from "../src/lib/pricing";

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

// ---------- 1. 登錄 ----------
await check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, 100, "工具 id 不可重複");
});

await check("登錄：兩工具皆 PDF 分類、價格 15/20、addedAt 2026-12-15、須登入、非 PRO、無比對滑桿", () => {
  const table = getTool("pdf-table")!;
  const searchable = getTool("pdf-searchable")!;
  for (const [t, price] of [[table, 15], [searchable, 20]] as const) {
    assert.equal(t.category, "pdf", t.id);
    assert.equal(t.creditCost, price, t.id);
    assert.equal(t.addedAt, "2026-12-15", t.id);
    assert.equal(t.requiresLogin, true, t.id);
    assert.equal(t.requiresPro, false, t.id);
    assert.ok(!t.compareBeforeAfter, `${t.id} 不應開啟比對滑桿`);
  }
  assert.deepEqual(table.outputFormats, ["XLSX", "CSV"]);
  assert.deepEqual(searchable.outputFormats, ["PDF"]);
});

await check("AI 標示：表格擷取非 AI；可搜尋與 pdf-ocr 相同（isAi、瀏覽器端 OCR）", () => {
  const table = getTool("pdf-table")!;
  const searchable = getTool("pdf-searchable")!;
  const pdfOcr = getTool("pdf-ocr")!;
  assert.ok(!table.isAi, "pdf-table 不應標 AI");
  assert.ok(table.description.includes("不使用 AI"));
  assert.equal(searchable.isAi, true);
  assert.equal(searchable.isAi, pdfOcr.isAi);
  assert.equal(searchable.engine, pdfOcr.engine);
  assert.equal(searchable.aiModel, pdfOcr.aiModel);
});

await check("誠實文案：限制與上限都寫在說明裡；公開文案無模型/供應商名", () => {
  const table = getTool("pdf-table")!;
  const searchable = getTool("pdf-searchable")!;
  assert.ok(table.description.includes("預覽"), "表格：先預覽");
  assert.ok(table.description.includes("合併儲存格"), "表格：複雜版面限制");
  assert.ok(table.description.includes("沒有文字層"), "表格：掃描檔限制");
  assert.ok(searchable.description.includes("20 頁"), "可搜尋：頁數上限");
  assert.ok(searchable.description.includes("原畫面完全不變"));
  assert.ok(searchable.description.includes("辨識準確度"));
  const banned = /tesseract|pdf\.js|pdf-lib|nvidia|openai|gemini|claude|flux\.1|whisper/i;
  for (const t of [table, searchable]) {
    assert.ok(!banned.test(t.description), `${t.id} 說明不可出現模型/供應商名`);
    assert.ok(!banned.test(t.name), t.id);
  }
  for (const p of ["src/components/PdfTableWorkspace.tsx", "src/components/PdfSearchableWorkspace.tsx"]) {
    assert.ok(!banned.test(src(p)), `${p} 不可出現模型/供應商名`);
  }
});

await check("文案：全站工具數處處都是 100", () => {
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(src("src/app/admin/campaigns/page.tsx").includes("全站 100 個工具"));
  assert.ok(src("README.md").includes("100 工具"));
});

// ---------- 2. 表格分群（合成定位文字） ----------
const item = (str: string, x: number, y: number, width = str.length * 6, height = 11): PositionedText =>
  ({ str, x, y, width, height });

await check("分群：對齊三欄表格正確還原（含標題列排除、內文不混入）", () => {
  const items: PositionedText[] = [
    item("2026 年度銷售報表", 72, 760, 110),
    item("產品", 72, 720, 24), item("數量", 220, 720, 24), item("金額", 360, 720, 24),
    item("蘋果", 72, 700, 24), item("120", 220, 700, 20), item("3,600", 360, 700, 32),
    item("香蕉", 72, 680, 24), item("85", 220, 680, 14), item("1,700", 360, 680, 32),
    item("這是一段說明文字，應該不會被當成表格的一部分。", 72, 640, 260),
  ];
  const tables = detectTablesOnPage(items, 1);
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].rows, [
    ["產品", "數量", "金額"],
    ["蘋果", "120", "3,600"],
    ["香蕉", "85", "1,700"],
  ]);
  assert.equal(tables[0].colCount, 3);
});

await check("分群：數字靠右對齊（右緣對齊）也能成欄", () => {
  const items: PositionedText[] = [
    item("項目", 72, 720, 24), item("金額", 368, 720, 24),
    item("租金", 72, 700, 24), item("25,000", 360, 700, 40),
    item("水電", 72, 680, 24), item("1,850", 366, 680, 34),
    item("網路", 72, 660, 24), item("899", 378, 660, 22),
  ];
  const tables = detectTablesOnPage(items, 2);
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].rows[1], ["租金", "25,000"]);
  assert.deepEqual(tables[0].rows[3], ["網路", "899"]);
  assert.equal(tables[0].page, 2);
});

await check("分群：同格被拆開的文字合併（英文補空白、中文不補）", () => {
  const items: PositionedText[] = [
    item("Name", 72, 720, 28), item("City", 240, 720, 24), item("備註", 380, 720, 24),
    item("John", 72, 700, 26), item("Smith", 102, 700, 30),
    item("New", 240, 700, 22), item("York", 266, 700, 26),
    item("台北", 380, 700, 24), item("出差", 406, 700, 24),
    item("Mary", 72, 680, 28), item("Lee", 104, 680, 20),
    item("San", 240, 680, 20), item("Jose", 264, 680, 24),
    item("高雄", 380, 680, 24), item("會議", 406, 680, 24),
  ];
  const tables = detectTablesOnPage(items, 1);
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].rows[1], ["John Smith", "New York", "台北出差"]);
  assert.deepEqual(tables[0].rows[2], ["Mary Lee", "San Jose", "高雄會議"]);
});

await check("分群：純內文段落不誤判成表格；空頁無表格", () => {
  const prose: PositionedText[] = [
    item("這是第一段內文，內容很長很長，講了很多事情。", 72, 720, 300),
    item("這是第二段內文，繼續講下去，沒有任何欄位對齊。", 72, 700, 300),
    item("第三段內文，依然只是普通段落文字而已。", 72, 680, 280),
  ];
  assert.equal(detectTablesOnPage(prose, 1).length, 0);
  assert.equal(detectTablesOnPage([], 1).length, 0);
  assert.equal(clusterRows([]).length, 0);
});

await check("分群：跨頁表格各自偵測、頁碼正確", () => {
  const mk = (a: string, b: string): PositionedText[] => [
    item("欄一", 72, 720, 24), item("欄二", 220, 720, 24), item("欄三", 360, 720, 24),
    item(a, 72, 700, 24), item("1", 220, 700, 7), item("2", 360, 700, 7),
    item(b, 72, 680, 24), item("3", 220, 680, 7), item("4", 360, 680, 7),
  ];
  const tables = detectTables([mk("甲", "乙"), [], mk("丙", "丁")]);
  assert.equal(tables.length, 2);
  assert.deepEqual(tables.map((t) => t.page), [1, 3]);
});

// ---------- 3. CSV / XLSX ----------
await check("CSV：BOM、跳脫逗號與引號、多表標題列", () => {
  const csv = tablesToCsv([
    { page: 1, colCount: 2, rows: [["名稱", "備註"], ["蘋果", '他說"你好",然後離開']] },
  ]);
  assert.ok(csv.startsWith("\uFEFF"), "CSV 應以 BOM 開頭讓 Excel 顯示中文");
  assert.ok(csv.includes('"他說""你好"",然後離開"'), "引號與逗號需跳脫");
  const multi = tablesToCsv([
    { page: 1, colCount: 2, rows: [["a", "b"], ["1", "2"]] },
    { page: 3, colCount: 2, rows: [["c", "d"], ["3", "4"]] },
  ]);
  assert.ok(multi.includes("第 1 頁 表格 1"));
  assert.ok(multi.includes("第 3 頁 表格 2"));
});

await check("XLSX：真寫入後讀回，儲存格值正確、每表一工作表", async () => {
  const out = buildTableFile(
    [
      { page: 1, colCount: 3, rows: [["產品", "數量", "金額"], ["蘋果", "120", "3,600"]] },
      { page: 2, colCount: 2, rows: [["項目", "金額"], ["租金", "25,000"]] },
    ],
    "xlsx",
    "報表.pdf",
  );
  assert.equal(out.name, "報表_表格.xlsx");
  const wb = XLSX.read(await out.blob.arrayBuffer(), { type: "array" });
  assert.equal(wb.SheetNames.length, 2);
  const rows1 = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }) as string[][];
  assert.deepEqual(rows1[0], ["產品", "數量", "金額"]);
  assert.deepEqual(rows1[1], ["蘋果", "120", "3,600"]);
  const rows2 = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[1]], { header: 1 }) as string[][];
  assert.deepEqual(rows2[1], ["租金", "25,000"]);
});

// ---------- 4. OCR 文字層 ----------
await check("OCR 過濾：低信心、空字、控制字元被剔除", () => {
  const words = usableOcrWords([
    { text: "你好", confidence: 92, x0: 10, y0: 10, x1: 60, y1: 40 },
    { text: "垃圾", confidence: 10, x0: 10, y0: 50, x1: 60, y1: 80 },
    { text: "   ", confidence: 99, x0: 10, y0: 90, x1: 60, y1: 120 },
    { text: "a\u0007b", confidence: 80, x0: 10, y0: 130, x1: 60, y1: 160 },
  ]);
  assert.deepEqual(words.map((w) => w.text), ["你好", "ab"]);
});

await check("座標換算：像素框 → PDF 點（原點翻轉、字級=框高）", () => {
  const place = ocrWordPlacement(
    { text: "測試", confidence: 90, x0: 144, y0: 100, x1: 244, y1: 140 },
    2,
    842,
  );
  assert.equal(place.x, 72);
  assert.equal(place.y, 842 - 70);
  assert.equal(place.size, 20);
  assert.equal(place.maxWidth, 50);
});

await check("不可見文字層：Tr 3 運算子與文字真的寫進 PDF 內容串流", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
  page.drawText("SearchableLayer123", { x: 72, y: 700, size: 14, font });
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
  const bytes = await doc.save({ useObjectStreams: false });
  // 內容串流有 Flate 壓縮：逐段解壓後再檢查運算子與文字。
  let raw = Buffer.from(bytes).toString("latin1");
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      raw += inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
    } catch { /* 非 Flate 串流略過 */ }
  }
  assert.ok(raw.includes("3 Tr"), "內容串流應含不可見文字運算子 3 Tr");
  assert.ok(raw.includes(Buffer.from("SearchableLayer123").toString("hex").toUpperCase()), "文字應真的寫入 PDF（hex 編碼）");
  const reopened = await PDFDocument.load(bytes);
  assert.equal(reopened.getPageCount(), 1);
});

// ---------- 5. 設定與計價接線 ----------
await check("後台設定：預設 15/20、key 在 FEATURE_DEFAULTS（共 43 項）", () => {
  assert.deepEqual(DEFAULT_PDF_TABLE, { enabled: true, pricePoints: 15 });
  assert.deepEqual(DEFAULT_PDF_SEARCHABLE, { enabled: true, pricePoints: 20 });
  assert.equal(FEATURE_DEFAULTS[FEATURE_PDF_TABLE], DEFAULT_PDF_TABLE);
  assert.equal(FEATURE_DEFAULTS[FEATURE_PDF_SEARCHABLE], DEFAULT_PDF_SEARCHABLE);
  assert.equal(FEATURE_SETTING_KEYS.length, 43);
  assert.equal(PDF_SEARCHABLE_MAX_PAGES, 20);
  assert.ok(PDF_TABLE_MAX_PAGES >= 20);
});

await check("計價：登錄價與管理員覆寫價（calculateDynamicToolCost）", () => {
  const campaign = { isFreeTrial: false, discountPercent: 0 };
  for (const [id, price] of [["pdf-table", 15], ["pdf-searchable", 20]] as const) {
    const tool = getTool(id)!;
    assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign).totalCost, price, id);
    assert.equal(calculateDynamicToolCost(tool, {}, 1, true, campaign, 7).totalCost, 7, `${id} 覆寫`);
  }
});

await check("接線：/api/jobs 兩工具伺服器端開關+單價、公開 API、後台 §40–41、seed 與 SQL", () => {
  const jobs = src("src/app/api/jobs/route.ts");
  for (const id of ["pdf-table", "pdf-searchable"]) {
    assert.ok(jobs.includes(`tool.id === "${id}"`), `jobs route 缺 ${id}`);
  }
  assert.ok(jobs.includes("pdfTablePrice ?? pdfSearchablePrice"));
  const pub = src("src/app/api/features/public/route.ts");
  for (const field of ["pdfTable", "pdfSearchable"]) {
    assert.ok(pub.includes(`${field}: { enabled:`), `public API 缺 ${field}`);
  }
  const admin = src("src/app/admin/features/page.tsx");
  for (const title of ["40. PDF 表格擷取", "41. 掃描 PDF 變可搜尋"]) {
    assert.ok(admin.includes(title), `後台缺 ${title}`);
  }
  const seed = src("src/lib/seed.ts");
  assert.ok(seed.includes('"feature_pdf_table"'));
  assert.ok(seed.includes('"feature_pdf_searchable"'));
  const sql = src("scripts/sql/pdf-tools-batch8.sql");
  assert.ok(sql.includes("on conflict (key) do nothing"), "SQL 必須冪等");
  assert.ok(!sql.includes("/*"), "SQL 註解只用 --");
  const studio = src("src/components/CategoryStudio.tsx");
  assert.ok(studio.includes("PdfTableWorkspace") && studio.includes("PdfSearchableWorkspace"));
  const toolPage = src("src/app/tools/[category]/[toolId]/page.tsx");
  assert.ok(toolPage.includes("PdfTableWorkspace") && toolPage.includes("PdfSearchableWorkspace"));
  const engine = src("src/lib/engine/pdf-tools.ts");
  assert.ok(engine.includes("TextRenderingMode.Invisible"), "引擎必須用不可見文字層");
  assert.ok(engine.includes("resolveTextFont"), "引擎必須走完整嵌入字型路徑");
  assert.ok(!engine.includes("subset: true"), "絕不可用子集字型");
});

console.log(`\nPDF 工具批次 8 測試：${passed} 項全數通過`);
