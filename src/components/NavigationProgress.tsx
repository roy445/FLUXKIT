"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * 換頁頂部進度條：點了站內連結後立刻出現，讓使用者知道點按已受理、
 * 正在前往新頁面；路徑一切換就消失，8 秒還沒切換也自動消失。
 * 工具頁的 JS 量大、首訪載入要一段時間，沒有它時舊頁面會原地
 * 不動，使用者以為點了沒反應。
 * 進度條只長一次（0→90% 停住），絕不左右來回掃：舊版 1.1 秒無限
 * 循環滑動＋跳回，看起來像進度一直往前往後。
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const [navigating, setNavigating] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  // 路徑變了 = 換頁完成，收起進度條。
  useEffect(() => {
    setNavigating(false);
  }, [pathname]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.("a[href^='/']") as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      if (href.startsWith("/#") || href === pathname) return;
      if (a.target === "_blank" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      setNavigating(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setNavigating(false), 8000);
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.clearTimeout(timer.current);
    };
  }, [pathname]);

  if (!navigating) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-1 overflow-hidden bg-[#0284C7]/10"
      aria-hidden
    >
      <div className="nav-progress-bar h-full bg-[#0284C7]" />
    </div>
  );
}
