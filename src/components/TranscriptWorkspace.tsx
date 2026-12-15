// 音檔轉逐字稿工作區（專用）：上傳音檔（30 分鐘以內，超過先擋下不扣點）
// → 選說話語言 → AI 在瀏覽器端辨識（檔案不上傳）→ 可編輯逐字稿，
// 下載 TXT / SRT。辨識成功才扣點；長音檔在背景跑，右下角顯示進度，
// 換頁回來可從背景工作還原結果。
"use client";
import { useEffect, useState } from "react";
import { Captions, Download, Sparkles } from "lucide-react";
import { getTool } from "@/lib/tools";
import { SUPPORTED_LANGUAGES, toSRT, type SubtitleSegment } from "@/lib/subtitles";
import {
  TRANSCRIPT_MAX_SECONDS,
  assertTranscriptAllowed,
  formatTranscript,
  applyEditedTranscript,
} from "@/lib/audio-tools";
import { transcribeVideo } from "@/lib/engine/subtitles";
import { downloadBlob } from "@/lib/download";
import {
  useToolPricing,
  useChargedRunner,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  labelCls,
  inputCls,
} from "./image-tool-shared";
import { loadAudioMeta, AudioMetaLine, AudioPlayer, formatDuration, type AudioMeta } from "./audio-tool-shared";

const TOOL = getTool("aud-transcript")!;
const ACCEPT = "audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/ogg,audio/flac,.mp3,.wav,.m4a,.ogg,.flac";
const AUDIO_EXT = /\.(mp3|wav|m4a|ogg|flac)$/i;

