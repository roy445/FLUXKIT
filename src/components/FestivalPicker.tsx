// Tiny festival theme picker for the site header. Lets visitors choose
// Auto (date-based schedule) / Christmas / Halloween / Default; the
// choice is persisted in localStorage by FestivalThemeProvider and drives
// the decorations, the timed code layer and the app-chrome palette only —
// the campaign banner keeps its server config (its promo codes are real
// and tied to the actual festival). Kept small and out of the way of the
// tool workspaces.
"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Ghost, Sparkles, Sun, TreePine } from "lucide-react";
import { useFestivalTheme } from "./FestivalThemeProvider";
import type { FestivalThemeChoice } from "@/lib/festival";

export const FESTIVAL_PICKER_OPTIONS: {
  key: FestivalThemeChoice;
  label: string;
  icon: typeof Sparkles;
}[] = [
  { key: "auto", label: "自動", icon: Sparkles },
  { key: "christmas", label: "聖誕", icon: TreePine },
  { key: "halloween", label: "萬聖", icon: Ghost },
  { key: "default", label: "預設", icon: Sun },
];

export function FestivalPicker() {
  const { choice, setChoice } = useFestivalTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open ]);

  const current = FESTIVAL_PICKER_OPTIONS.find((o) => o.key === choice) ?? FESTIVAL_PICKER_OPTIONS[0];
  const CurrentIcon = current.icon;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="節慶主題"
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border-2 border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-bold text-[#334155] transition hover:border-[#0284C7] hover:text-[#0284C7]"
      >
        <CurrentIcon className="h-4 w-4 text-[#0284C7]" />
        <span className="hidden sm:inline">節慶：{current.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-[#64748B] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-44 rounded-2xl border-2 border-[#E2E8F0] bg-white p-1.5 shadow-xl"
        >
          {FESTIVAL_PICKER_OPTIONS.map((o) => {
            const Icon = o.icon;
            const active = o.key === choice;
            return (
              <button
                key={o.key}
                role="menuitem"
                type="button"
                onClick={() => {
                  setChoice(o.key);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${
                  active
                    ? "bg-[#E0F2FE] text-[#0284C7]"
                    : "text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0284C7]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>
                  {o.label}
                  {o.key === "auto" ? "（依日期）" : ""}
                </span>
                {active && <span className="ml-auto text-[#0284C7]">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
