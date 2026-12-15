// 響度正規化工作區（專用，批次 9）：上傳音檔或影片 → 選目標響度
// （YouTube/Podcast -14 LUFS、廣播 -23 LUFS、自訂 -30 到 -8）→
// 本機兩段式量測+調整成功才扣點。傳統演算法，不是 AI；
// 處理前/後顯示實測響度，影片保留畫面只調整音軌。
"use client";
import { useEffect, useState } from "react";
import { AudioLines, Download, CheckCircle2 } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  LOUDNORM_PRESETS,
  LOUDNORM_TARGET_MIN,
  LOUDNORM_TARGET_MAX,
  type LoudnormPreset,
} from "@/lib/audio-tools";
import { loudnormMedia, type LoudnormResult } from "@/lib/engine/audio";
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
import { loadAudioMeta, formatDuration, type AudioMeta } from "./audio-tool-shared";

const TOOL = getTool("aud-loudnorm")!;

function fmtLufs(v: number): string {
  return `${v.toFixed(1)} LUFS`;
}

export function LoudnormWorkspace() {
  const pricing = useToolPricing("audioLoudnorm", 10);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "aud-loudnorm" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<AudioMeta | null>(null);
  const [isVideo, setIsVideo] = useState(false);
  const [preset, setPreset] = useState<LoudnormPreset>("youtube");
  const [customTarget, setCustomTarget] = useState(-16);
  const [error, setError] = useState("");
  const [result, setResult] = useState<LoudnormResult | null>(null);
  const [resultUrl, setResultUrl] = useState("");

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl); }, [resultUrl]);

  const target =
    preset === "custom"
      ? customTarget
      : (LOUDNORM_PRESETS.find((p) => p.value === preset)?.target ?? -14);

  async function onFile(f: File) {
    setError("");
    setResult(null);
    try {
      // 影片用 <video> 讀時長（沒有音軌的影片 <audio> 會直接失敗，
      // 但仍要讓使用者按開始、由引擎探測後明講「沒有音軌」）；
      // 是否真的有音軌由引擎探測，沒有音軌會擋下、不扣點。
      const m = f.type.startsWith("video/")
        ? await new Promise<AudioMeta>((resolve, reject) => {
            const url = URL.createObjectURL(f);
            const v = document.createElement("video");
            v.preload = "metadata";
            v.onloadedmetadata = () => resolve({ url, duration: v.duration });
            v.onerror = () => { URL.revokeObjectURL(url); reject(new Error("無法讀取")); };
            v.src = url;
          })
        : await loadAudioMeta(f);
      setFile(f);
      setMeta(m);
      setIsVideo(f.type.startsWith("video/"));
    } catch {
      setFile(null);
      setMeta(null);
      setError(`「${f.name}」無法讀取，請換一個 MP3、WAV、M4A、OGG 音檔或 MP4、MOV、WEBM 影片再試（沒有扣點）`);
    }
  }

  function onRun() {
    if (!file || !meta) return;
    if (preset === "custom" && (customTarget < LOUDNORM_TARGET_MIN || customTarget > LOUDNORM_TARGET_MAX)) {
      setError(`自訂目標要在 ${LOUDNORM_TARGET_MIN} 到 ${LOUDNORM_TARGET_MAX} LUFS 之間，請重新調整（沒有扣點）`);
      return;
    }
    setError("");
    setResult(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { preset, target, duration: Math.round(meta.duration) },
      render: async (report) => {
        const r = await loudnormMedia(file, target, report);
        return { outs: [r.out], data: r };
      },
      onDone: (res) => {
        const r = res.data as LoudnormResult;
        setResult(r);
        setResultUrl(URL.createObjectURL(r.out.blob));
      },
      onError: setError,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <AudioLines className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">響度正規化</h2>
          <p className="text-sm text-[#475569]">
            把音檔或影片的音量調整到標準響度，先量測整段響度再調整，
            處理前後的實測響度都會顯示，結果會接近目標值。
            影片會保留畫面、只調整音軌。這是傳統演算法，不是 AI；
            全部在你的瀏覽器處理，檔案不上傳。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="響度正規化" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox
          label="上傳音檔或影片"
          hint="MP3、WAV、M4A、OGG、FLAC 或 MP4、MOV、WEBM；檔案只在你的瀏覽器處理"
          accept="audio/*,video/*"
          onFile={onFile}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-all text-xs font-medium text-[#475569]">
              {file.name} · {formatDuration(meta.duration)}{isVideo ? " · 影片（保留畫面）" : ""}
            </p>
            <button
              type="button"
              onClick={() => { setFile(null); setMeta(null); setResult(null); setError(""); }}
              className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]"
            >
              換一個檔案
            </button>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-black text-[#0F172A]">原始檔案{isVideo ? "預覽" : "試聽"}</p>
            {isVideo ? (
              <video src={meta.url} controls preload="metadata" data-testid="original-media" className="mt-1.5 max-h-72 w-full max-w-full rounded-2xl bg-black" />
            ) : (
              <audio src={meta.url} controls preload="metadata" data-testid="original-media" className="mt-1.5 w-full max-w-full" />
            )}
          </div>
          <div>
            <span className={labelCls}>目標響度</span>
            <div className="mt-2">
              <ChipGroup
                options={LOUDNORM_PRESETS.map((p) => ({ value: p.value, label: p.label }))}
                value={preset}
                onChange={setPreset}
              />
            </div>
            <p className="mt-2 text-xs font-medium text-[#475569]">
              LUFS 數字越接近 0 越大聲。YouTube、Spotify、Podcast 平台大多把音量統一在 -14 LUFS 左右；
              廣播電視標準是 -23 LUFS，聽起來會明顯比較小聲。
            </p>
            {preset === "custom" ? (
              <div className="mt-3 max-w-xs">
                <label className={labelCls} htmlFor="loudnorm-custom">
                  自訂目標（{LOUDNORM_TARGET_MIN} 到 {LOUDNORM_TARGET_MAX} LUFS）
                </label>
                <input
                  id="loudnorm-custom"
                  data-testid="loudnorm-custom"
                  type="number"
                  min={LOUDNORM_TARGET_MIN}
                  max={LOUDNORM_TARGET_MAX}
                  step={0.5}
                  value={customTarget}
                  onChange={(e) => setCustomTarget(Number(e.target.value))}
                  className={`${inputCls} mt-2`}
                />
              </div>
            ) : null}
          </div>
          <PriceLine pricing={pricing} unit="段音檔／影片" />
          <RunButton running={running} onClick={onRun}>
            {running ? "量測與正規化處理中…" : `開始正規化到 ${target} LUFS（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {result ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            正規化完成
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center" data-testid="loudnorm-measured">
            <div className="rounded-2xl bg-white p-3">
              <dt className="text-xs font-bold text-[#64748B]">處理前（實測）</dt>
              <dd className="mt-1 text-base font-black text-[#0F172A]">{fmtLufs(result.before.inputI)}</dd>
            </div>
            <div className="rounded-2xl bg-white p-3">
              <dt className="text-xs font-bold text-[#64748B]">目標</dt>
              <dd className="mt-1 text-base font-black text-[#0F172A]">{fmtLufs(result.target)}</dd>
            </div>
            <div className="rounded-2xl bg-white p-3">
              <dt className="text-xs font-bold text-[#64748B]">處理後（實測）</dt>
              <dd className="mt-1 text-base font-black text-emerald-700">{fmtLufs(result.after.inputI)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs font-medium text-[#475569]">
            處理後響度為重新量測的真實數值，會接近目標值（不保證分毫不差）。
            {result.isVideo ? "畫面保留原樣，只調整了音軌，輸出 MP4。" : "輸出為 MP3。"}
          </p>
          <div className="mt-4 min-w-0">
            <p className="text-xs font-black text-[#0F172A]">處理後{result.isVideo ? "預覽" : "試聽"}</p>
            {result.isVideo ? (
              <video src={resultUrl} controls preload="metadata" data-testid="result-media" className="mt-1.5 max-h-72 w-full max-w-full rounded-2xl bg-black" />
            ) : (
              <audio src={resultUrl} controls preload="metadata" data-testid="result-media" className="mt-1.5 w-full max-w-full" />
            )}
          </div>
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
