// Markdown 轉換工作區（專用）：三種模式各自流程——
// Markdown → HTML（下載完整網頁檔）、Markdown → PDF（樣式排版 A4）、
// HTML → Markdown。輸入即時預覽（免費），下載轉換結果才扣點。
// 全部瀏覽器端處理，不使用 AI；預覽與下載的 HTML 都先清理危險標籤。
"use client";
import { useMemo, useState } from "react";
import { FileCode2, FileText, FileDown, Download, CheckCircle2, Sparkles } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  MARKDOWN_MODES,
  MARKDOWN_MAX_CHARS,
  assertMarkdownInput,
  markdownToHtmlFragment,
  markdownToHtmlDocument,
  htmlToMarkdown,
  type MarkdownMode,
} from "@/lib/document-tools";
import { markdownToPdfBlob } from "@/lib/engine/document-tools";
import { downloadBlob } from "@/lib/download";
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

const TOOL = getTool("doc-markdown")!;

const SAMPLE_MD = `# 我的第一份 Markdown

這是一段**粗體**與*斜體*文字，支援中文排版。

## 重點清單

- 第一項
- 第二項

> 這是一句引言。

| 項目 | 數量 |
| --- | --- |
| 蘋果 | 3 |
| 香蕉 | 5 |

\`\`\`
const hello = "你好";
\`\`\`
`;

const PREVIEW_CSS = `
.md-preview{line-height:1.75;color:#1e293b;font-size:15px;word-break:break-word}
.md-preview h1{font-size:26px;line-height:1.3;border-bottom:2px solid #e2e8f0;padding-bottom:8px;margin:0 0 14px}
.md-preview h2{font-size:21px;margin:26px 0 10px}
.md-preview h3{font-size:17px;margin:20px 0 8px}
.md-preview p{margin:10px 0}
.md-preview ul,.md-preview ol{margin:10px 0;padding-left:24px}
.md-preview li{margin:4px 0}
.md-preview code{background:#f1f5f9;padding:2px 6px;border-radius:6px;font-size:13px}
.md-preview pre{background:#0f172a;color:#e2e8f0;padding:14px;border-radius:12px;overflow-x:auto}
.md-preview pre code{background:none;color:inherit;padding:0}
.md-preview blockquote{border-left:4px solid #0284c7;margin:14px 0;padding:4px 14px;color:#475569;background:#f0f9ff}
.md-preview table{border-collapse:collapse;width:100%;margin:14px 0}
.md-preview th,.md-preview td{border:1px solid #cbd5e1;padding:7px 10px;text-align:left}
.md-preview th{background:#f1f5f9}
.md-preview a{color:#0284c7}
.md-preview img{max-width:100%}
.md-preview hr{border:none;border-top:2px solid #e2e8f0;margin:22px 0}
`;

