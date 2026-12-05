// 兌換代碼共用邏輯：橫幅限時代碼（featured code）與可用性檢查。
// 限時代碼的指定方式：管理員在「活動管理 → 兌換代碼管理」把某個代碼
// 設為「橫幅限時代碼」，其 id 存在 systemSettings（key 見
// redeem-rules.ts），不需要改 redeem_codes 表結構（沿用節慶禮物的
// systemSettings 模式）。
// 橫幅只顯示「真的能兌換」的代碼：isActive、未過期、未達使用上限三項
// 與 POST /api/redeem 相同的檢查；任一項不符就當作沒有代碼，橫幅只
// 顯示一般節慶文案，絕不顯示假代碼或無法兌換的代碼。
import { db } from "@/db";
import { redeemCodes, systemSettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  FEATURED_REDEEM_CODE_SETTING_KEY,
  isRedeemCodeUsable,
} from "./redeem-rules";
import { getScheduledFeaturedCode } from "./schedules-server";

export { FEATURED_REDEEM_CODE_SETTING_KEY, isRedeemCodeUsable } from "./redeem-rules";

export interface FeaturedRedeemCode {
  code: string;
  credits: number;
}

/**
 * 讀取管理員指定的橫幅限時代碼；找不到、被取消指定、或已無法兌換時
 * 回傳 null（橫幅隱藏代碼行）。任何 DB 錯誤也回傳 null，絕不讓橫幅
 * 本身因為這個查詢而壞掉。
 * 優先順序：進行中的「橫幅顯示」兌換排程（時間到自動換碼、時間過了
 * 自動下架）→ 管理員手動指定的代碼。
 */
export async function getFeaturedRedeemCode(): Promise<FeaturedRedeemCode | null> {
  const scheduled = await getScheduledFeaturedCode();
  if (scheduled) return scheduled;
  try {
    const settingRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, FEATURED_REDEEM_CODE_SETTING_KEY))
      .limit(1);
    const codeId = settingRows[0]?.value;
    if (typeof codeId !== "string" || !codeId) return null;
    const rows = await db.select().from(redeemCodes).where(eq(redeemCodes.id, codeId)).limit(1);
    if (!rows.length) return null;
    const target = rows[0];
    if (!isRedeemCodeUsable(target)) return null;
    return { code: target.code, credits: target.credits };
  } catch {
    return null;
  }
}
