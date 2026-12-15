// 掃描 PDF 變可搜尋工作區（專用）：上傳 PDF → 免費檢查頁數
// （上限先講清楚）→ AI 文字辨識逐頁處理（背景任務小視窗顯示進度）
// → 嵌入不可見文字層並驗證 → 成功才扣點 → 下載。
// 與 PDF 文字辨識 OCR 相同的 AI 標示；辨識在瀏覽器端執行，檔案不上傳。
"use client";
import { useState } from "react";
import { FileSearch, Download, CheckCircle2, UploadCloud } from "lucide-react";
import { getTool } from "@/lib/tools";
import { PDF_SEARCHABLE_MAX_PAGES } from "@/lib/pdf-tools";
import {
  readPdfPageCount,
  makeSearchablePdf,
  type SearchableResult,
} from "@/lib/engine/pdf-tools";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import {
  useToolPricing,
  useChargedRunner,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  labelCls,
} from "./image-tool-shared";

const TOOL = getTool("pdf-searchable")!;

export function PdfSearchableWorkspace() {
  const pricing = useToolPricing("pdfSearchable", 20);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "pdf-searchable" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [lang, setLang] = useState<"chi_tra+eng" | "eng">("chi_tra+eng");
  const [error, setError] = useState("");
  const [result, setResult] = useState<SearchableResult | null>(null);

  const overCap = pageCount !== null && pageCount > PDF_SEARCHABLE_MAX_PAGES;

  async function onFile(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    setError("");
    setResult(null);
    setPageCount(null);
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      setFile(null);
      setError("請上傳 PDF 檔案（沒有扣點）");
      return;
    }
    setFile(f);
    setChecking(true);
    try {
      setPageCount(await readPdfPageCount(f));
    } catch (e) {
      setError(e instanceof Error ? e.message : "讀取失敗（沒有扣點）");
    } finally {
      setChecking(false);
    }
  }

  function onRun() {
    if (!file || pageCount === null || overCap) return;
    setError("");
    setResult(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { lang, pageCount },
      render: async (report) => {
        const res = await makeSearchablePdf(file, lang, report);
        return { outs: [res.out], data: res };
      },
      onDone: (jobResult) => setResult(jobResult.data as SearchableResult),
      onError: setError,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
          <FileSearch className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">掃描 PDF 變可搜尋</h2>
          <p className="text-sm text-[#475569]">
            把掃描圖片做成的 PDF 變成可以搜尋、選取、複製文字的 PDF：
            AI 文字辨識逐頁讀出文字，嵌回一份看不見的文字層，
            <b>原畫面完全不變</b>。辨識在你的瀏覽器端執行，檔案不會上傳。
            一次最多 {PDF_SEARCHABLE_MAX_PAGES} 頁（辨識較慢，頁數越多等越久）；
            辨識準確度視掃描清晰度而定，模糊或手寫字可能辨識錯誤。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="掃描 PDF 變可搜尋" /> : null}
      <ErrorBox message={error} />

      <label className="flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center transition hover:border-rose-500">
        <UploadCloud className="h-10 w-10 text-rose-600" />
        <span className="mt-2 text-sm font-black text-[#0F172A]">
          {file ? "重新上傳一份 PDF" : "上傳掃描 PDF"}
        </span>
        <span className="mt-0.5 text-xs text-[#64748B]">
          一次最多 {PDF_SEARCHABLE_MAX_PAGES} 頁；超過上限不會開始、也不會扣點
        </span>
        <input
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            void onFile(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {file ? (
        <p className="break-words text-sm font-bold text-[#0F172A]" data-testid="pdf-searchable-file">
          {file.name}
          <span className="ml-2 text-xs font-medium text-[#64748B]">{formatBytes(file.size)}</span>
          {pageCount !== null ? (
            <span className="ml-2 text-xs font-medium text-[#64748B]">共 {pageCount} 頁</span>
          ) : null}
        </p>
      ) : null}

      {checking ? <p className="text-sm font-bold text-rose-700">檢查頁數中…</p> : null}

      {overCap ? (
        <div
          className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800"
          data-testid="pdf-searchable-overcap"
        >
          這份 PDF 有 {pageCount} 頁，超過一次最多 {PDF_SEARCHABLE_MAX_PAGES} 頁的上限，
          不會開始處理、也沒有扣點。請先用「PDF 分割」拆成 {PDF_SEARCHABLE_MAX_PAGES} 頁以內再處理。
        </div>
      ) : null}

      {file && pageCount !== null && !overCap ? (
        <>
          <div className="space-y-2">
            <p className={labelCls}>文件語言</p>
            <ChipGroup
              options={[
                { value: "chi_tra+eng" as const, label: "繁體中文 + 英文" },
                { value: "eng" as const, label: "只有英文" },
              ]}
              value={lang}
              onChange={setLang}
            />
            <p className="text-xs font-medium text-[#475569]">
              選對語言辨識才準；純英文文件選「只有英文」通常更準、也更快。
              處理中可以切換到其他工具，進度會顯示在右下角小視窗。
            </p>
          </div>

          <PriceLine pricing={pricing} unit="處理" />
          <RunButton running={running} disabled={false} onClick={onRun}>
            {running
              ? "辨識處理中…"
              : `開始辨識並嵌入文字層（${pageCount} 頁，${pricing.cost} 點）`}
          </RunButton>
        </>
      ) : null}

      {result ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5" data-testid="pdf-searchable-result">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            完成：{result.pageCount} 頁共嵌入 {result.wordCount} 個辨識詞、
            {result.charCount} 個字，已驗證文字抽得出來
          </div>
          <p className="mt-1 text-xs font-medium text-[#475569]">
            下載後用任何 PDF 閱讀器開啟，都可以搜尋（Ctrl+F）、選取與複製文字，畫面與原檔相同。
            {result.charCount > 0 ? "含中文時檔案會變大（嵌入完整中文字型），這是正常的。" : ""}
          </p>
          <button
            type="button"
            onClick={() => downloadBlob(result.out.blob, result.out.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載 {result.out.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}
