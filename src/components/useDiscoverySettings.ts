// 客戶端讀取探索功能開關（/api/discovery-settings）：模組層快取＋
// 單一進行中請求，頁首與快速搜尋共用，不會每掛載一次就多打一次。
// loaded 為 false 時呼叫端不顯示任何受開關控制的 UI（關閉時絕對不出現）；
// 請求失敗時用程式預設值（全部開啟），避免一次 API 抖動就關掉功能。
"use client";
import { useEffect, useState } from "react";

export interface DiscoverySettings {
  quickSearchEnabled: boolean;
  mobilePointsChipEnabled: boolean;
  jobNotificationsEnabled: boolean;
}

export const DEFAULT_DISCOVERY_SETTINGS: DiscoverySettings = {
  quickSearchEnabled: true,
  mobilePointsChipEnabled: true,
  jobNotificationsEnabled: true,
};

let cached: DiscoverySettings | null = null;
let inflight: Promise<DiscoverySettings> | null = null;

export function fetchDiscoverySettings(): Promise<DiscoverySettings> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch("/api/discovery-settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) =>
        d
          ? {
              quickSearchEnabled: d.quickSearchEnabled !== false,
              mobilePointsChipEnabled: d.mobilePointsChipEnabled !== false,
              jobNotificationsEnabled: d.jobNotificationsEnabled !== false,
            }
          : { ...DEFAULT_DISCOVERY_SETTINGS },
      )
      .catch(() => ({ ...DEFAULT_DISCOVERY_SETTINGS }))
      .then((s) => {
        cached = s;
        return s;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function useDiscoverySettings(): { settings: DiscoverySettings; loaded: boolean } {
  const [settings, setSettings] = useState<DiscoverySettings>(DEFAULT_DISCOVERY_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchDiscoverySettings().then((s) => {
      if (!alive) return;
      setSettings(s);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return { settings, loaded };
}
