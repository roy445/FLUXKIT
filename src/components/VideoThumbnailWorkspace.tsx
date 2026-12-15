// 影片封面製作工作區（專用）：上傳影片 → 拖時間軸挑一格畫面 →
// 加標題字（大小/顏色/描邊/拖曳位置）→ 匯出 1280×720 PNG 封面，
// 成功才扣點。影格由瀏覽器擷取、Canvas 合成，不使用 AI。
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ImageIcon, Pause, Play } from "lucide-react";
import { getTool } from "@/lib/tools";
import { coverSourceRect, THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH } from "@/lib/video-tools";
import {
  useToolPricing,
  useChargedRunner,
  canvasToBlob,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import { loadVideoMeta, formatDuration, VideoMetaLine, type VideoMeta } from "./video-tool-shared";
import { ResultPanel } from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("vid-thumbnail")!;

const COLOURS = [
  { value: "#FFFFFF", label: "白色" },
  { value: "#FFD400", label: "黃色" },
  { value: "#111111", label: "黑色" },
  { value: "#FF4D4D", label: "紅色" },
];

export function VideoThumbnailWorkspace() {
  const pricing = useToolPricing("videoThumbnail", 10);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "vid-thumbnail" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [title, setTitle] = useState("");
  const [fontSize, setFontSize] = useState(96);
  const [colour, setColour] = useState("#FFFFFF");
  const [stroke, setStroke] = useState(true);
  const [pos, setPos] = useState({ x: THUMBNAIL_WIDTH / 2, y: THUMBNAIL_HEIGHT - 90 });
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; orig: { x: number; y: number } } | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !meta || !video.videoWidth) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const src = coverSourceRect(meta.width, meta.height, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
    ctx.drawImage(video, src.x, src.y, src.w, src.h, 0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
    const lines = title.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length) {
      ctx.font = `900 ${fontSize}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lineHeight = fontSize * 1.18;
      const startY = pos.y - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, i) => {
        const y = startY + i * lineHeight;
        if (stroke) {
          ctx.lineWidth = Math.max(4, fontSize / 9);
          ctx.strokeStyle = "rgba(0,0,0,0.85)";
          ctx.lineJoin = "round";
          ctx.strokeText(line, pos.x, y);
        }
        ctx.fillStyle = colour;
        ctx.fillText(line, pos.x, y);
      });
    }
  }, [meta, title, fontSize, colour, stroke, pos]);

  useEffect(() => { draw(); }, [draw, time]);

  async function onFile(f: File) {
    setError("");
    setOut(null);
    try {
      const m = await loadVideoMeta(f);
      setFile(f);
      setMeta(m);
      setTime(Math.min(1, Math.max(0, m.duration / 2)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  function seek(t: number) {
    setTime(t);
    const v = videoRef.current;
    if (v) v.currentTime = t;
  }

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { void v.play(); setPlaying(true); }
    else { v.pause(); setPlaying(false); }
  }

  function canvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, orig: { ...pos } };
  }
  function canvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;
    const scale = THUMBNAIL_WIDTH / canvas.clientWidth;
    setPos({
      x: Math.max(0, Math.min(THUMBNAIL_WIDTH, drag.orig.x + (e.clientX - drag.startX) * scale)),
      y: Math.max(0, Math.min(THUMBNAIL_HEIGHT, drag.orig.y + (e.clientY - drag.startY) * scale)),
    });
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
      params: { time: Math.round(time * 10) / 10, hasTitle: title.trim().length > 0 },
      render: async (report) => {
        report(30, "製作封面中…");
        draw();
        const canvas = canvasRef.current;
        if (!canvas) throw new Error("封面畫布尚未就緒，請稍候再試");
        const blob = await canvasToBlob(canvas, "image/png");
        report(80, "製作封面中…");
        return { outs: [{ name: `${file.name.replace(/\.[^.]+$/, "")}_thumbnail.png`, blob }] };
      },
      onDone: (result) => setOut(result.outs[0]),
      onError: setError,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <ImageIcon className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">影片封面製作</h2>
          <p className="text-sm text-[#475569]">
            挑一格畫面、加標題字，做成 1280×720 封面圖。全部在你的瀏覽器處理，不使用 AI。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="影片封面製作" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳影片" hint="MP4、MOV、WebM，檔案只在你的瀏覽器處理" accept="video/*" onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <VideoMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setOut(null); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一支影片
            </button>
          </div>

          {/* 隱藏的影片元素負責解碼影格；畫面呈現在下方封面畫布 */}
          <video
            ref={videoRef}
            src={meta.url}
            playsInline
            muted
            className="hidden"
            onLoadedMetadata={(e) => { e.currentTarget.currentTime = time; }}
            onSeeked={draw}
            onTimeUpdate={(e) => { if (playing) setTime(e.currentTarget.currentTime); }}
            onPause={() => setPlaying(false)}
          />

          <div>
            <span className={labelCls}>封面預覽（1280×720，拖曳可移動標題位置）</span>
            <canvas
              ref={canvasRef}
              width={THUMBNAIL_WIDTH}
              height={THUMBNAIL_HEIGHT}
              data-testid="thumbnail-canvas"
              className="mt-2 block h-auto w-full cursor-move rounded-3xl border-2 border-[#E2E8F0] bg-black"
              style={{ touchAction: "none" }}
              onPointerDown={canvasPointerDown}
              onPointerMove={canvasPointerMove}
              onPointerUp={() => { dragRef.current = null; }}
            />
          </div>

          <div className="flex items-center gap-3">
            <button type="button" onClick={togglePlay} aria-label={playing ? "暫停" : "播放"} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0284C7] text-white hover:bg-[#0369A1]">
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
            <input
              type="range"
              aria-label="挑選畫面時間"
              min={0}
              max={Math.max(0.1, meta.duration)}
              step={0.1}
              value={time}
              onChange={(e) => seek(Number(e.target.value))}
              className="min-h-11 flex-1 accent-[#0284C7]"
            />
            <span className="shrink-0 text-xs font-bold text-[#334155]">{formatDuration(time)} / {formatDuration(meta.duration)}</span>
          </div>

          <div>
            <label className={labelCls} htmlFor="thumb-title">封面標題（可換行，不填就是純畫面）</label>
            <textarea
              id="thumb-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              rows={2}
              placeholder="例如：三分鐘學會倒放影片"
              className={`${inputCls} mt-2`}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor="thumb-size">字體大小</label>
              <input
                id="thumb-size"
                type="range"
                min={40}
                max={180}
                step={4}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="mt-2 min-h-11 w-full accent-[#0284C7]"
              />
            </div>
            <div>
              <span className={labelCls}>文字顏色</span>
              <div className="mt-2"><ChipGroup options={COLOURS} value={colour} onChange={setColour} /></div>
            </div>
            <div>
              <span className={labelCls}>描邊</span>
              <div className="mt-2">
                <ChipGroup
                  options={[{ value: "on", label: "加描邊" }, { value: "off", label: "不加" }]}
                  value={stroke ? "on" : "off"}
                  onChange={(v) => setStroke(v === "on")}
                />
              </div>
            </div>
          </div>

          <PriceLine pricing={pricing} unit="次匯出" />
          <RunButton running={running} onClick={onRun}>
            {running ? "製作中…" : `匯出封面 PNG（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <ResultPanel title="封面完成" out={out} note="1280×720 PNG，適合 YouTube 封面與社群貼文。" /> : null}
    </div>
  );
}
