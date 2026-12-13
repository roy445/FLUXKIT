import { NextResponse } from "next/server";
import { ensureSeed } from "@/lib/seed";
import {
  getSubtitleTranslationSettings,
  getAnnualBillingSettings,
  getCreditPacksSettings,
  getPhotoTemplatesSettings,
  getPhotoCollageSettings,
  getNewToolLabelSettings,
} from "@/lib/feature-settings-server";
import { activeCreditPacks } from "@/lib/billing";

// 公開設定（給定價頁與字幕工具讀取）：只含前端需要的公開欄位。
// 絕不回傳 Stripe Price ID（結帳由伺服器端解析）與翻譯模型 ID（僅管理員後台可見）。
export async function GET() {
  await ensureSeed();
  const [sub, annual, packs, photoTemplates, photoCollage, newToolLabel] = await Promise.all([
    getSubtitleTranslationSettings(),
    getAnnualBillingSettings(),
    getCreditPacksSettings(),
    getPhotoTemplatesSettings(),
    getPhotoCollageSettings(),
    getNewToolLabelSettings(),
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
    photoTemplates: {
      enabled: photoTemplates.enabled,
      pricePoints: photoTemplates.pricePoints,
      templates: photoTemplates.templates
        .filter((t) => t.active)
        .map((t) => ({ id: t.id, name: t.name })),
    },
    photoCollage: {
      enabled: photoCollage.enabled,
      basePricePoints: photoCollage.basePricePoints,
      perPhotoPoints: photoCollage.perPhotoPoints,
      templates: photoCollage.templates
        .filter((t) => t.active)
        .map((t) => ({ id: t.id, name: t.name })),
    },
    // 新功能標籤：會員首頁「新功能」區與標籤天數（預設上線後 14 天）。
    newToolLabel: { enabled: newToolLabel.enabled, windowDays: newToolLabel.windowDays },
  });
}
