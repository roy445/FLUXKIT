// 影片畫面裁切工作區（專用）：上傳影片 → 選比例（9:16 / 1:1 / 4:5 /
// 16:9 / 自由）→ 在預覽畫面上拖曳裁切框（可移動、拉角縮放）→
// 本機 FFmpeg 裁切成功才扣點。全部瀏覽器端處理，不使用 AI。
"use client";
import { useEffect, useRef, useState } from "react";
import { Crop } from "lucide-react";
import { getTool } from "@/lib/tools";
import { CROP_ASPECT_PRESETS, clampCropRect, rectForAspect, type CropRect } from "@/lib/video-tools";
import { cropVideo } from "@/lib/engine/video-tools";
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

const TOOL = getTool("vid-crop")!;

export function VideoCropWorkspace() {
  const pricing = useToolPricing("videoCrop", 20);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "vid-crop" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [aspectId, setAspectId] = useState("9:16");
  const [rect, setRect] = useState<CropRect | null>(null);
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: "move" | "resize"; startX: number; startY: number; orig: CropRect } | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  const preset = CROP_ASPECT_PRESETS.find((p) => p.id === aspectId) ?? CROP_ASPECT_PRESETS[0];

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const m = await loadVideoMeta(f);
      setFile(f);
      setMeta(m);
      const ratio = preset.ratio ?? m.width / m.height;
      setRect(rectForAspect(m.width, m.height, ratio));
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  function onAspect(id: string) {
    setAspectId(id);
    if (!meta) return;
    const p = CROP_ASPECT_PRESETS.find((x) => x.id === id);
    if (p?.ratio) setRect(rectForAspect(meta.width, meta.height, p.ratio));
    // 自由裁切：保留目前的框，讓使用者自己拉
  }

  function pointerDown(e: React.PointerEvent<HTMLElement>) {
    if (!rect) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const mode = e.currentTarget.dataset.mode === "resize" ? "resize" : "move";
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, orig: { ...rect } };
  }

  function pointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag || !meta || !boxRef.current) return;
    const scale = meta.width / boxRef.current.clientWidth;
    const dx = (e.clientX - drag.startX) * scale;
    const dy = (e.clientY - drag.startY) * scale;
    const o = drag.orig;
    if (drag.mode === "move") {
      setRect({
        ...o,
        x: Math.max(0, Math.min(meta.width - o.w, Math.round(o.x + dx))),
        y: Math.max(0, Math.min(meta.height - o.h, Math.round(o.y + dy))),
      });
    } else {
      let w = Math.max(16, o.w + dx);
      let h = preset.ratio ? w / preset.ratio : Math.max(16, o.h + dy);
      w = Math.min(w, meta.width - o.x);
      h = Math.min(h, meta.height - o.y);
      if (preset.ratio) {
        // 鎖比例：以先碰到邊界的那邊為準回推另一邊
        if (w / preset.ratio > h) w = h * preset.ratio;
        else h = w / preset.ratio;
      }
      setRect({ x: o.x, y: o.y, w: Math.round(w), h: Math.round(h) });
    }
  }

  function pointerUp() {
    dragRef.current = null;
    if (rect && meta) {
      try { setRect(clampCropRect(rect, meta.width, meta.height)); } catch { /* 框太小由執行時擋 */ }
    }
  }

  function onRun() {
    if (!file || !meta || !rect) return;
    setError("");
    setOut(null);
    const finalRect = rect;
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { aspect: aspectId, cropX: finalRect.x, cropY: finalRect.y, cropW: finalRect.w, cropH: finalRect.h },
      render: async (report) => {
        const result = await cropVideo(file, finalRect, meta.width, meta.height, report);
        return { outs: [result] };
      },
      onDone: (result) => setOut(result.outs[0]),
      onError: setError,
    });
  }

  const outRect = rect && meta ? (() => { try { return clampCropRect(rect, meta.width, meta.height); } catch { return null; } })() : null;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <Crop className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">影片畫面裁切</h2>
          <p className="text-sm text-[#475569]">裁成 9:16 直式、1:1 方形等比例，發 Shorts、Reels 前先裁好。全部在你的瀏覽器處理，不使用 AI。</p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="影片畫面裁切" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳影片" hint="MP4、MOV、WebM，檔案只在你的瀏覽器處理" accept="video/*" onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <VideoMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setRect(null); setOut(null); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一支影片
            </button>
          </div>

          <div>
            <span className={labelCls}>裁切比例</span>
            <div className="mt-2">
              <ChipGroup options={CROP_ASPECT_PRESETS.map((p) => ({ value: p.id, label: p.label }))} value={aspectId} onChange={onAspect} />
            </div>
          </div>

          <div ref={boxRef} className="relative mx-auto w-full max-w-[720px] select-none overflow-hidden rounded-3xl border-2 border-[#E2E8F0] bg-black">
            <video src={meta.url} controls playsInline className="block h-auto w-full" />
            {rect ? (
              <div
                data-testid="crop-box"
                className="absolute cursor-move border-[3px] border-[#0284C7] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
                style={{
                  left: `${(rect.x / meta.width) * 100}%`,
                  top: `${(rect.y / meta.height) * 100}%`,
                  width: `${(rect.w / meta.width) * 100}%`,
                  height: `${(rect.h / meta.height) * 100}%`,
                  touchAction: "none",
                }}
                data-mode="move"
                onPointerDown={pointerDown}
                onPointerMove={pointerMove}
                onPointerUp={pointerUp}
              >
                <div
                  data-testid="crop-handle"
                  className="absolute -bottom-3 -right-3 h-7 w-7 cursor-nwse-resize rounded-full border-[3px] border-white bg-[#0284C7]"
                  style={{ touchAction: "none" }}
                  data-mode="resize"
                  onPointerDown={pointerDown}
                  onPointerMove={pointerMove}
                  onPointerUp={pointerUp}
                />
              </div>
            ) : null}
          </div>
          <p className="text-xs font-medium text-[#475569]">
            拖曳藍框移動位置，拉右下角圓點調整大小。
            {outRect ? `輸出尺寸約 ${outRect.w}×${outRect.h}。` : ""}
          </p>

          <PriceLine pricing={pricing} unit="支影片" />
          <RunButton running={running} disabled={!outRect} onClick={onRun}>
            {running ? "裁切中…" : `開始裁切（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <VideoResultPanel title="裁切完成" out={out} note="輸出為 MP4，聲音保留。" /> : null}
    </div>
  );
}
