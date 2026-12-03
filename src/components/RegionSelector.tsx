// 區域選取器：畫筆塗抹 + 矩形框選 + 套繩 + 圓圈，共用元件。
// 在圖片上直接選取，產出與原圖同尺寸的遮罩畫布（白 = 選取）。
// 用法與修復工具的遮罩一致：畫筆半徑為圖片像素、支援復原與清空、
// 觸控與滑鼠皆可用（Pointer Events）。遮罩只在放開（commit）時回傳，
// 避免每畫一筆都觸發父層轉檔。
// 介面保持不變：onMaskChange(maskCanvas, hasMask)，ToolWorkspace 與
// SelectionStep 都依賴它。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Brush, BoxSelect, Lasso, Circle, Undo2, RotateCcw } from "lucide-react";
import {
  displayToImage,
  normalizeRect,
  clampRect,
  maskCanvasHasContent,
  type ImageRect,
} from "@/lib/engine/region";

export type RegionMode = "brush" | "marquee" | "lasso" | "ellipse";

interface Props {
  file: File;
  onMaskChange: (maskCanvas: HTMLCanvasElement | null, hasMask: boolean) => void;
  disabled?: boolean;
  defaultMode?: RegionMode;
}

const MODE_META: { id: RegionMode; label: string; hint: string }[] = [
  { id: "brush", label: "畫筆塗抹", hint: "用畫筆塗抹要處理的區域，只有塗到的地方會套用效果，其餘保持原圖。" },
  { id: "marquee", label: "框框矩形", hint: "拖曳拉出矩形框選要處理的區域，只有框內的範圍會套用效果，其餘保持原圖。" },
  { id: "lasso", label: "套繩圈選", hint: "按住拖曳畫出任意形狀的圈選範圍，放開後自動閉合；適合不規則的浮水印或斜向文字。" },
  { id: "ellipse", label: "圓圈選取", hint: "拖曳拉出橢圓形選取範圍，適合圓形標誌或弧形浮水印。" },
];