export function TranscriptWorkspace() {
  const pricing = useToolPricing("audioTranscript", 30);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "aud-transcript" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<AudioMeta | null>(null);
  const [language, setLanguage] = useState("zh-TW");
  const [error, setError] = useState("");
  const [segments, setSegments] = useState<SubtitleSegment[] | null>(null);
  const [showTimestamps, setShowTimestamps] = useState(false);
  // 兩種顯示各留一份草稿，切換時間戳不會覆蓋已修改的文字。
  const [plainDraft, setPlainDraft] = useState("");
  const [timestampDraft, setTimestampDraft] = useState("");

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  function applyResult(segs: SubtitleSegment[]) {
    setSegments(segs);
    setPlainDraft(formatTranscript(segs, { timestamps: false }));
    setTimestampDraft(formatTranscript(segs, { timestamps: true }));
  }

  // 背景辨識完成後換頁回來：從背景工作還原逐字稿（render 期間調整
  // state，同一筆工作只還原一次，不覆蓋使用者之後的修改）。
  const [restoredKey, setRestoredKey] = useState<string | null>(null);
  if (
    runnerJob &&
    runnerJob.toolId === "aud-transcript" &&
    runnerJob.status === "completed" &&
    runnerJob.data &&
    restoredKey !== runnerJob.key
  ) {
    setRestoredKey(runnerJob.key);
    const data = runnerJob.data as { segments?: SubtitleSegment[] };
    if (data.segments && data.segments.length) applyResult(data.segments);
  }

  const tooLong = meta !== null && Number.isFinite(meta.duration) && meta.duration > TRANSCRIPT_MAX_SECONDS;

  async function onFile(f: File) {
    setError("");
    setSegments(null);
    if (!AUDIO_EXT.test(f.name)) {
      setError("請選擇 MP3、WAV、M4A、OGG 或 FLAC 音檔，沒有扣點");
      return;
    }
    try {
      const m = await loadAudioMeta(f);
      setFile(f);
      setMeta(m);
      try {
        assertTranscriptAllowed(m.duration);
      } catch (e) {
        setError(e instanceof Error ? e.message : "音檔太長，沒有扣點");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "音檔讀取失敗");
    }
  }

  function onRun() {
    if (!file || !meta || tooLong) return;
    setError("");
    setSegments(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { language, duration: Math.round(meta.duration) },
      render: async (report) => {
        const segs = await transcribeVideo(file, { model: "base", language, mediaLabel: "音檔" }, report);
        const text = formatTranscript(segs, { timestamps: false });
        if (!text.trim()) {
          throw new Error("沒有辨識出語音：請確認音檔音量與說話內容，或改選正確的語言後重試，沒有扣點");
        }
        return {
          outs: [{ name: `${file.name.replace(/\.[^.]+$/, "")}_transcript.txt`, blob: new Blob([text], { type: "text/plain;charset=utf-8" }) }],
          data: { segments: segs },
        };
      },
      onDone: (result) => {
        const segs = (result.data as { segments: SubtitleSegment[] }).segments;
        applyResult(segs);
      },
      onError: setError,
    });
  }

  const draft = showTimestamps ? timestampDraft : plainDraft;
  const base = file ? file.name.replace(/\.[^.]+$/, "") : "transcript";

  function downloadTxt() {
    downloadBlob(new Blob([draft], { type: "text/plain;charset=utf-8" }), `${base}_transcript.txt`);
  }
  function downloadSrt() {
    if (!segments) return;
    const edited = applyEditedTranscript(segments, draft);
    downloadBlob(new Blob([toSRT(edited)], { type: "text/plain;charset=utf-8" }), `${base}_transcript.srt`);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <Captions className="h-6 w-6" />
        </span>
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-black text-[#0F172A]">
            音檔轉逐字稿
            <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-black text-violet-700">
              <Sparkles className="h-3 w-3" />
              AI
            </span>
          </h2>
          <p className="text-sm text-[#475569]">
            把錄音、會議、訪談音檔轉成可以編輯的逐字稿。由 AI 辨識，準確度視音質而定，
            使用前請檢查修正。支援 30 分鐘以內的音檔，檔案在你的瀏覽器端處理，不上傳。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="音檔轉逐字稿" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳音檔" hint="MP3、WAV、M4A、OGG、FLAC，30 分鐘以內；檔案只在你的瀏覽器處理" accept={ACCEPT} onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AudioMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setSegments(null); setError(""); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一段音檔
            </button>
          </div>
          <AudioPlayer src={meta.url} label="原始音檔試聽" testId="original-audio" />
          <div>
            <label htmlFor="transcript-language" className={labelCls}>說話語言</label>
            <select
              id="transcript-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={`${inputCls} mt-2`}
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>{l.label}</option>
              ))}
            </select>
            <p className="mt-2 text-xs font-medium text-[#475569]">
              請選音檔說話的語言；選錯語言辨識會大幅失真（不支援自動偵測）。
              {language === "zh-TW" ? "繁體中文為辨識後轉換，極少數字可能轉換不準。" : ""}
            </p>
          </div>
          <p className="text-xs font-medium text-[#475569]">
            辨識在瀏覽器裡進行，音檔越長等越久（這段約 {formatDuration(meta.duration)}），
            處理中可以離開這個頁面，右下角會顯示進度。第一次使用需要下載辨識資料。
          </p>
          <PriceLine pricing={pricing} unit="段音檔" />
          <RunButton running={running} disabled={tooLong} onClick={onRun}>
            {running ? "AI 辨識中…" : tooLong ? "音檔超過 30 分鐘，無法辨識" : `開始辨識逐字稿（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {segments ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-black text-emerald-700">
              辨識完成，共 {segments.length} 句
            </p>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-[#334155]">
              <input
                type="checkbox"
                checked={showTimestamps}
                onChange={(e) => setShowTimestamps(e.target.checked)}
                className="h-5 w-5 accent-[#0284C7]"
              />
              顯示時間戳
            </label>
          </div>
          <p className="mt-1 text-xs font-medium text-[#475569]">
            逐字稿可以直接修改；由 AI 辨識，準確度視音質而定，使用前請檢查修正。
          </p>
          <textarea
            aria-label="逐字稿內容（可編輯）"
            data-testid="transcript-text"
            value={draft}
            onChange={(e) => (showTimestamps ? setTimestampDraft(e.target.value) : setPlainDraft(e.target.value))}
            rows={12}
            className="mt-3 w-full max-w-full rounded-2xl border-2 border-[#E2E8F0] bg-white p-4 text-sm leading-relaxed text-[#0F172A] outline-none focus:border-[#0284C7]"
          />
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={downloadTxt}
              className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
            >
              <Download className="h-4 w-4" />
              下載逐字稿 TXT
            </button>
            <button
              type="button"
              onClick={downloadSrt}
              className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border-2 border-emerald-600 bg-white px-5 py-3 text-sm font-black text-emerald-700 transition hover:bg-emerald-50"
            >
              <Download className="h-4 w-4" />
              下載 SRT 字幕檔
            </button>
          </div>
          <p className="mt-2 text-xs font-medium text-[#475569]">
            SRT 使用辨識的時間軸；你在上方改過的文字會逐行套用到 SRT（行數不變時）。
          </p>
        </div>
      ) : null}
    </div>
  );
}
