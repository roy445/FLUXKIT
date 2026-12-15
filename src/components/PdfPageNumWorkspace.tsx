// PDF 加頁碼工作區（專用）：上傳 PDF → 選位置／格式／起始頁碼／大小／顏色
// （即時預覽頁碼會印在哪裡）→ 本機加好頁碼成功才扣點。不使用 AI，檔案不上傳。
"use client";
import { useMemo, useState } from "react";
import { FileDigit, Download, CheckCircle2 } from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { getTool } from "@/lib/tools";
import {
  PAGE_NUM_POSITIONS,
  PAGE_NUM_FORMATS,
  PAGE_NUM_COLOURS,
  pageNumberText,
  normalizePageNumOptions,
  type PageNumPosition,
  type PageNumFormat,
} from "@/lib/document-tools";
import { addPageNumbersToPdf } from "@/lib/engine/document-tools";
import { downloadBlob } from "@/lib/download";
import {
  useToolPricing,
  useChargedRunner,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("pdf-pagenum")!;

export function PdfPageNumWorkspace() {
  const pricing = useToolPricing("pdfPageNum", 8);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "pdf-pagenum" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [position, setPosition] = useState<PageNumPosition>("bottom-center");
  const [format, setFormat] = useState<PageNumFormat>("zh");
  const [startNumber, setStartNumber] = useState(1);
  const [fontSize, setFontSize] = useState(11);
  const [colour, setColour] = useState("#334155");
  const [skipFirstPage, setSkipFirstPage] = useState(false);
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  const opts = useMemo(
    () => normalizePageNumOptions({ position, format, startNumber, fontSize, colour, skipFirstPage }),
    [position, format, startNumber, fontSize, colour, skipFirstPage],
  );
  // 預覽用第二頁（或第一頁）的頁碼文字，讓跳過首頁時也看得到效果。
  const previewIndex = skipFirstPage && pageCount > 1 ? 1 : 0;
  const previewText =
    pageNumberText(previewIndex, pageCount > 0 ? pageCount : 10, opts) ?? "（首頁不印）";
  const previewPosCls =
    position === "bottom-center"
      ? "bottom-3 left-1/2 -translate-x-1/2"
      : position === "bottom-right"
        ? "bottom-3 right-4"
        : position === "top-center"
          ? "top-3 left-1/2 -translate-x-1/2"
          : "top-3 right-4";

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const doc = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: false });
      const count = doc.getPageCount();
      if (count === 0) throw new Error("這個 PDF 沒有任何頁面，請換一個 PDF 再試");
      setFile(f);
      setPageCount(count);
    } catch (e) {
      setFile(null);
      setPageCount(0);
      setError(
        e instanceof Error && e.message.includes("沒有任何頁面")
          ? e.message
          : `「${f.name}」無法讀取（可能有密碼保護或檔案損壞），請換一個 PDF 再試，沒有扣點`,
      );
    }
  }

  function onRun() {
    if (!file) return;
    setError("");
    setOut(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { ...opts },
      render: async (report) => {
        report(30, "加上頁碼…");
        const bytes = await addPageNumbersToPdf(await file.arrayBuffer(), opts);
        report(85, "完成");
        const name = file.name.replace(/\.pdf$/i, "") + "_頁碼.pdf";
        return {
          outs: [{ name, blob: new Blob([bytes as BlobPart], { type: "application/pdf" }) }],
        };
      },
      onDone: (result) => setOut(result.outs[0] ?? null),
      onError: setError,
    });
  }

  if (pricing.disabled) return <DisabledBox toolName={TOOL.name} />;

  return (
    <div className="space-y-5">
      <UploadBox
        label={file ? "換一份 PDF" : "上傳 PDF"}
        hint="在每一頁印上頁碼，全部在瀏覽器端處理、檔案不上傳"
        accept="application/pdf,.pdf"
        onFile={onFile}
      />
      {file && (
        <p className="min-w-0 break-all text-xs font-medium text-[#475569]">
          {file.name} · 共 {pageCount} 頁
        </p>
      )}

      <div className="grid gap-5 md:grid-cols-[1fr_220px]">
        <div className="space-y-4">
          <div>
            <span className={labelCls}>頁碼位置</span>
            <div className="mt-2">
              <ChipGroup options={PAGE_NUM_POSITIONS} value={position} onChange={setPosition} />
            </div>
          </div>
          <div>
            <span className={labelCls}>頁碼格式</span>
            <div className="mt-2">
              <ChipGroup options={PAGE_NUM_FORMATS} value={format} onChange={setFormat} />
            </div>
            <p className="mt-1.5 text-xs text-[#64748B]">
              「X / 總頁數」的分母是最後一頁的頁碼；起始頁碼為 1 時就是總頁數。
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls} htmlFor="pagenum-start">起始頁碼</label>
              <input
                id="pagenum-start"
                type="number"
                min={1}
                max={9999}
                value={startNumber}
                onChange={(e) => setStartNumber(Math.max(1, Math.min(9999, Number(e.target.value) || 1)))}
                className={`${inputCls} mt-2`}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="pagenum-size">字體大小（{fontSize} pt）</label>
              <input
                id="pagenum-size"
                type="range"
                min={8}
                max={28}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="mt-4 w-full accent-[#0284C7]"
              />
            </div>
          </div>
          <div>
            <span className={labelCls}>文字顏色</span>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {PAGE_NUM_COLOURS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.label}
                  aria-label={`顏色：${c.label}`}
                  onClick={() => setColour(c.value)}
                  className={`h-10 w-10 rounded-full border-2 transition ${
                    colour.toLowerCase() === c.value.toLowerCase()
                      ? "border-[#0284C7] ring-2 ring-[#0284C7]/30"
                      : "border-[#E2E8F0]"
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
              <input
                type="color"
                aria-label="自訂顏色"
                value={colour}
                onChange={(e) => setColour(e.target.value)}
                className="h-10 w-14 cursor-pointer rounded-xl border-2 border-[#E2E8F0] bg-white p-1"
              />
              <span className="text-xs font-bold text-[#475569]">{colour}</span>
            </div>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-bold text-[#0F172A]">
            <input
              type="checkbox"
              checked={skipFirstPage}
              onChange={(e) => setSkipFirstPage(e.target.checked)}
              className="h-5 w-5 accent-[#0284C7]"
            />
            跳過首頁（封面不印頁碼）
          </label>
        </div>

        <div>
          <span className={labelCls}>位置預覽</span>
          <div className="relative mx-auto mt-2 aspect-[3/4] w-full max-w-[220px] rounded-xl border-2 border-[#E2E8F0] bg-white shadow-sm">
            <div className="absolute inset-x-6 top-8 space-y-2">
              <div className="h-2 rounded bg-[#E2E8F0]" />
              <div className="h-2 rounded bg-[#E2E8F0]" />
              <div className="h-2 w-2/3 rounded bg-[#E2E8F0]" />
            </div>
            <span
              data-testid="pagenum-preview"
              className={`absolute whitespace-nowrap font-bold ${previewPosCls}`}
              style={{ color: colour, fontSize: Math.max(10, fontSize) }}
            >
              {previewText}
            </span>
          </div>
          <p className="mt-1.5 text-center text-xs text-[#64748B]">
            {skipFirstPage ? "預覽的是第二頁" : "預覽的是第一頁"}
          </p>
        </div>
      </div>

      <ErrorBox message={error} />
      <PriceLine pricing={pricing} unit="份 PDF" />
      <RunButton running={running} disabled={!file} onClick={onRun}>
        <FileDigit className="h-4 w-4" />
        {running ? "加上頁碼中…" : `加上頁碼（${pricing.cost} 點）`}
      </RunButton>

      {out && (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            頁碼加好了
          </div>
          <p className="mt-1 text-xs font-medium text-[#475569]">
            共 {pageCount} 頁{skipFirstPage ? "，首頁未印頁碼" : ""}，格式「{previewText}」。
          </p>
          <button
            type="button"
            onClick={() => downloadBlob(out.blob, out.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載 {out.name}
          </button>
        </div>
      )}
    </div>
  );
}
