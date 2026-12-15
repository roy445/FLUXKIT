// PDF 表格擷取工作區（專用）：上傳 PDF → 免費分析偵測表格並預覽
// → 選 XLSX/CSV → 下載才扣點。沒有文字層（掃描檔）或偵測不到
// 表格時明講、不扣點，並指到「掃描 PDF 變可搜尋」。不使用 AI。
"use client";
import { useState } from "react";
import Link from "next/link";
import { Table2, Download, CheckCircle2, UploadCloud } from "lucide-react";
import { getTool } from "@/lib/tools";
import { PDF_TABLE_MAX_PAGES, type DetectedTable } from "@/lib/pdf-tools";
import { analyzePdfTables, buildTableFile, type PdfTableAnalysis } from "@/lib/engine/pdf-tools";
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
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("pdf-table")!;

export function PdfTableWorkspace() {
  const pricing = useToolPricing("pdfTable", 15);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "pdf-table" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<PdfTableAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [format, setFormat] = useState<"xlsx" | "csv">("xlsx");
  const [error, setError] = useState("");
  const [result, setResult] = useState<OutFile | null>(null);

  async function onFile(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    setError("");
    setResult(null);
    setAnalysis(null);
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      setFile(null);
      setError("請上傳 PDF 檔案（沒有扣點）");
      return;
    }
    setFile(f);
    setAnalyzing(true);
    try {
      setAnalysis(await analyzePdfTables(f));
    } catch (e) {
      setError(e instanceof Error ? e.message : "分析失敗（沒有扣點）");
    } finally {
      setAnalyzing(false);
    }
  }

  const tables: DetectedTable[] = analysis?.tables ?? [];
  const totalRows = tables.reduce((a, t) => a + t.rows.length, 0);

  function onRun() {
    if (!file || tables.length === 0) return;
    setError("");
    setResult(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { format, tableCount: tables.length, rowCount: totalRows },
      render: async (report) => {
        report(60, `產生 ${format.toUpperCase()}…`);
        const out = buildTableFile(tables, format, file.name);
        return { outs: [out], data: out.name };
      },
      onDone: (jobResult) => setResult(jobResult.outs[0]),
      onError: setError,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
          <Table2 className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">PDF 表格擷取</h2>
          <p className="text-sm text-[#475569]">
            把 PDF 裡對齊整齊的表格抓出來，轉成 Excel（XLSX）或 CSV。
            <b>先免費預覽偵測結果，下載才扣點</b>；檔案只在你的瀏覽器處理，不會上傳，不使用 AI。
            對齊清楚的表格效果最好；合併儲存格、跨欄標題等複雜版面可能需要下載後手動整理。
            掃描圖片做成的 PDF 沒有文字層，抓不到表格（請先用「掃描 PDF 變可搜尋」）。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="PDF 表格擷取" /> : null}
      <ErrorBox message={error} />

      <label className="flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center transition hover:border-rose-500">
        <UploadCloud className="h-10 w-10 text-rose-600" />
        <span className="mt-2 text-sm font-black text-[#0F172A]">
          {file ? "重新上傳一份 PDF" : "上傳 PDF"}
        </span>
        <span className="mt-0.5 text-xs text-[#64748B]">
          一次分析最多 {PDF_TABLE_MAX_PAGES} 頁；預覽免費，下載才扣點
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
        <p className="break-words text-sm font-bold text-[#0F172A]" data-testid="pdf-table-file">
          {file.name}
          <span className="ml-2 text-xs font-medium text-[#64748B]">{formatBytes(file.size)}</span>
          {analysis ? (
            <span className="ml-2 text-xs font-medium text-[#64748B]">
              共 {analysis.pageCount} 頁
              {analysis.analyzedPages < analysis.pageCount
                ? `（只分析前 ${analysis.analyzedPages} 頁）`
                : ""}
            </span>
          ) : null}
        </p>
      ) : null}

      {analyzing ? <p className="text-sm font-bold text-rose-700">分析表格中…</p> : null}

      {analysis && !analysis.hasText ? (
        <div
          className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800"
          data-testid="pdf-table-notext"
        >
          這份 PDF 沒有文字層（看起來是掃描圖片做成的），抓不到表格，沒有扣點。
          請先用{" "}
          <Link href="/tools/pdf/pdf-searchable" className="underline">
            掃描 PDF 變可搜尋
          </Link>{" "}
          把它變成可搜尋的 PDF，再回來擷取表格。
        </div>
      ) : null}

      {analysis && analysis.hasText && tables.length === 0 ? (
        <div
          className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800"
          data-testid="pdf-table-none"
        >
          這份 PDF 有文字，但偵測不到對齊成欄位的表格（可能本來就沒有表格，或版面太複雜），沒有扣點。
        </div>
      ) : null}

      {tables.length > 0 ? (
        <>
          <div
            className="rounded-2xl border-2 border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm font-bold text-[#0F172A]"
            data-testid="pdf-table-summary"
          >
            偵測到 {tables.length} 個表格、共 {totalRows} 列。請先檢查預覽內容正確再下載。
          </div>

          {tables.map((t, i) => (
            <div key={i} className="space-y-2" data-testid="pdf-table-preview">
              <p className={labelCls}>
                第 {t.page} 頁 表格 {i + 1}（{t.rows.length} 列 × {t.colCount} 欄）
              </p>
              <div className="overflow-x-auto rounded-2xl border-2 border-[#E2E8F0]">
                <table className="min-w-full border-collapse text-left text-sm">
                  <tbody>
                    {t.rows.map((row, r) => (
                      <tr key={r} className={r === 0 ? "bg-rose-50 font-black" : "bg-white"}>
                        {row.map((cell, c) => (
                          <td
                            key={c}
                            className="whitespace-nowrap border-b border-[#E2E8F0] px-3 py-2 text-[#0F172A]"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          <div className="space-y-2">
            <p className={labelCls}>下載格式</p>
            <ChipGroup
              options={[
                { value: "xlsx" as const, label: "Excel（XLSX，每表一工作表）" },
                { value: "csv" as const, label: "CSV" },
              ]}
              value={format}
              onChange={setFormat}
            />
            {format === "csv" && tables.length > 1 ? (
              <p className="text-xs font-medium text-[#475569]">
                CSV 只有一個檔案：{tables.length} 個表格會依序接在同一個 CSV 裡，
                以「第 X 頁 表格 Y」標題列與空白列分隔。想要每表分開，請選 XLSX。
              </p>
            ) : null}
          </div>

          <PriceLine pricing={pricing} unit="擷取" />
          <RunButton running={running} disabled={false} onClick={onRun}>
            {running
              ? "產生檔案中…"
              : `下載 ${format.toUpperCase()}（${tables.length} 個表格，${pricing.cost} 點）`}
          </RunButton>
        </>
      ) : null}

      {result ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5" data-testid="pdf-table-result">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            表格檔案已產生（{tables.length} 個表格、{totalRows} 列）
          </div>
          <button
            type="button"
            onClick={() => downloadBlob(result.blob, result.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載 {result.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}
