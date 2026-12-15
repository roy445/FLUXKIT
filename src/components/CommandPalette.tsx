// Ctrl+K 快速搜尋選單：全域 Cmd/Ctrl+K 開啟，模糊比對 100 個工具
//（名稱＋分類＋英文 id，見 src/lib/quick-search.ts），上下鍵選擇、
// Enter 前往工具頁、Esc／點遮罩關閉。頁首搜尋按鈕用
// fluxkit:open-command-palette 事件開啟（觸控裝置沒有鍵盤）。
// feature_quick_search 關閉時不掛載、不監聽、不顯示。
"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { TOOLS, CATEGORY_LABEL } from "@/lib/tools";
import { searchTools } from "@/lib/quick-search";
import { useDiscoverySettings } from "./useDiscoverySettings";
import { useAiTokenMinPoints } from "./token-pricing-ui";

const MAX_RESULTS = 8;

export function CommandPalette() {
  const { settings, loaded } = useDiscoverySettings();
  const tokenMinPoints = useAiTokenMinPoints();
  const enabled = loaded && settings.quickSearchEnabled;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const results = useMemo(() => searchTools(query).slice(0, MAX_RESULTS), [query]);
  const totalCount = useMemo(
    () => (query.trim() ? searchTools(query).length : TOOLS.length),
    [query],
  );

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setSelected(0);
  }, []);

  const goTo = useCallback(
    (index: number) => {
      const tool = results[index];
      if (!tool) return;
      close();
      router.push(`/tools/${tool.category}/${tool.id}`);
    },
    [results, close, router],
  );

  // 全域快捷鍵：Cmd/Ctrl+K 開關；只在功能開啟時監聽。
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpenEvent = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("fluxkit:open-command-palette", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("fluxkit:open-command-palette", onOpenEvent);
    };
  }, [enabled]);

  // 開啟時聚焦輸入框、鎖住背景捲動、Esc 關閉。
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  // 查詢改變時選取回到第一項。
  useEffect(() => {
    setSelected(0);
  }, [query]);

  if (!enabled) return null;
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="搜尋工具"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center gap-2 border-b border-[#E2E8F0] px-4">
          <Search className="h-4 w-4 shrink-0 text-[#64748B]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelected((s) => (results.length ? (s + 1) % results.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelected((s) =>
                  results.length ? (s - 1 + results.length) % results.length : 0,
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                goTo(selected);
              }
            }}
            placeholder="搜尋工具，例如「壓縮」「字幕」…"
            aria-label="搜尋工具"
            className="h-12 min-w-0 flex-1 bg-transparent text-sm font-bold text-[#0F172A] outline-none placeholder:text-[#94A3B8]"
          />
          <button
            onClick={close}
            aria-label="關閉搜尋"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {results.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-sm font-bold text-[#0F172A]">
              找不到「{query.trim()}」相關工具
            </p>
            <button
              onClick={() => {
                close();
                router.push("/tools?q=" + encodeURIComponent(query.trim()));
              }}
              className="mt-2 text-sm font-bold text-[#0284C7] underline"
            >
              前往工具總覽搜尋
            </button>
          </div>
        ) : (
          <ul className="max-h-[50vh] overflow-y-auto p-2" role="listbox" aria-label="搜尋結果">
            {results.map((tool, i) => (
              <li key={tool.id}>
                <button
                  onMouseEnter={() => setSelected(i)}
                  onClick={() => goTo(i)}
                  role="option"
                  aria-selected={i === selected}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    i === selected ? "bg-[#E0F2FE]" : "hover:bg-[#F8FAFC]"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-black text-[#0F172A]">
                        {tool.name}
                      </span>
                      {tool.isAi && (
                        <span className="shrink-0 rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-black text-violet-700">
                          AI
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs font-semibold text-[#64748B]">
                      {CATEGORY_LABEL[tool.category]}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-black text-[#0369A1]">
                    {tool.tokenPricing
                      ? `${tokenMinPoints} 點起`
                      : tool.creditCost === 0
                        ? "免費"
                        : `${tool.creditCost} 點`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-between border-t border-[#F1F5F9] px-4 py-2 text-[11px] font-semibold text-[#94A3B8]">
          <span>↑↓ 選擇 · Enter 開啟 · Esc 關閉</span>
          <span>
            {query.trim()
              ? `找到 ${totalCount} 個工具`
              : `共 ${TOOLS.length} 個工具`}
          </span>
        </div>
      </div>
    </div>
  );
}
