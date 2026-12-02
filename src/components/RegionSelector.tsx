// 區域選取器：畫筆塗抹 + 矩形框選，共用元件。
// 在圖片上直接塗抹/框選，產出與原圖同尺寸的遮罩畫布（白 = 選取）。
// 用法與修復工具的遮罩一致：畫筆半徑為圖片像素、支援復原與清空、
// 觸控與滑鼠皆可用（Pointer Events）。遮罩只在放開（commit）時回傳，
// 避免每畫一筆都觸發父層轉檔。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Brush, BoxSelect, Undo2, RotateCcw } from "lucide-react";
import {
  displayToImage,
  normalizeRect,
  clampRect,
  maskCanvasHasContent,
  type ImageRect,
} from "@/lib/engine/region";

type Mode = "brush" | "marquee";

interface Props {
  file: File;
  onMaskChange: (maskCanvas: HTMLCanvasElement | null, hasMask: boolean) => void;
  disabled?: boolean;
}

export function RegionSelector({ file, onMaskChange, disabled }: Props) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<Mode>("brush");
  const [brush, setBrush] = useState(30);
  const [preview, setPreview] = useState<ImageRect | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const historyRef = useRef<string[]>([]);
  const paintingRef = useRef(false);
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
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

  function onPointerDown(e: React.PointerEvent) {
    if (disabled || !size.w) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    pushHistory();
    const p = pointerPos(e);
    if (mode === "brush") {
      paintingRef.current = true;
      paintAt(p.x, p.y);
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
    } else if (mode === "marquee" && marqueeStartRef.current) {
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
    const m = maskRef.current!;
    const ctx = m.getContext("2d")!;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    commit();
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

  // 框選預覽框：以百分比定位在圖片容器上（與圖片同框）。
  const previewStyle =
    preview && size.w
      ? {
          left: `${(preview.x / size.w) * 100}%`,
          top: `${(preview.y / size.h) * 100}%`,
          width: `${(preview.w / size.w) * 100}%`,
          height: `${(preview.h / size.h) * 100}%`,
        }
      : undefined;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border-2 border-[#E2E8F0] bg-white p-1">
          <button
            type="button"
            onClick={() => setMode("brush")}
            className={`flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-black transition ${
              mode === "brush" ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"
            }`}
          >
            <Brush className="h-3.5 w-3.5" /> 畫筆塗抹
          </button>
          <button
            type="button"
            onClick={() => setMode("marquee")}
            className={`flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-black transition ${
              mode === "marquee" ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"
            }`}
          >
            <BoxSelect className="h-3.5 w-3.5" /> 框選範圍
          </button>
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
          onPointerCancel={() => {
            paintingRef.current = false;
            marqueeStartRef.current = null;
            setPreview(null);
          }}
        />
        {previewStyle && (
          <div
            className="pointer-events-none absolute rounded-sm border-2 border-dashed border-[#00D2FF] bg-[#00D2FF]/15"
            style={previewStyle}
          />
        )}
      </div>
      <p className="text-xs font-medium text-[#64748B]">
        {mode === "brush"
          ? "用畫筆塗抹要處理的區域，只有塗到的地方會套用效果，其餘保持原圖。"
          : "拖曳拉出矩形框選要處理的區域，只有框內的範圍會套用效果，其餘保持原圖。"}
      </p>
    </div>
  );
}
