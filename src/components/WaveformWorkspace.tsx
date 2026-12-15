// 波形圖產生工作區（專用）：上傳音檔 → 瀏覽器解碼算峰值 → Canvas 即時預覽
// （預覽就是匯出的那張圖）→ 匯出 PNG 成功才扣點。不使用 AI。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioWaveform } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  WAVEFORM_SIZES,
  WAVEFORM_COLOURS,
  WAVEFORM_BACKGROUNDS,
  computeWaveformPeaks,
  type WaveformBackground,
} from "@/lib/audio-tools";
import {
  useToolPricing,
  useChargedRunner,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  ResultPanel,
  canvasToBlob,
  labelCls,
} from "./image-tool-shared";
import { loadAudioMeta, AudioMetaLine, AudioPlayer, type AudioMeta } from "./audio-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("aud-waveform")!;
const ACCEPT = "audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/ogg,audio/flac,.mp3,.wav,.m4a,.ogg,.flac";

/** 解碼音檔取各聲道樣本（波形峰值用）；解碼失敗丟白話錯誤、不扣點。 */
async function decodeChannels(file: File): Promise<Float32Array[]> {
  const ctx = new AudioContext();
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const channels: Float32Array[] = [];
    for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
    return channels;
  } catch {
    throw new Error(`「${file.name}」無法讀取，請換一個 MP3、WAV、M4A、OGG 或 FLAC 音檔再試，沒有扣點`);
  } finally {
    await ctx.close().catch(() => {});
  }
}

function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: number[],
  colour: string,
  background: WaveformBackground,
) {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (background !== "transparent") {
    ctx.fillStyle = background === "white" ? "#FFFFFF" : "#000000";
    ctx.fillRect(0, 0, width, height);
  }
  const slot = width / peaks.length;
  const barWidth = Math.max(1, Math.floor(slot * 0.65));
  const mid = height / 2;
  ctx.fillStyle = colour;
  for (let i = 0; i < peaks.length; i++) {
    const h = Math.max(2, peaks[i] * (height - 16));
    const x = Math.round(i * slot + (slot - barWidth) / 2);
    ctx.fillRect(x, Math.round(mid - h / 2), barWidth, Math.round(h));
  }
}

export function WaveformWorkspace() {
  const pricing = useToolPricing("audioWaveform", 8);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "aud-waveform" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<AudioMeta | null>(null);
  const [channels, setChannels] = useState<Float32Array[] | null>(null);
  const [sizeId, setSizeId] = useState("1200x400");
  const [colour, setColour] = useState("#0284C7");
  const [background, setBackground] = useState<WaveformBackground>("transparent");
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const size = WAVEFORM_SIZES.find((s) => s.id === sizeId) ?? WAVEFORM_SIZES[0];
  // 每根波形條約佔 6px（條寬+間距），段數隨輸出寬度調整。
  const peaks = useMemo(
    () => (channels ? computeWaveformPeaks(channels, Math.max(40, Math.floor(size.width / 6))) : null),
    [channels, size.width],
  );

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  // 預覽即匯出：同一張 Canvas，改選項就重畫，匯出直接編碼這張。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks) return;
    drawWaveform(canvas, peaks, colour, background);
  }, [peaks, colour, background, size]);

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const [m, ch] = await Promise.all([loadAudioMeta(f), decodeChannels(f)]);
      setFile(f);
      setMeta(m);
      setChannels(ch);
    } catch (e) {
      setError(e instanceof Error ? e.message : "音檔讀取失敗");
    }
  }

  function onRun() {
    if (!file || !meta || !peaks) return;
    setError("");
    setOut(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { size: sizeId, colour, background, duration: Math.round(meta.duration) },
      render: async (report) => {
        report(40, "製作波形圖中…");
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        drawWaveform(canvas, peaks, colour, background);
        const blob = await canvasToBlob(canvas, "image/png");
        report(100, "完成");
        return { outs: [{ name: `${file.name.replace(/\.[^.]+$/, "")}_waveform_${size.width}x${size.height}.png`, blob }] };
      },
      onDone: (result) => setOut(result.outs[0]),
      onError: setError,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <AudioWaveform className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">波形圖產生</h2>
          <p className="text-sm text-[#475569]">
            把音檔的聲波形狀畫成 PNG，適合 Podcast 封面、社群貼文與影片素材。
            全部在你的瀏覽器處理，不使用 AI。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="波形圖產生" /> : null}
      <ErrorBox message={error} />

      {!file || !meta || !peaks ? (
        <UploadBox label="上傳音檔" hint="MP3、WAV、M4A、OGG、FLAC；檔案只在你的瀏覽器處理" accept={ACCEPT} onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AudioMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setChannels(null); setOut(null); setError(""); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一段音檔
            </button>
          </div>
          <AudioPlayer src={meta.url} label="原始音檔試聽" testId="original-audio" />
          <div>
            <span className={labelCls}>波形圖預覽（{size.width}×{size.height}，匯出就是這張）</span>
            <div
              className="mt-2 overflow-hidden rounded-2xl border-2 border-[#E2E8F0]"
              style={
                background === "transparent"
                  ? {
                      backgroundImage:
                        "repeating-conic-gradient(#E2E8F0 0% 25%, #FFFFFF 0% 50%)",
                      backgroundSize: "20px 20px",
                    }
                  : undefined
              }
            >
              <canvas
                ref={canvasRef}
                width={size.width}
                height={size.height}
                data-testid="waveform-preview"
                className="block h-auto w-full max-w-full"
              />
            </div>
            {background === "transparent" ? (
              <p className="mt-1.5 text-xs font-medium text-[#475569]">棋盤格是透明背景的示意，匯出的 PNG 背景是透明的。</p>
            ) : null}
          </div>
          <div>
            <span className={labelCls}>圖片尺寸</span>
            <div className="mt-2">
              <ChipGroup options={WAVEFORM_SIZES.map((s) => ({ value: s.id, label: s.label }))} value={sizeId} onChange={setSizeId} />
            </div>
          </div>
          <div>
            <span className={labelCls}>波形顏色</span>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {WAVEFORM_COLOURS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-label={`波形顏色 ${c.label}`}
                  title={c.label}
                  onClick={() => setColour(c.value)}
                  className={`h-11 w-11 rounded-full border-2 transition ${colour === c.value ? "border-[#0284C7] ring-2 ring-[#0284C7]/40" : "border-[#E2E8F0] hover:border-[#0284C7]"}`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
              <label className="flex min-h-11 items-center gap-2 rounded-full border-2 border-[#E2E8F0] bg-white px-3 text-sm font-bold text-[#334155]">
                自訂
                <input
                  type="color"
                  aria-label="自訂波形顏色"
                  value={colour}
                  onChange={(e) => setColour(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-[#E2E8F0] bg-white p-0"
                />
              </label>
            </div>
          </div>
          <div>
            <span className={labelCls}>背景</span>
            <div className="mt-2">
              <ChipGroup options={WAVEFORM_BACKGROUNDS.map((b) => ({ value: b.value, label: b.label }))} value={background} onChange={setBackground} />
            </div>
          </div>
          <PriceLine pricing={pricing} unit="次匯出" />
          <RunButton running={running} onClick={onRun}>
            {running ? "匯出中…" : `匯出波形圖 PNG（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <ResultPanel title="波形圖完成" out={out} note={`PNG ${size.width}×${size.height}${background === "transparent" ? "，透明背景" : ""}。`} /> : null}
    </div>
  );
}
