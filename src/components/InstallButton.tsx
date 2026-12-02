"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { INSTALL_PROMPT_WINDOW_KEY } from "@/lib/pwa-install";

// Install affordance: shows only when the browser fires beforeinstallprompt
// (i.e. the app is actually installable). Dismissal sticks for 7 days via
// localStorage — no nagging. Hidden entirely once installed.
const DISMISS_KEY = "fluxkit-install-dismissed-at";
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallButton() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    // Already running as an installed app — nothing to offer.
    if (window.matchMedia("(display-mode: standalone)").matches) return;
    try {
      const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0);
      if (dismissedAt && Date.now() - dismissedAt < DISMISS_COOLDOWN_MS) return;
    } catch {
      // Storage unavailable: still offer install.
    }
    // The event may have fired before this component mounted (hydration
    // race) — the beforeInteractive capture script stashed it on window.
    // Read it in a microtask so the state update is not a synchronous
    // setState inside the effect body (react-hooks/set-state-in-effect);
    // it still runs before any user interaction, and the initial render
    // stays identical to the server render (no hydration mismatch).
    const stashed = (window as unknown as Record<string, unknown>)[INSTALL_PROMPT_WINDOW_KEY] as
      | BeforeInstallPromptEvent
      | undefined;
    if (stashed) {
      queueMicrotask(() => {
        setDeferred(stashed);
        setHidden(false);
      });
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setHidden(false);
    };
    const onInstalled = () => {
      try {
        delete (window as unknown as Record<string, unknown>)[INSTALL_PROMPT_WINDOW_KEY];
      } catch {
        // Ignore.
      }
      setDeferred(null);
      setHidden(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors.
    }
    setHidden(true);
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    try {
      delete (window as unknown as Record<string, unknown>)[INSTALL_PROMPT_WINDOW_KEY];
    } catch {
      // Ignore.
    }
    if (outcome === "dismissed") dismiss();
    else setHidden(true);
    setDeferred(null);
  }, [deferred, dismiss]);

  if (hidden || !deferred) return null;
  return (
    <span className="flex items-center gap-1">
      <button
        type="button"
        onClick={install}
        className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2.5 text-xs font-black text-[#0369A1] transition hover:bg-[#E0F2FE]"
        title="安裝 FLUXKIT 桌面版"
      >
        <Download className="h-4 w-4" />
        <span>安裝 App</span>
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="不再顯示安裝提示"
        title="不再顯示"
        className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-[#94A3B8] transition hover:bg-[#F1F5F9] hover:text-[#475569]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
