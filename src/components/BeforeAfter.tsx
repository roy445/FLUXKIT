// 前後比對：可拖曳的比較滑桿（原圖 vs 處理後）。
// 滑鼠、觸控（Pointer Events）與鍵盤皆可操作；左右箭頭微調、
// Home/End 跳到兩端。圖片比例不同時以 object-cover 對齊同一畫框。
"use client";
import { useRef, useState } from "react";
import { ChevronsLeftRight } from "lucide-react";
import { clampSlider } from "@/lib/engine/region";

interface Props {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
  /** 去背結果為透明 PNG 時，用棋盤格底襯托透明區。 */
  checkerboard?: boolean;
  className?: string;
}

export function BeforeAfter({
  beforeUrl,
  afterUrl,
  beforeLabel = "原圖",
  afterLabel = "處理後",
  checkerboard = false,
  className = "",
}: Props) {
  const [pos, setPos] = useState(50);
  const draggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  function updateFromClientX(clientX: number) {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos(clampSlider(((clientX - rect.left) / rect.width) * 100));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      setPos((p) => clampSlider(p - step));
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      setPos((p) => clampSlider(p + step));
    } else if (e.key === "Home") {
      e.preventDefault();
      setPos(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setPos(100);
    }
  }

  return (
    <div className={`space-y-2 ${className}`}>
      <div
        ref={containerRef}
        className={`relative w-full select-none overflow-hidden rounded-2xl border-2 border-[#E2E8F0] shadow-sm ${
          checkerboard ? "bg-[repeating-conic-gradient(#E2E8F0_0%_25%,#FFFFFF_0%_50%)] bg-[length:16px_16px]" : "bg-white"
        }`}
        style={{ touchAction: "none" }}
        onPointerDown={(e) => {
          draggingRef.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) updateFromClientX(e.clientX);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
      >
        {/* 處理後（底層，完整顯示） */}
        <img src={afterUrl} alt={afterLabel} className="block w-full" draggable={false} />
        {/* 原圖（上層，依滑桿位置裁切） */}
        <img
          src={beforeUrl}
          alt={beforeLabel}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
          draggable={false}
        />
        {/* 分隔線與手把 */}
        <div
          className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.25)]"
          style={{ left: `${pos}%` }}
        />
        <button
          type="button"
          role="slider"
          aria-label="前後比對滑桿"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pos)}
          aria-valuetext={`${beforeLabel} ${Math.round(pos)}%`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border-2 border-[#0284C7] bg-white text-[#0284C7] shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2"
          style={{ left: `${pos}%` }}
        >
          <ChevronsLeftRight className="h-5 w-5" />
        </button>
        <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-black text-white">
          {beforeLabel}
        </span>
        <span className="absolute right-2 top-2 rounded-full bg-[#0284C7]/90 px-2.5 py-0.5 text-[11px] font-black text-white">
          {afterLabel}
        </span>
      </div>
      <p className="text-center text-[11px] font-medium text-[#64748B]">
        左右拖曳滑桿比對原圖與處理結果（鍵盤左右鍵也可微調）
      </p>
    </div>
  );
}
