// 文件工具批次 4 測試（2026-12-15）：PDF 加頁碼、Markdown 轉換、AI 文案產生。
// 執行：npm run test:document-tools-batch4
// 涵蓋：登錄（100 工具、價格、addedAt、AI 標示只有文案、無比對滑桿）、
// 頁碼格式／位置／起始／跳過首頁邏輯與 pdf-lib 真實加頁碼（純數字格式免字型下載）、
// Markdown → HTML（清理 script）／HTML → Markdown 往返、Markdown → PDF 真實產出、
// AI 文案驗證／提示詞／輸出清理／守衛、後台設定預設（§31–33）、
// /api/jobs 與 /api/ai/copywrite 伺服器端計價接線、公開設定 API、工作區接線與誠實文案。
// 中文頁碼與中文 Markdown PDF 的字型嵌入由 scripts/cdp-document-tools-batch4.mjs
// 在真實瀏覽器驗證（沙箱攔截字型 CDN 改餵本機同一份字型檔）。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { TOOLS, getTool } from "../src/lib/tools";
import {
  FEATURE_PDF_PAGE_NUM,
  FEATURE_MARKDOWN,
  FEATURE_AI_COPYWRITE,
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
  DEFAULT_PDF_PAGE_NUM,
  DEFAULT_MARKDOWN,
  DEFAULT_AI_COPYWRITE,
  DEFAULT_SUBTITLE_TRANSLATION,
} from "../src/lib/feature-settings";
import {
  normalizePageNumOptions,
  pageNumberText,
  pageNumberXY,
  displayedPageNumber,
  lastDisplayedPageNumber,
  hexToRgb01,
  markdownToHtmlFragment,
  markdownToHtmlDocument,
  htmlToMarkdown,
  assertMarkdownInput,
  validateCopywriteInput,
  buildCopywritePrompt,
  cleanCopywriteOutput,
  copywriteGuard,
} from "../src/lib/document-tools";
import { addPageNumbersToPdf, markdownToPdfBlob } from "../src/lib/engine/document-tools";
import { calculateDynamicToolCost, calculateAiToolCost } from "../src/lib/pricing";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
async function checkAsync(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

const NEW_TOOLS = [
  { id: "pdf-pagenum", price: 8, isAi: false, category: "pdf" },
  { id: "doc-markdown", price: 8, isAi: false, category: "document" },
  { id: "doc-ai-copy", price: 10, isAi: true, category: "document" },
] as const;

// ---------- 1. 登錄 ----------
check("總數：TOOLS 共 100 個工具（98 + 批次 9 兩個）", () => {
  assert.equal(TOOLS.length, 100);
  const ids = TOOLS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "工具 id 不可重複");
});

check("登錄：三個新工具分類/價格/addedAt/須登入/非 PRO/無比對滑桿正確", () => {
  for (const { id, price, category } of NEW_TOOLS) {
    const tool = getTool(id)!;
    assert.ok(tool, `${id} 必須存在`);
    assert.equal(tool.category, category, id);
    assert.equal(tool.creditCost, price, id);
    assert.equal(tool.addedAt, "2026-12-15", id);
    assert.equal(tool.requiresLogin, true, id);
    assert.equal(tool.requiresPro, false, id);
    assert.ok(!tool.compareBeforeAfter, `${id} 不可有前後比對滑桿`);
    assert.ok(
      !/nvidia|nemotron|whisper|flux\.|gpt|openai|marked|turndown/i.test(tool.description),
      `${id} 公開文案不可有模型/供應商/函式庫名`,
    );
  }
});

check("登錄：AI 標示只有 AI 文案（頁碼與 Markdown 明講不使用 AI）", () => {
  for (const { id, isAi } of NEW_TOOLS) {
    assert.equal(Boolean(getTool(id)!.isAi), isAi, `${id} isAi 應為 ${isAi}`);
  }
  assert.ok(getTool("pdf-pagenum")!.description.includes("不使用 AI"));
  assert.ok(getTool("doc-markdown")!.description.includes("不使用 AI"));
  const copy = getTool("doc-ai-copy")!;
  assert.ok(copy.description.includes("傳送至 AI 服務"), "AI 文案必須明講主題會傳送至 AI 服務");
  assert.ok(copy.description.includes("失敗不扣點"), "AI 文案必須明講失敗不扣點");
  assert.equal(copy.noFileInput, true);
});