export function MarkdownWorkspace() {
  const pricing = useToolPricing("markdown", 8);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "doc-markdown" && runnerJob.status === "running";

  const [mode, setMode] = useState<MarkdownMode>("md2html");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  const isHtmlInput = mode === "html2md";
  const previewHtml = useMemo(() => {
    if (isHtmlInput || !text.trim()) return "";
    try {
      return markdownToHtmlFragment(text);
    } catch {
      return "";
    }
  }, [text, isHtmlInput]);
  const previewMd = useMemo(() => {
    if (!isHtmlInput || !text.trim()) return "";
    try {
      return htmlToMarkdown(text);
    } catch {
      return "";
    }
  }, [text, isHtmlInput]);

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const content = await f.text();
      if (content.length > MARKDOWN_MAX_CHARS) {
        throw new Error(
          `檔案太大了：目前支援 ${MARKDOWN_MAX_CHARS.toLocaleString()} 字以內，這份約 ${content.length.toLocaleString()} 字，沒有扣點。`,
        );
      }
      setText(content);
      setFileName(f.name);
      // 依副檔名自動切到合理模式（使用者仍可手動切換）。
      if (/\.html?$/i.test(f.name)) setMode("html2md");
      else if (mode === "html2md") setMode("md2html");
    } catch (e) {
      setError(e instanceof Error ? e.message : "檔案讀取失敗，請換一個檔案再試");
    }
  }

  function baseName() {
    return (fileName.replace(/\.[^.]+$/, "") || "markdown").slice(0, 60);
  }

  function onDownload() {
    setError("");
    setOut(null);
    try {
      assertMarkdownInput(text, mode);
    } catch (e) {
      setError(e instanceof Error ? e.message : "輸入內容有問題");
      return;
    }
    const inputName = fileName || (isHtmlInput ? "貼上的 HTML" : "輸入的 Markdown");
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [inputName],
      inputSize: new Blob([text]).size,
      params: { mode },
      render: async (report) => {
        report(35, "轉換中…");
        let outFile: OutFile;
        if (mode === "md2html") {
          outFile = {
            name: `${baseName()}.html`,
            blob: new Blob([markdownToHtmlDocument(text, baseName())], {
              type: "text/html;charset=utf-8",
            }),
          };
        } else if (mode === "md2pdf") {
          outFile = { name: `${baseName()}.pdf`, blob: await markdownToPdfBlob(text) };
        } else {
          outFile = {
            name: `${baseName()}.md`,
            blob: new Blob([htmlToMarkdown(text)], { type: "text/markdown;charset=utf-8" }),
          };
        }
        report(85, "完成");
        return { outs: [outFile] };
      },
      onDone: (result) => {
        const f = result.outs[0];
        setOut(f ?? null);
        if (f) downloadBlob(f.blob, f.name);
      },
      onError: setError,
    });
  }

  if (pricing.disabled) return <DisabledBox toolName={TOOL.name} />;

  const downloadLabel =
    mode === "md2html" ? "下載 HTML" : mode === "md2pdf" ? "下載 PDF" : "下載 Markdown";

  return (
    <div className="space-y-5">
      <style>{PREVIEW_CSS}</style>
      <div>
        <span className={labelCls}>轉換模式</span>
        <div className="mt-2">
          <ChipGroup
            options={MARKDOWN_MODES}
            value={mode}
            onChange={(m) => {
              setMode(m);
              setOut(null);
              setError("");
            }}
          />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className={labelCls} htmlFor="markdown-input">
              {isHtmlInput ? "HTML 內容" : "Markdown 內容"}
            </label>
            <div className="flex items-center gap-2">
              {!isHtmlInput && (
                <button
                  type="button"
                  onClick={() => {
                    setText(SAMPLE_MD);
                    setFileName("");
                    setOut(null);
                  }}
                  className="flex min-h-11 items-center gap-1.5 rounded-full border-2 border-[#E2E8F0] bg-white px-3.5 py-1.5 text-xs font-black text-[#334155] transition hover:border-[#0284C7]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  填入範例
                </button>
              )}
              <label className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-2 border-[#E2E8F0] bg-white px-3.5 py-1.5 text-xs font-black text-[#334155] transition hover:border-[#0284C7]">
                <FileDown className="h-3.5 w-3.5" />
                上傳檔案
                <input
                  type="file"
                  accept={isHtmlInput ? ".html,.htm,.txt" : ".md,.markdown,.txt"}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
          <textarea
            id="markdown-input"
            data-testid="markdown-input"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOut(null);
            }}
            rows={16}
            placeholder={
              isHtmlInput
                ? "把 HTML 貼在這裡，例如 <h1>標題</h1><p>內文</p>"
                : "# 標題\n\n在這裡輸入 Markdown，右邊即時預覽。"
            }
            className="mt-2 w-full resize-y rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-3 font-mono text-sm leading-relaxed text-[#0F172A] outline-none focus:border-[#0284C7]"
          />
          <p className="mt-1.5 text-xs text-[#64748B]">
            {fileName ? `${fileName} · ` : ""}
            {text.length.toLocaleString()} / {MARKDOWN_MAX_CHARS.toLocaleString()} 字 · 預覽免費，下載才扣點
          </p>
        </div>

        <div>
          <span className={labelCls}>{isHtmlInput ? "Markdown 預覽" : "即時預覽"}</span>
          <div
            data-testid="markdown-preview"
            className="mt-2 min-h-[320px] overflow-x-auto rounded-2xl border-2 border-[#E2E8F0] bg-white px-5 py-4"
          >
            {isHtmlInput ? (
              previewMd ? (
                <pre className="whitespace-pre-wrap break-words font-mono text-sm leading-relaxed text-[#0F172A]">
                  {previewMd}
                </pre>
              ) : (
                <p className="text-sm text-[#94A3B8]">貼上 HTML 後，這裡會顯示轉好的 Markdown。</p>
              )
            ) : previewHtml ? (
              <div className="md-preview" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            ) : (
              <p className="text-sm text-[#94A3B8]">輸入 Markdown 後，這裡會即時顯示排版結果。</p>
            )}
          </div>
          {mode === "md2pdf" && (
            <p className="mt-1.5 text-xs text-[#64748B]">
              PDF 為 A4 樣式排版（標題、清單、引言、程式碼、表格）；外部圖片以替代文字標示、不下載，原始 HTML 標籤不排版。
            </p>
          )}
        </div>
      </div>

      <ErrorBox message={error} />
      <PriceLine pricing={pricing} unit="次下載" />
      <RunButton running={running} disabled={!text.trim()} onClick={onDownload}>
        {mode === "md2pdf" ? <FileText className="h-4 w-4" /> : <FileCode2 className="h-4 w-4" />}
        {running ? "轉換中…" : `${downloadLabel}（${pricing.cost} 點）`}
      </RunButton>

      {out && (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            轉換完成，已開始下載
          </div>
          <button
            type="button"
            onClick={() => downloadBlob(out.blob, out.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            再次下載 {out.name}（不另扣點）
          </button>
        </div>
      )}
    </div>
  );
}
