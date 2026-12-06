// 年繳與點數包的純函式（DOM-free，可在 Node 下單元測試）。
// 數字一律來自功能設定（src/lib/feature-settings.ts），這裡不寫死任何金額。
import type { CreditPack } from "./feature-settings";

/** 年繳訂閱的有效天數（365 天，與月繳 30 天對應）。 */
export const ANNUAL_DAYS = 365;

/** 計費月數夾限到 1–12；設定異常時用預設 10（送 2 個月）。 */
export function clampMonthsCharged(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 10;
  return Math.max(1, Math.min(12, Math.floor(n)));
}

/** 年繳價 = 月費 × 計費月數（預設 10，等於送 2 個月）。 */
export function annualPrice(monthlyPrice: number, monthsCharged: unknown): number {
  return Math.max(0, Math.floor(monthlyPrice)) * clampMonthsCharged(monthsCharged);
}

/** 年繳送的月數 = 12 − 計費月數。 */
export function freeMonths(monthsCharged: unknown): number {
  return 12 - clampMonthsCharged(monthsCharged);
}

/** 只留啟用且點數／金額都大於 0 的點數包（下架或金額異常的不顯示、不販售）。 */
export function activeCreditPacks(packs: CreditPack[] | null | undefined): CreditPack[] {
  return (packs ?? []).filter((p) => p && p.active && p.points > 0 && p.priceTwd > 0);
}

/**
 * 年繳 Price ID：管理員在後台功能設定填的優先，否則用環境變數，
 * 兩者都沒有回傳空字串（呼叫端據此回 503 誠實錯誤，絕不偽造付款）。
 */
export function resolveAnnualPriceId(
  priceIds: { professional?: string; ultimate?: string } | null | undefined,
  planSlug: string,
  env: Record<string, string | undefined>
): string {
  const fromSettings = planSlug === "ultimate" ? priceIds?.ultimate : priceIds?.professional;
  if (fromSettings && fromSettings.trim()) return fromSettings.trim();
  const fromEnv =
    planSlug === "ultimate" ? env.STRIPE_PRICE_ULTIMATE_ANNUAL : env.STRIPE_PRICE_PROFESSIONAL_ANNUAL;
  return (fromEnv ?? "").trim();
}

export type CheckoutInput =
  | { kind: "plan"; planSlug: string; billingPeriod: "monthly" | "annual" }
  | { kind: "pack"; packId: string };

/** 結帳請求驗證（純函式）：點數包與方案二選一，billingPeriod 只接受 monthly / annual。 */
export function validateCheckoutInput(
  body: unknown
): { ok: true; input: CheckoutInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "請求內容格式錯誤" };
  const b = body as Record<string, unknown>;
  if (typeof b.packId === "string" && b.packId.trim()) {
    return { ok: true, input: { kind: "pack", packId: b.packId.trim() } };
  }
  const planSlug = typeof b.planSlug === "string" ? b.planSlug.trim() : "";
  if (!planSlug) return { ok: false, error: "請選擇方案" };
  const billingPeriod =
    b.billingPeriod === undefined || b.billingPeriod === "monthly"
      ? "monthly"
      : b.billingPeriod === "annual"
        ? "annual"
        : null;
  if (billingPeriod === null) return { ok: false, error: "計費週期不正確" };
  return { ok: true, input: { kind: "plan", planSlug, billingPeriod } };
}