check("登錄：誠實文案（頁碼格式/跳過首頁、Markdown 預覽免費與圖片限制）", () => {
  const pn = getTool("pdf-pagenum")!.description;
  for (const s of ["第 X 頁", "X / 總頁數", "跳過封面首頁", "瀏覽器端處理"]) {
    assert.ok(pn.includes(s), `頁碼文案缺「${s}」`);
  }
  const md = getTool("doc-markdown")!.description;
  for (const s of ["預覽免費", "下載轉換結果才扣點", "替代文字", "支援中文"]) {
    assert.ok(md.includes(s), `Markdown 文案缺「${s}」`);
  }
  assert.deepEqual(getTool("doc-markdown")!.outputFormats, ["HTML", "PDF", "MD"]);
});

// ---------- 2. 頁碼邏輯 ----------
check("頁碼：三種格式與起始頁碼", () => {
  const base = normalizePageNumOptions({});
  assert.equal(pageNumberText(0, 10, base), "第 1 頁");
  assert.equal(pageNumberText(2, 10, base), "第 3 頁");
  assert.equal(pageNumberText(2, 10, normalizePageNumOptions({ format: "plain" })), "3");
  assert.equal(pageNumberText(2, 10, normalizePageNumOptions({ format: "total" })), "3 / 10");
  const start5 = normalizePageNumOptions({ format: "total", startNumber: 5 });
  assert.equal(displayedPageNumber(0, start5), 5);
  assert.equal(lastDisplayedPageNumber(3, start5), 7);
  assert.equal(pageNumberText(0, 3, start5), "5 / 7");
  assert.equal(pageNumberText(2, 3, start5), "7 / 7");
});

check("頁碼：跳過首頁不印、第二頁照常遞增", () => {
  const opts = normalizePageNumOptions({ skipFirstPage: true, startNumber: 1 });
  assert.equal(pageNumberText(0, 5, opts), null);
  assert.equal(pageNumberText(1, 5, opts), "第 2 頁");
  assert.equal(pageNumberText(4, 5, opts), "第 5 頁");
});

check("頁碼：四種位置座標（置中/靠右/上下）", () => {
  const W = 595.28, H = 841.89, tw = 40;
  const bc = pageNumberXY(W, H, tw, normalizePageNumOptions({ position: "bottom-center" }));
  assert.equal(bc.x, (W - tw) / 2);
  assert.equal(bc.y, 36);
  const br = pageNumberXY(W, H, tw, normalizePageNumOptions({ position: "bottom-right" }));
  assert.equal(br.x, W - 36 - tw);
  assert.equal(br.y, 36);
  const tc = pageNumberXY(W, H, tw, normalizePageNumOptions({ position: "top-center", fontSize: 11 }));
  assert.equal(tc.x, (W - tw) / 2);
  assert.equal(tc.y, H - 36 - 11);
  const tr = pageNumberXY(W, H, tw, normalizePageNumOptions({ position: "top-right", fontSize: 20 }));
  assert.equal(tr.x, W - 36 - tw);
  assert.equal(tr.y, H - 36 - 20);
});

check("頁碼：選項正規化夾回合法範圍、顏色解析", () => {
  const bad = normalizePageNumOptions({
    position: "middle" as never,
    format: "roman" as never,
    startNumber: -3,
    fontSize: 999,
    colour: "red",
  });
  assert.equal(bad.position, "bottom-center");
  assert.equal(bad.format, "zh");
  assert.equal(bad.startNumber, 1);
  assert.equal(bad.fontSize, 28);
  assert.equal(bad.colour, "#334155");
  assert.deepEqual(hexToRgb01("#0284C7"), { r: 2 / 255, g: 132 / 255, b: 199 / 255 });
  assert.deepEqual(hexToRgb01("#000000"), { r: 0, g: 0, b: 0 });
});

