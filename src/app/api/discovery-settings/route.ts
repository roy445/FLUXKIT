// 公開的探索功能開關：頁首與快速搜尋在客戶端讀這裡，決定要不要顯示
// Ctrl+K 選單、手機點數 chip、通知鈴鐺。不需登入（只回傳三個布林值，
// 不含任何使用者資料）。設定一律經由 src/lib/feature-settings.ts 的
// getter 讀取；DB 沒有該 key 或 DB 連不上時用程式預設值（全部開啟），
// 功能不會因此壞掉。
import { NextResponse } from "next/server";
import {
  DEFAULT_JOB_NOTIFICATIONS,
  DEFAULT_MOBILE_POINTS_CHIP,
  DEFAULT_QUICK_SEARCH,
} from "@/lib/feature-settings";
import {
  getJobNotificationsSettings,
  getMobilePointsChipSettings,
  getQuickSearchSettings,
} from "@/lib/feature-settings-server";

export async function GET() {
  try {
    const [quickSearch, mobilePointsChip, jobNotifications] = await Promise.all([
      getQuickSearchSettings(),
      getMobilePointsChipSettings(),
      getJobNotificationsSettings(),
    ]);
    return NextResponse.json({
      quickSearchEnabled: quickSearch.enabled === true,
      mobilePointsChipEnabled: mobilePointsChip.enabled === true,
      jobNotificationsEnabled: jobNotifications.enabled === true,
    });
  } catch {
    return NextResponse.json({
      quickSearchEnabled: DEFAULT_QUICK_SEARCH.enabled,
      mobilePointsChipEnabled: DEFAULT_MOBILE_POINTS_CHIP.enabled,
      jobNotificationsEnabled: DEFAULT_JOB_NOTIFICATIONS.enabled,
    });
  }
}
