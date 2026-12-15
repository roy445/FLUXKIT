// AI 圖片批次 5（2026-12-15）三個客製化工作區的共用底層：
// 上傳狀態、JobRunner 背景任務 + 成功才扣點的 AI 呼叫流程、
// 前後比對結果卡。每個工具的介面與流程各自客製，這裡只放真的共用的部分。
// 價格由 /admin/ai-usage 管理，經 /api/features/public 顯示，
// 伺服器端 /api/ai/run 強制計價、失敗原子退款。
"use client";
import { useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, RotateCcw } from "lucide-react";
import { getTool } from "@/lib/tools";
import { downloadBlob } from "@/lib/download";
import type { OutFile } from "@/lib/engine";
import { useJobRunner } from "./JobRunner";
import { BeforeAfter } from "./BeforeAfter";
import { useToolPricing, loadImageFile, type ToolPricing } from "./image-tool-shared";

export interface AiImageJob {
  pricing: ToolPricing;
  running: boolean;
  runningMsg: string;
  error: string;
  setError: (e: string) => void;
  result: OutFile | null;
  /**
   * 啟動一次 AI 生成：execute 在背景任務裡跑（換頁不中斷），
   * 成功才扣點（伺服器端 /api/ai/run 處理），失敗顯示白話錯誤。
   * execute 回傳成品與實際扣點。
   */
  run: (
    inputName: string,
    execute: (report: (pct: number, msg: string) => void) => Promise<{ out: OutFile; charged: number }>,
  ) => boolean;
  resetResult: () => void;
}

export function useAiImageJob(toolId: string, publicKey: string): AiImageJob {
  const tool = getTool(toolId)!;
  const pricing = useToolPricing(publicKey, tool.ai?.cost ?? 50);
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === toolId ? runnerJob : null;
  const [error, setError] = useState("");
  const [result, setResult] = useState<OutFile | null>(null);

  function run(
    inputName: string,
    execute: (report: (pct: number, msg: string) => void) => Promise<{ out: OutFile; charged: number }>,
  ): boolean {
    if (!pricing.me) {
      setError(`請先登入帳號再使用${tool.name}`);
      return false;
    }
    if (pricing.disabled) {
      setError(`${tool.name}功能目前暫停開放，請稍後再試`);
      return false;
    }
    if (pricing.me.balance < pricing.cost) {
      setError(`點數不足：需要 ${pricing.cost} 點，目前餘額 ${pricing.me.balance} 點`);
      return false;
    }
    if (runnerJob?.status === "running") {
      setError("已有任務進行中，請等它完成再開始新的工作");
      return false;
    }
    setError("");
    setResult(null);
    let charged = pricing.cost;
    const promise = startJob({
      toolId,
      toolName: tool.name,
      returnUrl: window.location.pathname,
      inputNames: [inputName],
      execute: async (report) => {
        const { out, charged: actual } = await execute(report);
        charged = actual;
        report(100, "完成");
        return { outs: [out] };
      },
    });
    if (!promise) {
      setError("已有任務進行中，請等它完成再開始新的工作");
      return false;
    }
    promise
      .then(({ outs }) => {
        pricing.setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
        setResult(outs[0] ?? null);
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : `${tool.name}失敗，點數已退回`);
      });
    return true;
  }

  return {
    pricing,
    running: myJob?.status === "running",
    runningMsg: myJob?.msg ?? "",
    error,
    setError,
    result,
    run,
    resetResult: () => {
      setResult(null);
      dismissJob();
    },
  };
}

export interface UploadedPhoto {
  file: File | null;
  img: HTMLImageElement | null;
  originalUrl: string | null;
  onFile: (f: File) => Promise<boolean>;
  clear: () => void;
}

