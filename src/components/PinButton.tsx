// 收藏／取消收藏按鈕：放在工具卡片內（卡片本身是連結），
// 點按時攔截連結跳轉，只做收藏切換。功能關閉時不渲染。
"use client";
import { Star } from "lucide-react";
import { usePins } from "./usePins";

export function PinButton({ toolId }: { toolId: string }) {
  const { enabled, pins, toggle } = usePins();
  if (!enabled) return null;
  const pinned = pins.has(toolId);
  return (
    <button
      type="button"
      aria-label={pinned ? "取消收藏" : "收藏此工具"}
      title={pinned ? "取消收藏" : "收藏此工具"}
      aria-pressed={pinned}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(toolId);
      }}
      className={`flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-2 transition ${
        pinned
          ? "border-amber-300 bg-amber-50 text-amber-500"
          : "border-[#E2E8F0] bg-white text-[#94A3B8] hover:border-amber-300 hover:text-amber-500"
      }`}
    >
      <Star className="h-4 w-4" fill={pinned ? "currentColor" : "none"} />
    </button>
  );
}
