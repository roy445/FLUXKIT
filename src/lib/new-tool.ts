// 新功能標籤的唯一判斷（2026-12-14 Wei 規則：「新功能標籤持續2週」）。
// 以前是登錄檔裡的靜態 isNew 布林，標了就永遠不會消失；現在改用工具的
// 上線日期 addedAt（台北日期）即時計算，過期自動消失，不需要有人記得拿掉。
//
// 邊界定義（寫死在這裡，測試也以此為準）：
//   上線日當天算第 0 天；上線後第 windowDays 天（含）仍顯示標籤；
//   第 windowDays + 1 天起消失。預設 windowDays = 14（2 週），
//   例如 12/1 上線的工具顯示到 12/15（含），12/16 起不再標新。
//   沒有 addedAt、日期格式錯誤、或上線日還沒到（未來日期）一律不是新功能。
// 天數管理員可在 /admin/features 第 18 區調整（feature_new_tool_label，
// 含總開關）；前端經 /api/features/public 讀取，讀不到時用程式預設值。
import type { ToolDef } from "./tools";
import { taipeiDateString } from "./taipei";
import { DEFAULT_NEW_TOOL_LABEL } from "./feature-settings";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" → UTC 午夜毫秒；格式錯誤回傳 null。 */
function parseDateOnly(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // 擋掉 2026-02-30 這種會被 Date.UTC 自動進位的假日期。
  const d = new Date(t);
  if (
    d.getUTCFullYear() !== Number(m[1]) ||
    d.getUTCMonth() !== Number(m[2]) - 1 ||
    d.getUTCDate() !== Number(m[3])
  ) {
    return null;
  }
  return t;
}

/**
 * 工具現在是否還算「新功能」。
 * @param tool      工具定義（只看 addedAt）
 * @param windowDays 標籤持續天數（管理員設定；預設 14 = 2 週）
 * @param today     台北今天 YYYY-MM-DD（測試可注入；預設即時計算）
 */
export function isNewTool(
  tool: Pick<ToolDef, "addedAt">,
  windowDays: number = DEFAULT_NEW_TOOL_LABEL.windowDays,
  today: string = taipeiDateString(),
): boolean {
  if (!tool.addedAt) return false;
  const added = parseDateOnly(tool.addedAt);
  const now = parseDateOnly(today);
  if (added === null || now === null) return false;
  const ageDays = Math.round((now - added) / DAY_MS);
  return ageDays >= 0 && ageDays <= windowDays;
}