await checkAsync("頁碼引擎：真實 PDF 加頁碼（頁數不變、檔案變大、跳過首頁）", async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 3; i++) doc.addPage([595.28, 841.89]);
  const input = await doc.save();
  const out = await addPageNumbersToPdf(
    input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer,
    { format: "total", position: "bottom-right", startNumber: 5 },
  );
  const reopened = await PDFDocument.load(out);
  assert.equal(reopened.getPageCount(), 3);
  assert.ok(out.length > input.length, "加了頁碼的 PDF 應比原檔大");
  const skipped = await addPageNumbersToPdf(
    input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer,
    { format: "plain", skipFirstPage: true },
  );
  assert.equal((await PDFDocument.load(skipped)).getPageCount(), 3);
  await assert.rejects(
    () => addPageNumbersToPdf(new TextEncoder().encode("not a pdf").buffer as ArrayBuffer, {}),
    /無法讀取/,
  );
});

// ---------- 3. Markdown ----------
check("Markdown → HTML：標題/粗體/清單/表格/程式碼真實轉換", () => {
  const html = markdownToHtmlFragment(
    "# 標題\n\n這是**粗體**與*斜體*。\n\n- 甲\n- 乙\n\n| 項目 | 數量 |\n| --- | --- |\n| 蘋果 | 3 |\n\n`code`\n",
  );
  assert.ok(html.includes("<h1>標題</h1>"), html);
  assert.ok(html.includes("<strong>粗體</strong>"));
  assert.ok(html.includes("<em>斜體</em>"));
  assert.ok(html.includes("<li>甲</li>"));
  assert.ok(html.includes("<table>") && html.includes("<td>蘋果</td>"));
  assert.ok(html.includes("<code>code</code>"));
});

check("Markdown → HTML：script/事件屬性/javascript 連結被清理", () => {
  const html = markdownToHtmlFragment(
    '# 安全\n\n<script>alert(1)</script>\n\n<img src="x" onerror="alert(2)">\n\n[點我](javascript:alert(3))\n',
  );
  assert.ok(!html.includes("<script"), html);
  assert.ok(!html.includes("onerror"), html);
  assert.ok(!html.includes("javascript:"), html);
  assert.ok(html.includes("安全"));
});

check("Markdown → 完整 HTML 文件：doctype/charset/樣式齊全", () => {
  const doc = markdownToHtmlDocument("# 你好\n\n內文", "測試文件");
  assert.ok(doc.startsWith("<!DOCTYPE html>"));
  assert.ok(doc.includes('<meta charset="utf-8">'));
  assert.ok(doc.includes("<title>測試文件</title>"));
  assert.ok(doc.includes("<h1>你好</h1>"));
});

check("HTML → Markdown：標題/粗體/連結/清單往返", () => {
  const md = htmlToMarkdown(
    "<h1>標題</h1><p>這是<strong>粗體</strong>，<a href=\"https://example.com\">連結</a></p><ul><li>甲</li><li>乙</li></ul>",
  );
  assert.ok(md.includes("# 標題"), md);
  assert.ok(md.includes("**粗體**"), md);
  assert.ok(md.includes("[連結](https://example.com)"), md);
  assert.ok(/- +甲/.test(md), md);
  // 往返：MD → HTML → MD 內容不遺失
  const round = htmlToMarkdown(markdownToHtmlFragment("# 往返測試\n\n- 項目一\n- 項目二\n"));
  assert.ok(round.includes("# 往返測試") && /- +項目一/.test(round), round);
});

check("Markdown 輸入檢查：空內容與超長擋下（不扣點文案）", () => {
  assert.throws(() => assertMarkdownInput("  ", "md2html"), /請先輸入/);
  assert.throws(() => assertMarkdownInput("", "html2md"), /請先貼上/);
  assert.throws(() => assertMarkdownInput("x".repeat(200_001), "md2pdf"), /沒有扣點/);
});

