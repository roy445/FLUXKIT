// 音訊工具批次 3（2026-12-15）四個客製化工作區的共用底層：
// 音檔 metadata 讀取、試聽播放器、結果面板。價格與收費流程沿用
// image-tool-shared（useToolPricing / useChargedRunner）；每個工具的
// 介面與流程各自客製。
"use client";
import { useEffect, useMemo } from "react";
import { Download, CheckCircle2 } from "lucide-react";
import { downloadBlob } from "@/lib/download";
import type { OutFile } from "@/lib/engine";
import { formatDuration } from "./video-tool-shared";

export { formatDuration };

export interface AudioMeta {
  url: string;
  duration: number;
}

/** 讀音檔 metadata（時長），失敗丟白話錯誤。url 由呼叫端負責 revoke。 */
export function loadAudioMeta(file: File): Promise<AudioMeta> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement("audio");
    a.preload = "metadata";
    a.onloadedmetadata = () => resolve({ url, duration: a.duration });
    a.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`「${file.name}」無法讀取，請換一個 MP3、WAV、M4A、OGG 或 FLAC 音檔再試`));
    };
    a.src = url;
  });
}

export function AudioMetaLine({ file, meta }: { file: File; meta: AudioMeta }) {
  return (
    <p className="min-w-0 break-all text-xs font-medium text-[#475569]">
      {file.name} · {formatDuration(meta.duration)}
    </p>
  );
}

/** 試聽播放器（原音／結果共用）；testId 供驗證腳本定位。 */
export function AudioPlayer({ src, label, testId }: { src: string; label: string; testId?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-black text-[#0F172A]">{label}</p>
      <audio src={src} controls preload="metadata" data-testid={testId} className="mt-1.5 w-full max-w-full" />
    </div>
  );
}

export function AudioResultPanel({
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
      <div className="mt-4">
        <AudioPlayer src={url} label="處理後試聽" testId="result-audio" />
      </div>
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