export function RegionSelector({ file, onMaskChange, disabled, defaultMode = "brush" }: Props) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<RegionMode>(defaultMode);
  const [brush, setBrush] = useState(30);
  const [preview, setPreview] = useState<ImageRect | null>(null);
  const [lassoPreview, setLassoPreview] = useState<{ x: number; y: number }[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const historyRef = useRef<string[]>([]);
  const paintingRef = useRef(false);
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
  const lassoPointsRef = useRef<{ x: number; y: number }[]>([]);
  const callbackRef = useRef(onMaskChange);
  // 渲染期不得寫 ref：每次提交後再更新為最新的回呼。
  useEffect(() => {
    callbackRef.current = onMaskChange;
  });

  // 圖片網址在渲染期由 useMemo 衍生（不在 effect 內 setState，避免級聯渲染）；
  // 換檔時由 cleanup 釋放舊網址。
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      setSize({ w: img.naturalWidth, h: img.naturalHeight });
      const m = maskRef.current;
      if (m) {
        m.width = img.naturalWidth;
        m.height = img.naturalHeight;
        m.getContext("2d")!.clearRect(0, 0, m.width, m.height);
      }
      historyRef.current = [];
      setCanUndo(false);
      setPreview(null);
      setLassoPreview([]);
      callbackRef.current(null, false);
    };
    img.src = url;
  }, [file, url]);

  function commit() {
    const m = maskRef.current;
    if (!m) return;
    callbackRef.current(m, maskCanvasHasContent(m));
  }

  function pushHistory() {
    const m = maskRef.current;
    if (!m) return;
    historyRef.current.push(m.toDataURL());
    if (historyRef.current.length > 20) historyRef.current.shift();
    setCanUndo(true);
  }

  function pointerPos(e: React.PointerEvent): { x: number; y: number } {
    const m = maskRef.current!;
    const rect = m.getBoundingClientRect();
    return displayToImage(e.clientX, e.clientY, rect, m.width, m.height);
  }

  function paintAt(x: number, y: number) {
    const m = maskRef.current!;
    const ctx = m.getContext("2d")!;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath();
    ctx.arc(x, y, brush / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function fillPolygon(points: { x: number; y: number }[]) {
    if (points.length < 3) return;
    const m = maskRef.current!;
    const ctx = m.getContext("2d")!;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath();
    ctx.moveTo(points[0]!.x, points[0]!.y);
    for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fill("evenodd");
  }

  function fillEllipse(rect: ImageRect) {
    const m = maskRef.current!;
    const ctx = m.getContext("2d")!;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath();
    ctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, Math.max(0, rect.w / 2), Math.max(0, rect.h / 2), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function onPointerDown(e: React.PointerEvent) {
    if (disabled || !size.w) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    pushHistory();
    const p = pointerPos(e);
    if (mode === "brush") {
      paintingRef.current = true;
      paintAt(p.x, p.y);
    } else if (mode === "lasso") {
      paintingRef.current = true;
      lassoPointsRef.current = [p];
      setLassoPreview([p]);
    } else {
      marqueeStartRef.current = p;
      setPreview({ x: p.x, y: p.y, w: 0, h: 0 });
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (disabled || !size.w) return;
    const p = pointerPos(e);
    if (mode === "brush" && paintingRef.current) {
      paintAt(p.x, p.y);
    } else if (mode === "lasso" && paintingRef.current) {
      const pts = lassoPointsRef.current;
      const last = pts[pts.length - 1]!;
      // 間隔 2px 以上才收點，避免路徑點爆炸
      if (Math.hypot(p.x - last.x, p.y - last.y) >= 2) {
        pts.push(p);
        setLassoPreview([...pts]);
      }
    } else if ((mode === "marquee" || mode === "ellipse") && marqueeStartRef.current) {
      const s = marqueeStartRef.current;
      setPreview(normalizeRect(s.x, s.y, p.x, p.y));
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    if (disabled || !size.w) return;
    if (mode === "brush") {
      paintingRef.current = false;
      commit();
      return;
    }
    if (mode === "lasso") {
      paintingRef.current = false;
      const pts = lassoPointsRef.current;
      lassoPointsRef.current = [];
      setLassoPreview([]);
      if (pts.length < 3) {
        // 點一下不算圈選：捨棄這次歷史
        historyRef.current.pop();
        setCanUndo(historyRef.current.length > 0);
        return;
      }
      fillPolygon(pts);
      commit();
      return;
    }
    const s = marqueeStartRef.current;
    marqueeStartRef.current = null;
    if (!s) return;
    const p = pointerPos(e);
    const rect = clampRect(normalizeRect(s.x, s.y, p.x, p.y), size.w, size.h);
    setPreview(null);
    if (rect.w < 2 || rect.h < 2) {
      // 點一下不算框選：捨棄這次歷史
      historyRef.current.pop();
      setCanUndo(historyRef.current.length > 0);
      return;
    }
    if (mode === "ellipse") fillEllipse(rect);
    else {
      const m = maskRef.current!;
      const ctx = m.getContext("2d")!;
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    commit();
  }

  function cancelPointer() {
    paintingRef.current = false;
    marqueeStartRef.current = null;
    lassoPointsRef.current = [];
    setPreview(null);
    setLassoPreview([]);
  }

  function undo() {
    const prev = historyRef.current.pop();
    setCanUndo(historyRef.current.length > 0);
    if (!prev) return;
    const img = new Image();
    img.onload = () => {
      const m = maskRef.current!;
      m.getContext("2d")!.clearRect(0, 0, m.width, m.height);
      m.getContext("2d")!.drawImage(img, 0, 0);
      commit();
    };
    img.src = prev;
  }

  function clear() {
    pushHistory();
    const m = maskRef.current!;
    m.getContext("2d")!.clearRect(0, 0, m.width, m.height);
    commit();
  }

  // 框選/圓圈預覽框：以百分比定位在圖片容器上（與圖片同框）。
  const previewStyle =
    preview && size.w
      ? {
          left: `${(preview.x / size.w) * 100}%`,
          top: `${(preview.y / size.h) * 100}%`,
          width: `${(preview.w / size.w) * 100}%`,
          height: `${(preview.h / size.h) * 100}%`,
        }
      : undefined;

  const modeIcon = (id: RegionMode) =>
    id === "brush" ? <Brush className="h-3.5 w-3.5" /> :
    id === "marquee" ? <BoxSelect className="h-3.5 w-3.5" /> :
    id === "lasso" ? <Lasso className="h-3.5 w-3.5" /> :
    <Circle className="h-3.5 w-3.5" />;

  const activeHint = MODE_META.find((m) => m.id === mode)?.hint ?? "";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border-2 border-[#E2E8F0] bg-white p-1">
          {MODE_META.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-black transition ${
                mode === m.id ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              {modeIcon(m.id)} {m.label}
            </button>
          ))}
        </div>
        {mode === "brush" && (
          <label className="flex min-h-11 min-w-44 flex-1 items-center gap-2 text-xs font-bold text-[#0F172A]">
            <span className="shrink-0">畫筆大小</span>
            <input
              type="range"
              min={5}
              max={120}
              value={brush}
              onChange={(e) => setBrush(Number(e.target.value))}
              className="flex-1 accent-[#0284C7]"
            />
            <span className="w-12 text-right font-black text-[#0284C7]">{brush}px</span>
          </label>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="flex min-h-11 items-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" /> 復原上一筆
          </button>
          <button
            type="button"
            onClick={clear}
            className="flex min-h-11 items-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <RotateCcw className="h-3.5 w-3.5" /> 清空選取
          </button>
        </div>
      </div>

      <div className="relative select-none overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-inner">
        {url && <img src={url} alt="待處理圖片" className="block w-full" draggable={false} />}
        <canvas
          ref={maskRef}
          className="absolute inset-0 h-full w-full cursor-crosshair opacity-70"
          style={{ touchAction: "none" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={cancelPointer}
        />
        {previewStyle && (
          <div
            className={`pointer-events-none absolute border-2 border-dashed border-[#00D2FF] bg-[#00D2FF]/15 ${mode === "ellipse" ? "rounded-[50%]" : "rounded-sm"}`}
            style={previewStyle}
          />
        )}
        {lassoPreview.length > 1 && size.w > 0 && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none">
            <polyline
              points={lassoPreview.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="rgba(0,210,255,0.15)"
              stroke="#00D2FF"
              strokeWidth={Math.max(2, size.w / 300)}
              strokeDasharray={`${Math.max(4, size.w / 150)} ${Math.max(3, size.w / 200)}`}
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
      <p className="text-xs font-medium text-[#64748B]">{activeHint}</p>
    </div>
  );
}
