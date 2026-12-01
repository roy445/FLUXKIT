// 兌換代碼純規則（不碰 DB，測試可直接 import）：
// - 橫幅限時代碼的 systemSettings key
// - 與 POST /api/redeem 步驟 2–4 相同的可用性規則
export const FEATURED_REDEEM_CODE_SETTING_KEY = "featured_redeem_code_id";

export interface RedeemCodeUsability {
  isActive: boolean;
  expiresAt: Date | string | null;
  maxUses: number;
  usedCount: number;
}

/** 與 POST /api/redeem 步驟 2–4 相同的可用性規則。 */
export function isRedeemCodeUsable(code: RedeemCodeUsability, now = new Date()): boolean {
  if (!code.isActive) return false;
  if (code.expiresAt && new Date(code.expiresAt) < now) return false;
  if (code.maxUses > 0 && code.usedCount >= code.maxUses) return false;
  return true;
}