/** 上傳照片狀態：檔案大小依方案上限、原圖 object URL 供前後比對。 */
export function useUploadedPhoto(
  pricing: ToolPricing,
  setError: (e: string) => void,
  onLoaded?: (img: HTMLImageElement) => void,
): UploadedPhoto {
  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  async function onFile(f: File): Promise<boolean> {
    const maxMb = pricing.me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return false;
    }
    try {
      const { img: loaded, url } = await loadImageFile(f);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      setFile(f);
      setImg(loaded);
      setOriginalUrl(url);
      setError("");
      onLoaded?.(loaded);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "圖片無法讀取");
      return false;
    }
  }

  function clear() {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setFile(null);
    setImg(null);
    setOriginalUrl(null);
  }

  return { file, img, originalUrl, onFile, clear };
}

/** 把圖片畫到指定尺寸畫布並讀回像素（合成用）。 */
export function imagePixels(
  source: CanvasImageSource,
  w: number,
  h: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; data: ImageData } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("無法建立畫布，請換一張較小的照片");
  ctx.drawImage(source, 0, 0, w, h);
  return { canvas, ctx, data: ctx.getImageData(0, 0, w, h) };
}

/** 等比縮放尺寸：長邊不超過 maxEdge。 */
export function fitWithin(w: number, h: number, maxEdge: number): { w: number; h: number; scaled: boolean } {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return {
    w: Math.max(1, Math.round(w * scale)),
    h: Math.max(1, Math.round(h * scale)),
    scaled: scale < 1,
  };
}

/** 載入 AI 回傳的 base64 圖片。 */
export async function loadAiImage(base64: string, mime: string): Promise<HTMLImageElement> {
  const { base64ToBlob } = await import("@/lib/ai-client");
  const url = URL.createObjectURL(base64ToBlob(base64, mime));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("AI 回傳的圖片無法讀取，點數已退回"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 結果卡：前後比對滑桿（以工具 compareBeforeAfter 旗標為唯一依據）+
 * 下載。result-image testid 供 CDP 取像素驗證。
 */
export function AiResultPanel({
  toolId,
  title,
  note,
  out,
  originalUrl,
  afterLabel,
  onAgain,
  againLabel,
}: {
  toolId: string;
  title: string;
  note: string;
  out: OutFile;
  originalUrl: string | null;
  afterLabel: string;
  onAgain?: () => void;
  againLabel?: string;
}) {
  const tool = getTool(toolId)!;
  const url = useMemo(() => URL.createObjectURL(out.blob), [out.blob]);
  return (
    <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
      <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
        <CheckCircle2 className="h-5 w-5" />
        {title}
      </div>
      <p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">{note}</p>
      {originalUrl && tool.compareBeforeAfter === true ? (
        <div className="mt-4">
          <BeforeAfter beforeUrl={originalUrl} afterUrl={url} beforeLabel="原圖" afterLabel={afterLabel} />
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={title}
          className="mx-auto mt-4 max-h-[480px] w-auto max-w-full rounded-2xl border border-[#E2E8F0] bg-white"
        />
      )}
      {/* CDP 像素驗證用的隱藏結果圖（比對滑桿的圖層同樣是它，這裡給穩定 testid） */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" aria-hidden data-testid="result-image" className="hidden" />
      <div className="mt-4 flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => downloadBlob(out.blob, out.name)}
          className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
        >
          <Download className="h-4 w-4" />
          下載 {out.name}
        </button>
        {onAgain && (
          <button
            type="button"
            onClick={onAgain}
            className="flex min-h-11 items-center gap-1.5 rounded-2xl border-2 border-[#E2E8F0] bg-white px-5 py-3 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <RotateCcw className="h-4 w-4" /> {againLabel ?? "再做一張"}
          </button>
        )}
      </div>
    </div>
  );
}

/** AI 工具標題列（名稱 + AI 生成徽章）。 */
export function AiToolHeader({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-black text-[#0F172A]">{title}</h3>
        <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-black text-violet-700">
          AI 生成
        </span>
      </div>
      <p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">{children}</p>
    </>
  );
}
