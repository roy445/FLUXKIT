// 影片畫面穩定工作區（專用）：上傳影片 → 選強度（輕微/標準/強力）→
// 本機 deshake 穩定成功才扣點。傳統演算法，不是 AI；誠實明講
// 會裁掉一圈邊緣、大幅移動修不回來。
"use client";
import { useEffect, useState } from "react";
import { Waves } from "lucide-react";
import { getTool } from "@/lib/tools";
import { STABILIZE_PRESETS, stabilizePreset, type StabilizeStrength } from "@/lib/video-tools";
import { stabilizeVideo } from "@/lib/engine/video-tools";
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
import { loadVideoMeta, VideoMetaLine, VideoResultPanel, type VideoMeta } from "./video-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("vid-stabilize")!;

export function StabilizeWorkspace() {
  const pricing = useToolPricing("videoStabilize", 25);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "vid-stabilize" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [strength, setStrength] = useState<StabilizeStrength>("standard");
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  const preset = stabilizePreset(strength);
  const cropPct = Math.round((1 - preset.cropRatio) * 100);

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const m = await loadVideoMeta(f);
      setFile(f);
      setMeta(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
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
      params: { strength, width: meta.width, height: meta.height },
      render: async (report) => {
        const result = await stabilizeVideo(file, strength, meta.width, meta.height, report);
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
          <Waves className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">影片畫面穩定</h2>
          <p className="text-sm text-[#475569]">
            修正手持拍攝的小幅晃動，聲音原樣保留。這是傳統演算法穩定，不是 AI：適合小幅手震，大幅移動或快速搖鏡沒辦法完全修好。全部在你的瀏覽器處理。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="影片畫面穩定" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳影片" hint="MP4、MOV、WebM；檔案只在你的瀏覽器處理" accept="video/*" onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <VideoMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setOut(null); setError(""); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一支影片
            </button>
          </div>
          <video src={meta.url} controls playsInline className="mx-auto block max-h-[420px] w-auto max-w-full rounded-3xl border-2 border-[#E2E8F0] bg-black" />

          <div className="space-y-2">
            <p className={labelCls}>穩定強度</p>
            <ChipGroup
              options={STABILIZE_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              value={strength}
              onChange={setStrength}
            />
            <p className="text-xs font-medium text-[#475569]">
              {preset.hint}。穩定後會裁掉約 {cropPct}% 邊緣再放大回 {meta.width}×{meta.height}，藏住畫面移動時露出的邊，所以輸出畫面會比原片稍微放大一點。
            </p>
          </div>

          <p className="text-xs font-medium text-[#475569]">
            穩定要在瀏覽器裡逐格分析重編碼，影片越長等越久，處理中可以離開這個頁面，右下角會顯示進度。
          </p>
          <PriceLine pricing={pricing} unit="支影片" />
          <RunButton running={running} onClick={onRun}>
            {running ? "穩定處理中…" : `開始穩定（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <VideoResultPanel title="穩定完成" out={out} note="輸出為 MP4，聲音原樣保留；畫面已裁掉一圈邊緣再放大回原尺寸。" /> : null}
    </div>
  );
}
