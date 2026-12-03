// 專用選取步驟（上傳 → 選取範圍 → 確認處理 → 完成）：
// 參考 cleanup.pictures / watermarkremover.io 等清理類工具的熟悉流程——
// 上傳後進入專屬選取畫面，用畫筆、框框、套繩或圓圈圈出要處理的範圍，
// 確認後才開始處理。使用者隨時知道自己在哪一步；沒選取時確認按鈕
// 會被擋下並提示原因，不會無聲地跑出一個沒有處理的結果。
"use client";
import { useState } from "react";
import { Check, ChevronLeft, MousePointerClick } from "lucide-react";
import { RegionSelector } from "./RegionSelector";

export const DEFAULT_STEPS = ["上傳", "選取範圍", "確認處理", "完成"];

/** 步驟指示器：1 上傳 → 2 選取範圍 → 3 確認處理 → 4 完成。 */
export function StepIndicator({ current, steps = DEFAULT_STEPS }: { current: number; steps?: string[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label="處理步驟">
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const active = n === current;
        return (
          <li key={label} className="flex items-center gap-1.5">
            {n > 1 && <span className={`h-0.5 w-4 sm:w-8 ${done ? "bg-[#0284C7]" : "bg-[#E2E8F0]"}`} aria-hidden />}
            <span
              className={`flex min-h-8 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black ${
                active
                  ? "bg-[#0284C7] text-white shadow-sm"
                  : done
                    ? "bg-[#E0F2FE] text-[#0369A1]"
                    : "bg-[#F1F5F9] text-[#64748B]"
              }`}
              aria-current={active ? "step" : undefined}
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/25 text-[10px]">
                {done ? <Check className="h-3 w-3" /> : n}
              </span>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export interface SelectionStepProps {
  /** 已上傳的圖片檔。 */
  file: File;
  /** 確認選取後回傳遮罩畫布（與原圖同尺寸，白 = 選取）。 */
  onConfirm: (maskCanvas: HTMLCanvasElement) => void;
  /** 回到上一步（重新上傳）。未提供時不顯示返回按鈕。 */
  onBack?: () => void;
  /** 確認按鈕文字，預設「確認選取，開始處理」。 */
  confirmLabel?: string;
  /** 選取區上方的提示文字。 */
  hint?: string;
  /** 處理中時停用操作。 */
  disabled?: boolean;
}

export function SelectionStep({ file, onConfirm, onBack, confirmLabel = "確認選取，開始處理", hint, disabled }: SelectionStepProps) {
  const [maskCanvas, setMaskCanvas] = useState<HTMLCanvasElement | null>(null);
  const [hasMask, setHasMask] = useState(false);

  return (
    <div className="space-y-4">
      <StepIndicator current={2} />
      <div>
        <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
          <MousePointerClick className="h-4 w-4 text-[#0284C7]" />
          步驟 2：選取要處理的範圍
        </h3>
        <p className="mt-1 text-xs font-medium text-[#475569]">
          {hint ?? "把要處理的浮水印、文字或瑕疵完整圈起來，留一點邊距效果更好；選太大會把周圍有用的細節一起重建。"}
        </p>
      </div>

      <RegionSelector
        file={file}
        disabled={disabled}
        onMaskChange={(canvas, has) => {
          setMaskCanvas(canvas);
          setHasMask(has);
        }}
      />

      {!hasMask && (
        <p role="alert" className="rounded-xl border-2 border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-800">
          請先選取要處理的範圍：用畫筆塗抹、框框、套繩或圓圈圈出浮水印所在的位置，才能繼續。
        </p>
      )}

      <div className="flex flex-wrap gap-2.5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            disabled={disabled}
            className="flex min-h-11 items-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" /> 重新上傳
          </button>
        )}
        <button
          type="button"
          onClick={() => maskCanvas && onConfirm(maskCanvas)}
          disabled={disabled || !hasMask || !maskCanvas}
          title={!hasMask ? "請先選取要處理的範圍" : undefined}
          className="btn-shine flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 hover:bg-[#0369A1] disabled:opacity-40"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
