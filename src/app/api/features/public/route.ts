import { NextResponse } from "next/server";
import { ensureSeed } from "@/lib/seed";
import {
  getSubtitleTranslationSettings,
  getAnnualBillingSettings,
  getCreditPacksSettings,
} from "@/lib/feature-settings-server";
import { activeCreditPacks } from "@/lib/billing";

// 公開設定（給定價頁與字幕工具讀取）：只含前端需要的公開欄位。
// 絕不回傳 Stripe Price ID（結帳由伺服器端解析）與翻譯模型 ID（僅管理員後台可見）。
export async function GET() {
  await ensureSeed();
  const [sub, annual, packs] = await Promise.all([
    getSubtitleTranslationSettings(),
    getAnnualBillingSettings(),
    getCreditPacksSettings(),
  ]);
  return NextResponse.json({
    subtitleTranslation: { enabled: sub.enabled, pricePoints: sub.pricePoints },
    annualBilling: { enabled: annual.enabled, monthsCharged: annual.monthsCharged },
    creditPacks: {
      enabled: packs.enabled,
      packs: activeCreditPacks(packs.packs).map((p) => ({
        id: p.id,
        points: p.points,
        priceTwd: p.priceTwd,
      })),
    },
  });
}
