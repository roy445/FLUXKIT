// 影片倒放工作區（專用）：上傳影片 → 先明講 3 分鐘上限（超過直接擋下、
// 不扣點）→ 本機分段倒放成功才扣點。全部瀏覽器端處理，不使用 AI。
"use client";
import { useEffect, useState } from "react";
import { Rewind } from "lucide-react";
import { getTool } from "@/lib/tools";
import { REVERSE_MAX_SECONDS } from "@/lib/video-tools";
import { reverseVideo } from "@/lib/engine/video-tools";
import {
  useToolPricing,
  useChargedRunner,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
} from "./image-tool-shared";
import { loadVideoMeta, formatDuration, VideoMetaLine, VideoResultPanel, type VideoMeta } from "./video-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("vid-reverse")!;

export function VideoReverseWorkspace() {
  const pricing = useToolPricing("videoReverse", 20);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "vid-reverse" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  const tooLong = meta !== null && Number.isFinite(meta.duration) && meta.duration > REVERSE_MAX_SECONDS;

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const m = await loadVideoMeta(f);
      setFile(f);
      setMeta(m);
      if (m.duration > REVERSE_MAX_SECONDS) {
        setError(
          `這支影片約 ${formatDuration(m.duration)}，超過倒放支援的 3 分鐘上限。請先用「影片剪輯 / 分割」剪短再倒放，沒有扣點。`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  function onRun() {
    if (!file || !meta || tooLong) return;
    setError("");
    setOut(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { duration: Math.round(meta.duration), width: meta.width, height: meta.height },
      render: async (report) => {
        const result = await reverseVideo(file, meta, report);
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
          <Rewind className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">影片倒放</h2>
          <p className="text-sm text-[#475569]">
            整支影片倒著播，聲音也會一起倒放。支援 3 分鐘以內的影片，全部在你的瀏覽器處理，不使用 AI。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="影片倒放" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳影片" hint="MP4、MOV、WebM，3 分鐘以內；檔案只在你的瀏覽器處理" accept="video/*" onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <VideoMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setOut(null); setError(""); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一支影片
            </button>
          </div>
          <video src={meta.url} controls playsInline className="mx-auto block max-h-[420px] w-auto max-w-full rounded-3xl border-2 border-[#E2E8F0] bg-black" />
          <p className="text-xs font-medium text-[#475569]">
            倒放要在瀏覽器裡逐段重編碼，影片越長等越久，處理中可以離開這個頁面，右下角會顯示進度。
          </p>
          <PriceLine pricing={pricing} unit="支影片" />
          <RunButton running={running} disabled={tooLong} onClick={onRun}>
            {running ? "倒放處理中…" : tooLong ? "影片超過 3 分鐘，無法倒放" : `開始倒放（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <VideoResultPanel title="倒放完成" out={out} note="畫面與聲音都已倒放，輸出為 MP4。" /> : null}
    </div>
  );
}
