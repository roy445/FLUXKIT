// 變聲工作區（專用）：上傳音檔 → 選效果（花栗鼠／低沉／機器人／自訂音調）
// → 本機變聲成功才扣點。音高位移長度不變，不使用 AI；自訂 0 半音是原聲，
// 直接擋下不收費（不做沒效果的扣點）。
"use client";
import { useEffect, useState } from "react";
import { Mic } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  VOICE_PRESETS,
  VOICE_SEMITONE_MIN,
  VOICE_SEMITONE_MAX,
  type VoicePreset,
} from "@/lib/audio-tools";
import { voiceChangeAudio } from "@/lib/engine/audio";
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

const TOOL = getTool("aud-voice")!;

export function VoiceWorkspace() {
  const pricing = useToolPricing("voiceChange", 10);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "aud-voice" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<AudioMeta | null>(null);
  const [preset, setPreset] = useState<VoicePreset>("chipmunk");
  const [semitones, setSemitones] = useState(7);
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  const isOriginal = preset === "custom" && semitones === 0;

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
    if (!file || !meta || isOriginal) return;
    setError("");
    setOut(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { preset, semitones: preset === "custom" ? semitones : undefined, duration: Math.round(meta.duration) },
      render: async (report) => {
        const result = await voiceChangeAudio(file, preset, semitones, report);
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
          <Mic className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">變聲</h2>
          <p className="text-sm text-[#475569]">
            把聲音變成花栗鼠、低沉或機器人電子音，也可以自訂音調。變聲後長度不變，
            全部在你的瀏覽器處理，不使用 AI。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="變聲" /> : null}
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
            <span className={labelCls}>變聲效果</span>
            <div className="mt-2">
              <ChipGroup options={VOICE_PRESETS.map((p) => ({ value: p.value, label: p.label }))} value={preset} onChange={setPreset} />
            </div>
            {preset === "robot" ? (
              <p className="mt-2 text-xs font-medium text-[#475569]">機器人是電子音效，聲音會明顯變成電子音。</p>
            ) : null}
          </div>
          {preset === "custom" ? (
            <div>
              <label htmlFor="voice-semitones" className={labelCls}>
                音調：{semitones > 0 ? `+${semitones}` : semitones} 半音
                {semitones > 0 ? "（變高）" : semitones < 0 ? "（變低）" : "（原聲）"}
              </label>
              <input
                id="voice-semitones"
                type="range"
                min={VOICE_SEMITONE_MIN}
                max={VOICE_SEMITONE_MAX}
                step={1}
                value={semitones}
                onChange={(e) => setSemitones(Number(e.target.value))}
                className="mt-2 w-full max-w-full accent-[#0284C7]"
              />
              <div className="flex justify-between text-[11px] font-medium text-[#64748B]">
                <span>-12（很低）</span>
                <span>0（原聲）</span>
                <span>+12（很高）</span>
              </div>
              {isOriginal ? (
                <p className="mt-2 text-xs font-bold text-amber-700">
                  0 半音是原聲、沒有變聲效果，請把音調往上或往下調整（不會扣點）。
                </p>
              ) : null}
            </div>
          ) : null}
          <PriceLine pricing={pricing} unit="段音檔" />
          <RunButton running={running} disabled={isOriginal} onClick={onRun}>
            {running ? "變聲處理中…" : isOriginal ? "先調整音調（0 半音是原聲）" : `開始變聲（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <AudioResultPanel title="變聲完成" out={out} note="先試聽確認效果，輸出為 MP3，長度與原音檔相同。" /> : null}
    </div>
  );
}
