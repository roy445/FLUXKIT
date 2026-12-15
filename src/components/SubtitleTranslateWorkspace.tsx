// 字幕檔翻譯工作區（專用，批次 9）：上傳 .srt/.vtt → 本機嚴格解析
// 預覽前幾條（免費）→ 選原語言/目標語言 → 伺服器端 AI 逐條翻譯
// （/api/subtitles/translate-file，成功才扣點、失敗不扣點）→
// 對照預覽前幾條 → 下載 SRT/VTT（時間軸、條數、順序完全不變）。
// 格式不對的字幕檔在本機就擋下，不送出、不扣點。
"use client";
import { useState } from "react";
import { Captions, Download, Sparkles, CheckCircle2 } from "lucide-react";
import { getTool } from "@/lib/tools";
import { SUPPORTED_LANGUAGES } from "@/lib/subtitles";
import {
  parseSubtitleCuesStrict,
  serializeSubtitleCues,
  formatCueTime,
  SUBTITLE_TRANSLATE_MAX_CUES,
  type SubtitleCue,
  type SubtitleFileFormat,
} from "@/lib/subtitle-translate";
import { downloadBlob } from "@/lib/download";
import {
  useToolPricing,
  UploadBox,
  ErrorBox,
  DisabledBox,
  RunButton,
  ChipGroup,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import {
  useTokenEstimate,
  useAiTokenMinPoints,
  TokenEstimateLine,
  ActualPointsLine,
} from "./token-pricing-ui";

const TOOL = getTool("vid-subtitle-translate")!;
const PREVIEW_COUNT = 5;

interface LoadedFile {
  name: string;
  format: SubtitleFileFormat;
  cues: SubtitleCue[];
}

export function SubtitleTranslateWorkspace() {
  const pricing = useToolPricing("subtitleFileTranslate", 15);
  const minPoints = useAiTokenMinPoints();

  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [sourceLanguage, setSourceLanguage] = useState("en");
  const [targetLanguage, setTargetLanguage] = useState("zh-TW");
  const [outputFormat, setOutputFormat] = useState<"same" | SubtitleFileFormat>("same");
  const [translated, setTranslated] = useState<SubtitleCue[] | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [actualPoints, setActualPoints] = useState<number | null>(null);
  const estimate = useTokenEstimate(
    loaded ? { kind: "subtitle-file", text: loaded.cues.map((c) => c.text).join("\n") } : null,
  );
  const estimateLabel = estimate ? `預估約 ${estimate.estimatedPoints} 點` : `${minPoints} 點起`;

  async function onFile(f: File) {
    setError("");
    setTranslated(null);
    try {
      const text = await f.text();
      const parsed = parseSubtitleCuesStrict(text, f.name);
      setLoaded({ name: f.name, format: parsed.format, cues: parsed.cues });
    } catch (e) {
      setLoaded(null);
      setError(e instanceof Error ? e.message : "字幕檔讀取失敗，沒有扣點");
    }
  }

  async function onRun() {
    if (!loaded) return;
    if (!pricing.me) {
      setError("請先登入帳號再使用這個工具");
      return;
    }
    if (sourceLanguage === targetLanguage) {
      setError("目標語言與原語言相同，請選擇其他語言（沒有扣點）");
      return;
    }
    if (estimate && pricing.me.balance < estimate.estimatedPoints) {
      setError(`點數不足：預估約 ${estimate.estimatedPoints} 點，目前餘額 ${pricing.me.balance} 點`);
      return;
    }
    setError("");
    setTranslated(null);
    setActualPoints(null);
    setRunning(true);
    try {
      const res = await fetch("/api/subtitles/translate-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: loaded.name,
          cues: loaded.cues,
          sourceLanguage,
          targetLanguage,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        cues?: SubtitleCue[];
        error?: string;
        creditsCharged?: number;
        balance?: number;
      };
      if (!res.ok || !data.cues) {
        throw new Error(data.error ?? "字幕檔翻譯失敗，請稍後再試（沒有扣點）");
      }
      if (data.cues.length !== loaded.cues.length) {
        throw new Error("翻譯回應條數不符，請再試一次（沒有扣點）");
      }
      setTranslated(data.cues);
      setActualPoints(typeof data.creditsCharged === "number" ? data.creditsCharged : null);
      if (typeof data.balance === "number") {
        pricing.setMe((m) => (m ? { ...m, balance: data.balance as number } : m));
      } else if (typeof data.creditsCharged === "number") {
        pricing.setMe((m) => (m ? { ...m, balance: m.balance - (data.creditsCharged as number) } : m));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "字幕檔翻譯失敗，請稍後再試（沒有扣點）");
    } finally {
      setRunning(false);
    }
  }

  function onDownload() {
    if (!loaded || !translated) return;
    const format = outputFormat === "same" ? loaded.format : outputFormat;
    const text = serializeSubtitleCues(translated, format);
    const base = loaded.name.replace(/\.[^.]+$/, "");
    downloadBlob(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
      `${base}_${targetLanguage}.${format}`,
    );
  }

  if (pricing.disabled) return <DisabledBox toolName={TOOL.name} />;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <Captions className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">字幕檔翻譯</h2>
          <p className="text-sm text-[#475569]">
            上傳 .srt 或 .vtt 字幕檔，AI 逐條翻譯，時間軸、條數與順序完全不變。
            一次最多 {SUBTITLE_TRANSLATE_MAX_CUES} 條，長字幕檔會自動分段翻譯；
            字幕文字會傳送至 AI 服務翻譯，成功才扣點、失敗不扣點。
            格式標籤（如斜體）會移除，每條譯文為一行。
          </p>
        </div>
      </div>

      <div className="flex gap-2.5 rounded-2xl border-2 border-sky-200 bg-sky-50 p-4 text-sm font-medium text-sky-900">
        <Sparkles className="h-5 w-5 shrink-0 text-sky-600" />
        <p>這是 AI 翻譯工具：譯文由 AI 生成，請檢查正確性後再使用。預覽免費，確認語言後才翻譯扣點。</p>
      </div>

      <ErrorBox message={error} />

      {!loaded ? (
        <UploadBox
          label="上傳字幕檔"
          hint=".srt 或 .vtt；先免費預覽，格式不對會先提醒、不扣點"
          accept=".srt,.vtt"
          onFile={onFile}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-all text-xs font-medium text-[#475569]">
              {loaded.name} · {loaded.format.toUpperCase()} · 共 {loaded.cues.length} 條字幕
            </p>
            <button
              type="button"
              onClick={() => { setLoaded(null); setTranslated(null); setError(""); }}
              className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]"
            >
              換一個字幕檔
            </button>
          </div>

          <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <p className="text-xs font-black text-[#0F172A]">
              原文字幕預覽（前 {Math.min(PREVIEW_COUNT, loaded.cues.length)} 條，免費）
            </p>
            <ul className="mt-2 space-y-1.5" data-testid="subtitle-preview">
              {loaded.cues.slice(0, PREVIEW_COUNT).map((cue, i) => (
                <li key={i} className="text-sm text-[#334155]">
                  <span className="mr-2 font-mono text-xs text-[#64748B]">
                    {formatCueTime(cue.start, loaded.format)} --&gt; {formatCueTime(cue.end, loaded.format)}
                  </span>
                  <span className="break-words">{cue.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="subtitle-source-lang">原語言</label>
              <select
                id="subtitle-source-lang"
                data-testid="subtitle-source-lang"
                value={sourceLanguage}
                onChange={(e) => setSourceLanguage(e.target.value)}
                className={`${inputCls} mt-2`}
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>{l.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="subtitle-target-lang">翻譯成</label>
              <select
                id="subtitle-target-lang"
                data-testid="subtitle-target-lang"
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                className={`${inputCls} mt-2`}
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>{l.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className={labelCls}>下載格式</span>
            <div className="mt-2">
              <ChipGroup
                options={[
                  { value: "same" as const, label: `與原檔相同（${loaded.format.toUpperCase()}）` },
                  { value: "srt" as const, label: "SRT" },
                  { value: "vtt" as const, label: "VTT" },
                ]}
                value={outputFormat}
                onChange={setOutputFormat}
              />
            </div>
          </div>

          <TokenEstimateLine estimate={estimate} minPoints={minPoints} balance={pricing.me?.balance ?? null} />
          <RunButton running={running} onClick={onRun}>
            {running
              ? `AI 翻譯中（共 ${loaded.cues.length} 條，長字幕檔需要較久）…`
              : `開始翻譯（${estimateLabel}）`}
          </RunButton>
        </>
      )}

      {loaded && translated ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            翻譯完成（共 {translated.length} 條，時間軸不變）
          </div>
          <p className="mt-1 text-xs font-medium text-[#475569]">
            前 {Math.min(PREVIEW_COUNT, translated.length)} 條對照預覽，確認譯文沒問題再下載。
          </p>
          {actualPoints !== null && (
            <div className="mt-1.5">
              <ActualPointsLine points={actualPoints} />
            </div>
          )}
          <ul className="mt-3 space-y-2" data-testid="subtitle-result-preview">
            {translated.slice(0, PREVIEW_COUNT).map((cue, i) => (
              <li key={i} className="text-sm">
                <span className="mr-2 font-mono text-xs text-[#64748B]">
                  {formatCueTime(cue.start, loaded.format)} --&gt; {formatCueTime(cue.end, loaded.format)}
                </span>
                <span className="break-words text-[#64748B]">{loaded.cues[i].text}</span>
                <span className="block break-words font-bold text-[#0F172A]">{cue.text}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onDownload}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載譯好的字幕檔（{(outputFormat === "same" ? loaded.format : outputFormat).toUpperCase()}）
          </button>
        </div>
      ) : null}
    </div>
  );
}
