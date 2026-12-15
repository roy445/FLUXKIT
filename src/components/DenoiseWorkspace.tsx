// 音訊降噪工作區（專用）：上傳音檔 → 選強度 → 本機降噪成功才扣點。
// 傳統演算法降噪（不是 AI），處理前後都能試聽比較。
"use client";
import { useEffect, useState } from "react";
import { AudioLines } from "lucide-react";
import { getTool } from "@/lib/tools";
import { DENOISE_STRENGTHS, type DenoiseStrength } from "@/lib/audio-tools";
import { denoiseAudio } from "@/lib/engine/audio";
import {
  useToolPricing,
  useChargedRunner,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  labelCls,
} from "./image-tool-shared";
import { loadAudioMeta, AudioMetaLine, AudioPlayer, AudioResultPanel, type AudioMeta } from "./audio-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("aud-denoise")!;

export function DenoiseWorkspace() {
  const pricing = useToolPricing("audioDenoise", 15);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "aud-denoise" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<AudioMeta | null>(null);
  const [strength, setStrength] = useState<DenoiseStrength>("medium");
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const m = await loadAudioMeta(f);
      setFile(f);
      setMeta(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "音檔讀取失敗");
    }
  }

  function onRun() {
    if (!file || !meta) return;
    setError("");
    setOut(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { strength, duration: Math.round(meta.duration) },
      render: async (report) => {
        const result = await denoiseAudio(file, strength, report);
        return { outs: [result] };
      },
      onDone: (result) => setOut(result.outs[0]),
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
          <h2 className="text-lg font-black text-[#0F172A]">音訊降噪</h2>
          <p className="text-sm text-[#475569]">
            降低錄音裡的背景噪音（風扇聲、電流聲、環境雜音）。這是傳統演算法降噪，不是
            AI：強度越高噪音壓得越低，但人聲也可能變得比較悶。全部在你的瀏覽器處理。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="音訊降噪" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳音檔" hint="MP3、WAV、M4A、OGG、FLAC；檔案只在你的瀏覽器處理" accept="audio/*" onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AudioMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setOut(null); setError(""); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一段音檔
            </button>
          </div>
          <AudioPlayer src={meta.url} label="原始音檔試聽" testId="original-audio" />
          <div>
            <span className={labelCls}>降噪強度</span>
            <div className="mt-2">
              <ChipGroup options={DENOISE_STRENGTHS.map((s) => ({ value: s.value, label: s.label }))} value={strength} onChange={setStrength} />
            </div>
            <p className="mt-2 text-xs font-medium text-[#475569]">
              輕度幾乎不動人聲；強度壓噪最明顯，人聲可能變悶。輸出為 MP3。
            </p>
          </div>
          <PriceLine pricing={pricing} unit="段音檔" />
          <RunButton running={running} onClick={onRun}>
            {running ? "降噪處理中…" : `開始降噪（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <AudioResultPanel title="降噪完成" out={out} note="和上方原始音檔對照試聽，確認噪音有降低再下載。輸出為 MP3。" /> : null}
    </div>
  );
}
