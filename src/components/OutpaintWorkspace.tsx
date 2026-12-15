// AI 圖片擴圖工作區（專用）：上傳照片 → 選延伸比例 →（選填）提示 →
// 本機先把畫布墊到目標比例（原圖置中、邊緣拉伸模糊給 AI 參考）→
// 送 AI 生成延伸區域 → 把原圖像素原樣貼回中央（中心不被 AI 改動）→ 下載。
// 照片會傳送至 AI 服務處理，介面上明講；價格由 /admin/ai-usage 管理，
// 經 /api/features/public 顯示，伺服器端 /api/ai/run 強制計價、失敗退款。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Sparkles, RotateCcw } from "lucide-react";
import { getTool } from "@/lib/tools";
import { OUTPAINT_SHAPES, outpaintGeometry, type OutpaintShape } from "@/lib/image-tools";
import { runAiTool, fileToBase64, base64ToBlob } from "@/lib/ai-client";
import { useJobRunner } from "./JobRunner";
import {
  useToolPricing,
  loadImageFile,
  canvasToBlob,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ResultPanel,
  ChipGroup,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-outpaint")!;
const UPLOAD_MAX_EDGE = 1536;

/** 把原圖墊到目標比例畫布：底層是拉伸+模糊的原圖（給 AI 場景參考），原圖置中原樣貼上。 */
function drawPadded(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  geo: ReturnType<typeof outpaintGeometry>,
) {
  ctx.save();
  ctx.filter = `blur(${Math.max(12, Math.round(geo.canvasW / 40))}px)`;
  // 拉伸填滿並稍微放大，避免模糊後邊緣透出空白。
  const bleed = 1.08;
  const bw = geo.canvasW * bleed;
  const bh = geo.canvasH * bleed;
  ctx.drawImage(img, (geo.canvasW - bw) / 2, (geo.canvasH - bh) / 2, bw, bh);
  ctx.restore();
  ctx.drawImage(img, geo.origX, geo.origY, geo.origW, geo.origH);
}

export function OutpaintWorkspace() {
  const pricing = useToolPricing("aiOutpaint", 50);
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "img-outpaint" ? runnerJob : null;
  const running = myJob?.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [shapeId, setShapeId] = useState<string>("16:9");
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<OutFile | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);

  const shape: OutpaintShape = OUTPAINT_SHAPES.find((s) => s.id === shapeId) ?? OUTPAINT_SHAPES[0];
  const geo = useMemo(
    () => (img ? outpaintGeometry(img.naturalWidth, img.naturalHeight, shape) : null),
    [img, shape],
  );
  const shapeOptions = useMemo(
    () =>
      OUTPAINT_SHAPES.map((s) => {
        const g = img ? outpaintGeometry(img.naturalWidth, img.naturalHeight, s) : null;
        const matches = g !== null && !g.extends;
        return {
          value: s.id,
          label: matches ? `${s.label}（已是此比例）` : s.label,
          disabled: matches,
          title: matches ? "你的照片已經是這個比例，不需要延伸" : undefined,
        };
      }),
    [img],
  );

  // 墊邊預覽：看到的就是送給 AI 的畫布構圖（縮小顯示）。
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !img || !geo) return;
    const scale = Math.min(1, 720 / geo.canvasW);
    canvas.width = Math.round(geo.canvasW * scale);
    canvas.height = Math.round(geo.canvasH * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.scale(scale, scale);
    drawPadded(ctx, img, geo);
    ctx.restore();
    // 原圖範圍框：讓使用者看清哪裡是原圖、哪裡會由 AI 生成。
    ctx.strokeStyle = "rgba(2,132,199,0.9)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(geo.origX * scale, geo.origY * scale, geo.origW * scale, geo.origH * scale);
  }, [img, geo]);

  async function onFile(f: File) {
    const maxMb = pricing.me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    try {
      const { img: loaded } = await loadImageFile(f);
      setFile(f);
      setImg(loaded);
      setResult(null);
      setError("");
      dismissJob();
      // 預設選第一個真的會延伸的比例。
      const first = OUTPAINT_SHAPES.find(
        (s) => outpaintGeometry(loaded.naturalWidth, loaded.naturalHeight, s).extends,
      );
      if (first) setShapeId(first.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "圖片無法讀取");
    }
  }

  function run() {
    if (!file || !img || !geo) {
      setError("請先上傳照片");
      return;
    }
    if (!geo.extends) {
      setError("你的照片已經是這個比例了，請選其他延伸比例");
      return;
    }
    if (!pricing.me) {
      setError("請先登入帳號再使用 AI 擴圖");
      return;
    }
    if (pricing.disabled) {
      setError("AI 擴圖功能目前暫停開放，請稍後再試");
      return;
    }
    if (pricing.me.balance < pricing.cost) {
      setError(`點數不足：需要 ${pricing.cost} 點，目前餘額 ${pricing.me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") {
      setError("已有任務進行中，請等它完成再開始新的工作");
      return;
    }
    setError("");
    setResult(null);
    const imgSnapshot = img;
    const geoSnapshot = geo;
    const hintSnapshot = hint.trim();
    const outName = file.name.replace(/\.[^.]+$/, "") + "_outpaint.png";
    let charged = pricing.cost;
    const promise = startJob({
      toolId: "img-outpaint",
      toolName: TOOL.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        report(10, "準備延伸畫布…");
        // 上傳副本長邊上限 1536px（AI 端處理較快也較穩）；合成用完整幾何。
        const upScale = Math.min(1, UPLOAD_MAX_EDGE / Math.max(geoSnapshot.canvasW, geoSnapshot.canvasH));
        const upCanvas = document.createElement("canvas");
        upCanvas.width = Math.round(geoSnapshot.canvasW * upScale);
        upCanvas.height = Math.round(geoSnapshot.canvasH * upScale);
        const upCtx = upCanvas.getContext("2d");
        if (!upCtx) throw new Error("無法建立畫布，請換一張較小的照片");
        upCtx.save();
        upCtx.scale(upScale, upScale);
        drawPadded(upCtx, imgSnapshot, geoSnapshot);
        upCtx.restore();
        const paddedBlob = await canvasToBlob(upCanvas, "image/png");
        const { base64, mime } = await fileToBase64(paddedBlob);
        report(30, "AI 生成延伸區域中…（可能需要一兩分鐘）");
        const data = await runAiTool({
          toolId: "img-outpaint",
          imageBase64: base64,
          imageMime: mime,
          prompt: hintSnapshot,
        });
        if (!data.base64) throw new Error("AI 未回傳結果，點數已退回");
        charged = data.creditsCharged ?? pricing.cost;
        report(85, "貼回原圖…");
        const aiBlob = base64ToBlob(data.base64, data.mime ?? "image/png");
        const aiUrl = URL.createObjectURL(aiBlob);
        const aiImg = new Image();
        await new Promise<void>((res, rej) => {
          aiImg.onload = () => res();
          aiImg.onerror = () => rej(new Error("AI 回傳的圖片無法讀取，點數已退回"));
          aiImg.src = aiUrl;
        });
        URL.revokeObjectURL(aiUrl);
        // 合成：AI 結果縮放到墊邊畫布尺寸，再把原圖像素原樣貼回中央。
        const out = document.createElement("canvas");
        out.width = geoSnapshot.canvasW;
        out.height = geoSnapshot.canvasH;
        const ctx = out.getContext("2d");
        if (!ctx) throw new Error("無法建立畫布");
        ctx.drawImage(aiImg, 0, 0, geoSnapshot.canvasW, geoSnapshot.canvasH);
        ctx.drawImage(imgSnapshot, geoSnapshot.origX, geoSnapshot.origY, geoSnapshot.origW, geoSnapshot.origH);
        const blob = await canvasToBlob(out, "image/png");
        report(100, "擴圖完成");
        return { outs: [{ name: outName, blob }] };
      },
    });
    if (!promise) {
      setError("已有任務進行中，請等它完成再開始新的工作");
      return;
    }
    promise
      .then(({ outs }) => {
        pricing.setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
        setResult(outs[0] ?? null);
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : "AI 擴圖失敗，點數已退回");
      });
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-black text-[#0F172A]">AI 圖片擴圖</h3>
            <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-black text-violet-700">
              AI 生成
            </span>
          </div>
          <p className="mt-1 text-xs font-medium leading-relaxed text-[#475569]">
            把照片延伸成你選的比例：延伸區域由 AI 生成，原圖部分保持原樣（合成時原圖像素原樣貼回中央）。
            生成內容可能與原場景不完全銜接。照片會傳送至 AI 服務處理，僅用於本次生成；失敗自動退回點數。
          </p>
          {pricing.disabled && (
            <div className="mt-4">
              <DisabledBox toolName="AI 擴圖" />
            </div>
          )}
          <div className="mt-5">
            <ErrorBox message={error} />
          </div>
          {!img ? (
            <div className="mt-5">
              <UploadBox
                label="上傳要延伸的照片"
                hint="支援 JPG / PNG / WebP"
                onFile={onFile}
              />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <canvas
                ref={previewRef}
                data-testid="outpaint-preview"
                className="mx-auto block h-auto max-w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]"
              />
              <p className="text-center text-xs font-medium text-[#475569]">
                虛線框內是原圖（{img.naturalWidth}×{img.naturalHeight}px），框外將由 AI 生成。
                {geo && (
                  <>
                    {" "}輸出尺寸 {geo.canvasW}×{geo.canvasH}px。
                    {geo.scaledDown && "照片很大，輸出長邊上限 4096px，原圖會等比縮小。"}
                  </>
                )}
              </p>
              <div>
                <span className={labelCls}>延伸比例</span>
                <div className="mt-2">
                  <ChipGroup options={shapeOptions} value={shapeId} onChange={setShapeId} />
                </div>
                {geo && !geo.extends && (
                  <p className="mt-2 text-xs font-bold text-amber-700">
                    你的照片已經是 {shape.id} 比例，不需要延伸，請選其他比例。
                  </p>
                )}
              </div>
              <div>
                <label className={labelCls} htmlFor="outpaint-hint">
                  延伸內容提示（選填）
                </label>
                <input
                  id="outpaint-hint"
                  className={`${inputCls} mt-1.5`}
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="例如：延伸成海邊夕陽、天空有雲"
                  maxLength={200}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setImg(null);
                  setResult(null);
                  dismissJob();
                }}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2 text-sm font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <RotateCcw className="h-4 w-4" /> 換一張照片
              </button>
            </div>
          )}
        </div>
        {result && (
          <ResultPanel
            title="擴圖完成"
            out={result}
            note="中央原圖保持原樣，延伸區域由 AI 生成。"
          />
        )}
      </div>
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h4 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
            <Sparkles className="h-4 w-4 text-violet-600" /> 開始擴圖
          </h4>
          <div className="mt-3">
            <PriceLine pricing={pricing} unit="擴圖" />
          </div>
          <div className="mt-4">
            <RunButton running={running} disabled={!img || pricing.disabled} onClick={run}>
              {running
                ? (myJob?.msg ?? "AI 生成中…")
                : `開始 AI 擴圖（消耗 ${pricing.cost} 點）`}
            </RunButton>
          </div>
          <p className="mt-3 text-xs font-medium leading-relaxed text-[#64748B]">
            生成可能需要一兩分鐘。延伸範圍越大、原場景越複雜，銜接處越可能不自然；不滿意可以調整提示再生成一次（每次生成都會扣點）。
          </p>
        </div>
      </div>
    </div>
  );
}
