// 影片抽幀打包工作區（專用）：上傳影片 → 選抽法（每隔幾秒 / 均勻
// 指定張數）→ 即時算張數，超過 300 張上限先擋下、不建立任務不扣點 →
// 本機抽 JPG 打包 ZIP 成功才扣點 → 縮圖格預覽 + 下載。不使用 AI。
"use client";
import { useEffect, useMemo, useState } from "react";
import { Images, Download, CheckCircle2 } from "lucide-react";
import { getTool } from "@/lib/tools";
import { FRAME_INTERVALS, FRAMES_MAX_COUNT, planFrames, type FrameMode } from "@/lib/video-tools";
import { extractFrames } from "@/lib/engine/video-tools";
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
  labelCls,
  inputCls,
} from "./image-tool-shared";
import { loadVideoMeta, VideoMetaLine, type VideoMeta } from "./video-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("vid-frames")!;

interface FramesResult {
  zip: OutFile;
  frames: { name: string; url: string }[];
}

export function FramesWorkspace() {
  const pricing = useToolPricing("videoFrames", 15);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "vid-frames" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [mode, setMode] = useState<FrameMode>("interval");
  const [interval, setIntervalSec] = useState("1");
  const [count, setCount] = useState(20);
  const [error, setError] = useState("");
  const [result, setResult] = useState<FramesResult | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);
  useEffect(() => () => { result?.frames.forEach((f) => URL.revokeObjectURL(f.url)); }, [result]);

  const plan = useMemo(() => {
    if (!meta) return null;
    try {
      return { plan: planFrames(meta.duration, mode, mode === "interval" ? Number(interval) : count), error: "" };
    } catch (e) {
      return { plan: null, error: e instanceof Error ? e.message : "抽幀設定無效" };
    }
  }, [meta, mode, interval, count]);

  const overCap = plan?.plan !== null && plan?.plan !== undefined && plan.plan.count > FRAMES_MAX_COUNT;
  const blocked = !plan?.plan || overCap;

  async function onFile(f: File) {
    setError("");
    setResult(null);
    try {
      const m = await loadVideoMeta(f);
      setFile(f);
      setMeta(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  function onRun() {
    if (!file || !meta || blocked) return;
    setError("");
    setResult(null);
    const value = mode === "interval" ? Number(interval) : count;
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { mode, value, plannedCount: plan?.plan?.count ?? 0 },
      render: async (report) => {
        const extracted = await extractFrames(file, meta.duration, mode, value, report);
        return {
          outs: [extracted.zip],
          data: extracted.frames.map((f) => ({ name: f.name, url: URL.createObjectURL(f.blob) })),
        };
      },
      onDone: (jobResult) => {
        setResult({
          zip: jobResult.outs[0],
          frames: (jobResult.data as { name: string; url: string }[]) ?? [],
        });
      },
      onError: setError,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <Images className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">影片抽幀打包</h2>
          <p className="text-sm text-[#475569]">
            把影片抽成一張張 JPG，打包成 ZIP 下載，適合做分鏡、素材或逐格檢查。一次最多 {FRAMES_MAX_COUNT} 張，全部在你的瀏覽器處理，不使用 AI。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="影片抽幀打包" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳影片" hint="MP4、MOV、WebM；檔案只在你的瀏覽器處理" accept="video/*" onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <VideoMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setResult(null); setError(""); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一支影片
            </button>
          </div>
          <video src={meta.url} controls playsInline className="mx-auto block max-h-[360px] w-auto max-w-full rounded-3xl border-2 border-[#E2E8F0] bg-black" />

          <div className="space-y-2">
            <p className={labelCls}>抽幀方式</p>
            <ChipGroup
              options={[
                { value: "interval" as const, label: "每隔幾秒抽一張" },
                { value: "count" as const, label: "均勻抽指定張數" },
              ]}
              value={mode}
              onChange={setMode}
            />
          </div>

          {mode === "interval" ? (
            <div className="space-y-2">
              <p className={labelCls}>間隔</p>
              <ChipGroup
                options={FRAME_INTERVALS.map((s) => ({ value: String(s), label: `每 ${s} 秒` }))}
                value={interval}
                onChange={setIntervalSec}
              />
            </div>
          ) : (
            <label className="block max-w-xs">
              <span className={labelCls}>總張數（1–{FRAMES_MAX_COUNT} 張，均勻分布在整支影片）</span>
              <input
                type="number"
                min={1}
                max={FRAMES_MAX_COUNT}
                value={count}
                onChange={(e) => setCount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                className={`${inputCls} mt-2`}
              />
            </label>
          )}

          {plan?.error ? <ErrorBox message={plan.error} /> : null}
          {plan?.plan ? (
            overCap ? (
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800">
                這樣會抽出約 {plan.plan.count} 張，超過一次最多 {FRAMES_MAX_COUNT} 張的上限。請把間隔拉大或張數改小再試，沒有扣點。
              </div>
            ) : (
              <p className="text-xs font-medium text-[#475569]" data-testid="frames-plan">
                預計抽出 {plan.plan.count} 張 JPG（上限 {FRAMES_MAX_COUNT} 張），打包成一個 ZIP。
              </p>
            )
          ) : null}

          <PriceLine pricing={pricing} unit="次抽幀" />
          <RunButton running={running} disabled={blocked} onClick={onRun}>
            {running
              ? "抽幀處理中…"
              : overCap
                ? `超過 ${FRAMES_MAX_COUNT} 張上限，無法抽幀`
                : `開始抽幀（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {result ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            抽幀完成，共 {result.frames.length} 張
          </div>
          <p className="mt-1 text-xs font-medium text-[#475569]">下面是抽出的畫面預覽，ZIP 裡是同一批 JPG 原圖。</p>
          <div className="mt-4 grid max-h-[480px] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4" data-testid="frames-grid">
            {result.frames.map((f) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={f.name} src={f.url} alt={f.name} loading="lazy" className="w-full rounded-xl border border-[#E2E8F0] bg-black" />
            ))}
          </div>
          <button
            type="button"
            onClick={() => downloadBlob(result.zip.blob, result.zip.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載 {result.zip.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}