await checkAsync("Markdown → PDF：真實產出樣式 PDF（英文免字型下載路徑）", async () => {
  const blob = await markdownToPdfBlob(
    "# Title\n\nHello **bold** world.\n\n- one\n- two\n\n> quote\n\n```\ncode line\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n",
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
  assert.ok(bytes.length > 1000, `PDF 太小：${bytes.length}`);
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  // 長文自動分頁
  const long = "# Long\n\n" + "This is a paragraph with enough words to wrap across lines nicely. ".repeat(60);
  const longBytes = new Uint8Array(await (await markdownToPdfBlob(long)).arrayBuffer());
  assert.ok((await PDFDocument.load(longBytes)).getPageCount() >= 2, "長文應分頁");
});

// ---------- 4. AI 文案 ----------
check("文案驗證：主題必填/上限、選項清單、自訂需求必填", () => {
  assert.equal(validateCopywriteInput({ topic: "", type: "social", tone: "lively", length: "medium" }).ok, false);
  assert.equal(
    validateCopywriteInput({ topic: "x".repeat(501), type: "social", tone: "lively", length: "medium" }).ok,
    false,
  );
  assert.equal(validateCopywriteInput({ topic: "咖啡", type: "poem", tone: "lively", length: "medium" }).ok, false);
  assert.equal(validateCopywriteInput({ topic: "咖啡", type: "custom", tone: "warm", length: "short" }).ok, false);
  const ok = validateCopywriteInput({
    topic: " 新開的咖啡店 ",
    type: "social",
    tone: "lively",
    length: "medium",
  });
  assert.ok(ok.ok && ok.input.topic === "新開的咖啡店");
});

check("文案提示詞：類型/語氣/長度/主題都進 prompt，標題不帶長度", () => {
  const social = buildCopywritePrompt({
    topic: "手工皂禮盒",
    type: "social",
    tone: "warm",
    length: "long",
    customInstruction: "",
  });
  assert.ok(social.user.includes("手工皂禮盒"));
  assert.ok(social.user.includes("hashtag"));
  assert.ok(social.user.includes("溫暖親切"));
  assert.ok(social.user.includes("約 300 字"));
  assert.ok(social.system.includes("只輸出文案本身"));
  const title = buildCopywritePrompt({
    topic: "咖啡店",
    type: "title",
    tone: "concise",
    length: "short",
    customInstruction: "",
  });
  assert.ok(title.user.includes("5 個"));
  assert.ok(!title.user.includes("約 50 字"));
  const custom = buildCopywritePrompt({
    topic: "茶會",
    type: "custom",
    tone: "professional",
    length: "medium",
    customInstruction: "寫邀請函開頭",
  });
  assert.ok(custom.user.includes("寫邀請函開頭"));
});

check("文案輸出清理：去程式碼框/引號，空內容回空字串", () => {
  assert.equal(cleanCopywriteOutput("```\n你好世界\n```"), "你好世界");
  assert.equal(cleanCopywriteOutput("「你好」"), "你好");
  assert.equal(cleanCopywriteOutput("   "), "");
  assert.equal(cleanCopywriteOutput("第一行\n第二行"), "第一行\n第二行");
});

check("文案守衛：停用/模型留空擋下，正常放行", () => {
  assert.equal(copywriteGuard({ enabled: false, pricePoints: 10, model: "m" })?.status, 503);
  assert.equal(copywriteGuard({ enabled: true, pricePoints: 10, model: "  " })?.status, 503);
  assert.equal(copywriteGuard({ enabled: true, pricePoints: 10, model: "m" }), null);
});

// ---------- 5. 後台設定與計價鏈 ----------
check("後台設定：36 項、§31–33 預設值（8/8/10）與已驗證模型", () => {
  assert.equal(FEATURE_SETTING_KEYS.length, 43);
  assert.deepEqual(DEFAULT_PDF_PAGE_NUM, { enabled: true, pricePoints: 8 });
  assert.deepEqual(DEFAULT_MARKDOWN, { enabled: true, pricePoints: 8 });
  assert.equal(DEFAULT_AI_COPYWRITE.enabled, true);
  assert.equal(DEFAULT_AI_COPYWRITE.pricePoints, 10);
  // 與字幕翻譯共用已驗證文字模型，絕不另填未驗證模型
  assert.equal(DEFAULT_AI_COPYWRITE.model, DEFAULT_SUBTITLE_TRANSLATION.model);
  assert.equal(FEATURE_DEFAULTS[FEATURE_PDF_PAGE_NUM], DEFAULT_PDF_PAGE_NUM);
  assert.equal(FEATURE_DEFAULTS[FEATURE_MARKDOWN], DEFAULT_MARKDOWN);
  assert.equal(FEATURE_DEFAULTS[FEATURE_AI_COPYWRITE], DEFAULT_AI_COPYWRITE);
});

check("計價：管理員覆寫價取代登錄價（jobs 鏈）與 AI 計價（文案路由）", () => {
  const pagenum = getTool("pdf-pagenum")!;
  const overridden = calculateDynamicToolCost(pagenum, {}, 1, false, { isFreeTrial: false, discountPercent: 0 }, 20);
  assert.equal(overridden.totalCost, 20);
  const registry = calculateDynamicToolCost(pagenum, {}, 1, false, { isFreeTrial: false, discountPercent: 0 });
  assert.equal(registry.totalCost, 8);
  const copy = getTool("doc-ai-copy")!;
  assert.equal(calculateAiToolCost(copy, 10, false, { isFreeTrial: false, discountPercent: 0 }).totalCost, 10);
  assert.equal(calculateAiToolCost(copy, 10, false, { isFreeTrial: true, discountPercent: 0 }).totalCost, 0);
});

check("接線：jobs 覆寫、public API、admin §31–33、seed、SQL 檔", () => {
  const jobs = src("src/app/api/jobs/route.ts");
  for (const s of ["getPdfPageNumSettings", "getMarkdownSettings", "getAiCopywriteSettings",
    'tool.id === "pdf-pagenum"', 'tool.id === "doc-markdown"', 'tool.id === "doc-ai-copy"',
    "pdfPageNumPrice ?? markdownPrice ?? aiCopywritePrice"]) {
    assert.ok(jobs.includes(s), `jobs 缺 ${s}`);
  }
  const pub = src("src/app/api/features/public/route.ts");
  for (const s of ["pdfPageNum:", "markdown:", "aiCopywrite:"]) {
    assert.ok(pub.includes(s), `public 缺 ${s}`);
  }
  assert.ok(!pub.includes("aiCopywrite.model"), "public API 不可公開模型 ID");
  const admin = src("src/app/admin/features/page.tsx");
  for (const s of ['title="31. PDF 加頁碼"', 'title="32. Markdown 轉換"', 'title="33. AI 文案產生"']) {
    assert.ok(admin.includes(s), `admin 缺 ${s}`);
  }
  const seed = src("src/lib/seed.ts");
  for (const s of ["feature_pdf_page_num", "feature_markdown", "feature_ai_copywrite"]) {
    assert.ok(seed.includes(s), `seed 缺 ${s}`);
  }
  const sql = src("scripts/sql/document-tools-batch4.sql");
  assert.ok(sql.includes("on conflict (key) do nothing"));
  assert.ok(!sql.includes("/*"), "SQL 只可用 -- 註解");
});

check("接線：文案路由成功才扣點（退款/白話錯誤/無原始上游 JSON）", () => {
  const route = src("src/app/api/ai/copywrite/route.ts");
  for (const s of ["generateTextWithAi", "refundCredits", "copywriteGuard", "validateCopywriteInput",
    "getAiCopywriteSettings", "aiUsage"]) {
    assert.ok(route.includes(s), `copywrite route 缺 ${s}`);
  }
  const nvidia = src("src/lib/ai/nvidia.ts");
  assert.ok(nvidia.includes("export async function generateTextWithAi"));
  assert.ok(nvidia.includes("/v1/chat/completions"), "文案與翻譯共用 chat completions 路徑");
});

check("接線：三個客製化工作區（分類頁+工具頁、render-before-charge、預覽）", () => {
  const studio = src("src/components/CategoryStudio.tsx");
  const page = src("src/app/tools/[category]/[toolId]/page.tsx");
  for (const s of ["PdfPageNumWorkspace", "MarkdownWorkspace", "AiCopywriteWorkspace"]) {
    assert.ok(studio.includes(s) && page.includes(s), `路由缺 ${s}`);
  }
  assert.ok(src("src/components/PdfPageNumWorkspace.tsx").includes("useChargedRunner"));
  assert.ok(src("src/components/MarkdownWorkspace.tsx").includes("useChargedRunner"));
  assert.ok(src("src/components/AiCopywriteWorkspace.tsx").includes("/api/ai/copywrite"));
  assert.ok(src("src/lib/engine/document-tools.ts").includes("resolveTextFont"), "中文必須走 CJK 字型引擎");
});

check("文案：全站工具數處處都是 100", () => {
  assert.ok(src("src/lib/festival.ts").includes("100 個真實檔案處理工具"));
  assert.ok(src("src/app/admin/campaigns/page.tsx").includes("全站 100 個工具"));
  assert.ok(!src("src/lib/festival.ts").includes("84 個"));
});

console.log(`\n文件工具批次 4：${passed} 項檢查全部通過`);
