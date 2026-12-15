// 影片綠幕去背工作區（專用）：上傳影片 → 選去背顏色（綠幕/藍幕預設、
// 點預覽畫面取色、或顏色選擇器）→ 相似度/邊緣柔和滑桿 → 新背景
// （純色或上傳圖片）→ Canvas 近似預覽（標示僅供參考）→ 本機
// chromakey 去背成功才扣點。傳統演算法，不是 AI。
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Clapperboard, Pipette } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  CHROMAKEY_DEFAULTS,
  CHROMAKEY_PRESETS,
  chromakeyPreviewAlpha,
  hexToRgb,
} from "@/lib/video-tools";
import { chromakeyVideo } from "@/lib/engine/video-tools";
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

const TOOL = getTool("vid-chromakey")!;
const PREVIEW_MAX_W = 640;

export function ChromaKeyWorkspace() {
  const pricing = useToolPricing("videoChromakey", 25);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "vid-chromakey" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [presetId, setPresetId] = useState("green");
  const [keyColour, setKeyColour] = useState(CHROMAKEY_PRESETS[0].colour);
  const [similarityPct, setSimilarityPct] = useState(Math.round(CHROMAKEY_DEFAULTS.similarity * 100));
  const [blendPct, setBlendPct] = useState(Math.round(CHROMAKEY_DEFAULTS.blend * 100));
  const [bgMode, setBgMode] = useState<"colour" | "image">("colour");
  const [bgColour, setBgColour] = useState("#1D4ED8");
  const [bgFile, setBgFile] = useState<File | null>(null);
  const [bgUrl, setBgUrl] = useState("");
  const [hasFrame, setHasFrame] = useState(false);
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const frameDataRef = useRef<ImageData | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);
  useEffect(() => () => { if (bgUrl) URL.revokeObjectURL(bgUrl); }, [bgUrl]);

  const captureRetryRef = useRef(0);
  const captureFrame = useCallback(() => {
    const v = videoRef.current;
    const canvas = frameCanvasRef.current;
    if (!v || !canvas || !v.videoWidth) return;
    const scale = Math.min(1, PREVIEW_MAX_W / v.videoWidth);
    canvas.width = Math.max(2, Math.round(v.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(v.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    // 剛載入時影格可能還沒解碼、擷到全黑畫面：自動往後 seek 重擷
    // （最多 3 次；真的全黑的影片最後就停在全黑預覽，不會無限迴圈）。
    const sampleAt = (x: number, y: number) => {
      const i = (y * canvas.width + x) * 4;
      return data.data[i] + data.data[i + 1] + data.data[i + 2];
    };
    const allBlack =
      sampleAt(2, 2) < 24 &&
      sampleAt(canvas.width - 3, 2) < 24 &&
      sampleAt(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2)) < 24;
    if (allBlack && captureRetryRef.current < 3 && v.duration > 0.6) {
      captureRetryRef.current += 1;
      v.currentTime = Math.min(v.duration - 0.1, v.currentTime + 0.5);
      return;
    }
    frameDataRef.current = data;
    setHasFrame(true);
  }, []);

  // 近似預覽：逐像素依與去背色的距離算透明度，合成到新背景上。
  // 與實際輸出的去背演算法不同，畫面上有標示「預覽僅供參考」。
  const drawPreview = useCallback(() => {
    const src = frameDataRef.current;
    const canvas = previewCanvasRef.current;
    const key = hexToRgb(keyColour);
    if (!src || !canvas || !key) return;
    canvas.width = src.width;
    canvas.height = src.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (bgMode === "image" && bgImgRef.current) {
      const img = bgImgRef.current;
      const scale = Math.max(src.width / img.naturalWidth, src.height / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      ctx.drawImage(img, (src.width - w) / 2, (src.height - h) / 2, w, h);
    } else {
      ctx.fillStyle = bgColour;
      ctx.fillRect(0, 0, src.width, src.height);
    }
    const fg = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
    const d = fg.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 3] = Math.round(255 * chromakeyPreviewAlpha(d[i], d[i + 1], d[i + 2], key, similarityPct / 100, blendPct / 100));
    }
    const tmp = document.createElement("canvas");
    tmp.width = src.width;
    tmp.height = src.height;
    tmp.getContext("2d")?.putImageData(fg, 0, 0);
    ctx.drawImage(tmp, 0, 0);
  }, [keyColour, similarityPct, blendPct, bgMode, bgColour]);

  useEffect(() => { if (hasFrame) drawPreview(); }, [hasFrame, drawPreview]);

  async function onFile(f: File) {
    setError("");
    setOut(null);
    setHasFrame(false);
    frameDataRef.current = null;
    try {
      const m = await loadVideoMeta(f);
      setFile(f);
      setMeta(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  function onBgFile(f: File) {
    setError("");
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      bgImgRef.current = img;
      setBgFile(f);
      setBgUrl(url);
      drawPreview();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError(`「${f.name}」無法讀取，請換一張 JPG、PNG 或 WebP 背景圖片`);
    };
    img.src = url;
  }

  function pickColour(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = frameCanvasRef.current;
    const data = frameDataRef.current;
    if (!canvas || !data) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    const i = (y * canvas.width + x) * 4;
    const hex = `#${[data.data[i], data.data[i + 1], data.data[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
    setKeyColour(hex);
    setPresetId("custom");
  }

  function onRun() {
    if (!file || !meta) return;
    if (bgMode === "image" && !bgFile) {
      setError("還沒有選背景圖片，請先上傳一張背景圖，或改用純色背景。沒有扣點。");
      return;
    }
    setError("");
    setOut(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name],
      inputSize: file.size,
      params: { keyColour, similarity: similarityPct, blend: blendPct, background: bgMode },
      render: async (report) => {
        const result = await chromakeyVideo(file, {
          keyColour,
          similarity: similarityPct / 100,
          blend: blendPct / 100,
          width: meta.width,
          height: meta.height,
          background: bgMode === "image" ? { type: "image" } : { type: "colour", colour: bgColour },
          backgroundImage: bgMode === "image" ? bgFile ?? undefined : undefined,
        }, report);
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
          <Clapperboard className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">影片綠幕去背</h2>
          <p className="text-sm text-[#475569]">
            把綠幕或藍幕背景去掉，換上純色或你上傳的背景圖片，聲音原樣保留。這是傳統演算法去背，不是 AI：背景越均勻、光線越平效果越好，邊緣可能出現色邊。全部在你的瀏覽器處理。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="影片綠幕去背" /> : null}
      <ErrorBox message={error} />

      {!file || !meta ? (
        <UploadBox label="上傳影片" hint="MP4、MOV、WebM；檔案只在你的瀏覽器處理" accept="video/*" onFile={onFile} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <VideoMetaLine file={file} meta={meta} />
            <button type="button" onClick={() => { setFile(null); setMeta(null); setOut(null); setError(""); setHasFrame(false); }} className="min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              換一支影片
            </button>
          </div>
          <video
            ref={videoRef}
            src={meta.url}
            controls
            playsInline
            muted
            onLoadedMetadata={(e) => {
              // 先 seek 一小段確保影格真的解碼，seeked 後再擷取預覽
              // （直接在 loadeddata 擷取可能拿到黑畫面）。
              const v = e.currentTarget;
              captureRetryRef.current = 0;
              v.currentTime = Math.min(1, (v.duration || 0) / 2);
            }}
            onSeeked={captureFrame}
            onPause={captureFrame}
            className="mx-auto block max-h-[360px] w-auto max-w-full rounded-3xl border-2 border-[#E2E8F0] bg-black"
          />
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-xs font-medium text-[#475569]">
              把影片拉到想檢查的位置，下面會擷取該畫面做去背預覽；點左邊畫面可以直接取那一點的顏色當去背色。
            </p>
            <button type="button" onClick={() => { captureRetryRef.current = 0; captureFrame(); }} className="min-h-11 shrink-0 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
              擷取目前畫面
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className={labelCls}>原始畫面（點一下取色）</p>
              <canvas
                ref={frameCanvasRef}
                onClick={pickColour}
                data-testid="chromakey-frame"
                className="mt-2 w-full cursor-crosshair rounded-2xl border-2 border-[#E2E8F0] bg-black"
              />
            </div>
            <div>
              <p className={labelCls}>去背預覽（僅供參考，實際輸出以處理結果為準）</p>
              <canvas
                ref={previewCanvasRef}
                data-testid="chromakey-preview"
                className="mt-2 w-full rounded-2xl border-2 border-[#E2E8F0] bg-black"
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className={labelCls}>去背顏色</p>
            <ChipGroup
              options={[
                ...CHROMAKEY_PRESETS.map((p) => ({ value: p.id, label: p.label })),
                { value: "custom", label: "自訂顏色" },
              ]}
              value={presetId}
              onChange={(v) => {
                setPresetId(v);
                const preset = CHROMAKEY_PRESETS.find((p) => p.id === v);
                if (preset) setKeyColour(preset.colour);
              }}
            />
            <label className="flex min-h-11 flex-wrap items-center gap-3 text-sm font-bold text-[#334155]">
              <Pipette className="h-4 w-4 text-[#0284C7]" />
              目前去背色 {keyColour}
              <input
                type="color"
                value={keyColour}
                aria-label="自訂去背顏色"
                onChange={(e) => { setKeyColour(e.target.value.toUpperCase()); setPresetId("custom"); }}
                className="h-11 w-16 cursor-pointer rounded-xl border-2 border-[#E2E8F0] bg-white p-1"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={labelCls}>相似度 {similarityPct}%（去不乾淨就調高，主體被吃掉就調低）</span>
              <input type="range" min={1} max={60} value={similarityPct} onChange={(e) => setSimilarityPct(Number(e.target.value))} className="mt-2 w-full accent-[#0284C7]" />
            </label>
            <label className="block">
              <span className={labelCls}>邊緣柔和 {blendPct}%（越大邊緣過渡越柔）</span>
              <input type="range" min={0} max={50} value={blendPct} onChange={(e) => setBlendPct(Number(e.target.value))} className="mt-2 w-full accent-[#0284C7]" />
            </label>
          </div>

          <div className="space-y-2">
            <p className={labelCls}>新背景</p>
            <ChipGroup
              options={[
                { value: "colour" as const, label: "純色背景" },
                { value: "image" as const, label: "上傳背景圖片" },
              ]}
              value={bgMode}
              onChange={setBgMode}
            />
            {bgMode === "colour" ? (
              <label className="flex min-h-11 flex-wrap items-center gap-3 text-sm font-bold text-[#334155]">
                背景顏色 {bgColour}
                <input
                  type="color"
                  value={bgColour}
                  aria-label="背景顏色"
                  onChange={(e) => setBgColour(e.target.value.toUpperCase())}
                  className="h-11 w-16 cursor-pointer rounded-xl border-2 border-[#E2E8F0] bg-white p-1"
                />
              </label>
            ) : (
              <div className="space-y-2">
                <UploadBox label="上傳背景圖片" hint="JPG、PNG、WebP；會裁滿整個畫面，不拉伸變形" accept="image/*" onFile={onBgFile} />
                {bgFile ? <p className="text-xs font-medium text-[#475569]">已選背景圖：{bgFile.name}</p> : null}
              </div>
            )}
          </div>

          <p className="text-xs font-medium text-[#475569]">
            去背要在瀏覽器裡逐格重編碼，影片越長等越久，處理中可以離開這個頁面，右下角會顯示進度。
          </p>
          <PriceLine pricing={pricing} unit="支影片" />
          <RunButton running={running} onClick={onRun}>
            {running ? "去背處理中…" : `開始去背（${pricing.cost} 點）`}
          </RunButton>
        </>
      )}

      {out ? <VideoResultPanel title="去背完成" out={out} note="背景已換上，聲音原樣保留，輸出為 MP4。邊緣若有色邊，可以調高邊緣柔和再跑一次。" /> : null}
    </div>
  );
}
