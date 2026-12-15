// 影片工具批次 2（2026-12-15）四個客製化工作區的共用底層：
// 影片 metadata 讀取、結果播放面板。價格與收費流程沿用
// image-tool-shared（useToolPricing / useChargedRunner，名稱是歷史因素，
// 邏輯與圖片無關）；每個工具的介面與流程各自客製。
"use client";
import { useEffect, useMemo } from "react";
import { Download, CheckCircle2 } from "lucide-react";
import { downloadBlob } from "@/lib/download";
import type { OutFile } from "@/lib/engine";

export interface VideoMeta {
  url: string;
  duration: number;
  width: number;
  height: number;
}

/** 讀影片 metadata（時長、解析度），失敗丟白話錯誤。url 由呼叫端負責 revoke。 */
export function loadVideoMeta(file: File): Promise<VideoMeta> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      if (!v.videoWidth || !v.videoHeight) {
        URL.revokeObjectURL(url);
        reject(new Error(`「${file.name}」讀不到畫面尺寸，請換一支 MP4、MOV 或 WebM 影片再試`));
        return;
      }
      resolve({ url, duration: v.duration, width: v.videoWidth, height: v.videoHeight });
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`「${file.name}」無法讀取，請換一支 MP4、MOV 或 WebM 影片再試`));
    };
    v.src = url;
  });
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "未知長度";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

export function VideoMetaLine({ file, meta }: { file: File; meta: VideoMeta }) {
  return (
    <p className="text-xs font-medium text-[#475569]">
      {file.name} · {meta.width}×{meta.height} · {formatDuration(meta.duration)}
    </p>
  );
}

export function VideoResultPanel({
  title,
  out,
  note,
}: {
  title: string;
  out: OutFile;
  note?: string;
}) {
  const url = useMemo(() => URL.createObjectURL(out.blob), [out.blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
      <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
        <CheckCircle2 className="h-5 w-5" />
        {title}
      </div>
      {note ? <p className="mt-1 text-xs font-medium text-[#475569]">{note}</p> : null}
      <video
        src={url}
        controls
        playsInline
        data-testid="result-video"
        className="mx-auto mt-4 max-h-[480px] w-auto max-w-full rounded-2xl border border-[#E2E8F0] bg-black"
      />
      <button
        type="button"
        onClick={() => downloadBlob(out.blob, out.name)}
        className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
      >
        <Download className="h-4 w-4" />
        下載 {out.name}
      </button>
    </div>
  );
}
