// 節慶禮物外觀：只換「看起來像什麼」，不換獎勵。
// 依已解析的節慶主題（FestivalThemeProvider 的 themeKey，唯一真相來源）
// 決定掉落物品：聖誕節 → 禮物盒，萬聖節 → 南瓜，農曆新年 → 紅包，
// 其他／無節慶 → 禮物盒。獎勵表（固定 100 點＋PRO 3 天、9 檔機率池）
// 與兩段話完全不受節慶影響。
// 注意：所有 Tailwind class 都寫成完整字串（不可用變數拼接），
// 否則編譯器掃不到就不會產生對應樣式。
import type { FestivalThemeKey } from "./festival";

export type GiftVariant = "gift" | "pumpkin" | "envelope";

export interface GiftVariantVisual {
  variant: GiftVariant;
  /** 掉落／展示的物品 emoji */
  itemEmoji: string;
  /** 物品名稱：禮物／南瓜／紅包 */
  itemName: string;
  /** 活動標題：聖誕禮物／萬聖節禮物／新春紅包 */
  title: string;
  /** 英文小標 */
  eyebrow: string;
  /** 掉落中的主文案 */
  fallingText: string;
  /** 掉落完成的主文案 */
  revealedText: string;
  /** 光暈（radial-gradient 內圈，漸漸變大那道光） */
  glow: string;
  /** 掉落區背景漸層（完整 class） */
  stageGradient: string;
  /** 卡片邊框（完整 class） */
  cardBorder: string;
  /** 卡片淺底色（完整 class） */
  cardTint: string;
  /** 主按鈕（完整 class，含 hover） */
  accentButton: string;
  /** 強調字色（完整 class） */
  accentText: string;
  /** 小標籤底色＋字色（完整 class） */
  labelChip: string;
  /** 頁面 eyebrow 膠囊（完整 class） */
  eyebrowClass: string;
}

export function giftVariantForTheme(
  themeKey: FestivalThemeKey | string | null | undefined,
): GiftVariant {
  if (themeKey === "halloween") return "pumpkin";
  if (themeKey === "lunar_new_year") return "envelope";
  return "gift";
}

export const GIFT_VARIANT_VISUALS: Record<GiftVariant, GiftVariantVisual> = {
  gift: {
    variant: "gift",
    itemEmoji: "🎁",
    itemName: "禮物",
    title: "聖誕禮物",
    eyebrow: "CHRISTMAS GIFT",
    fallingText: "禮物從天上掉下來了…",
    revealedText: "叮！禮物出現了 ✨",
    glow: "radial-gradient(circle, rgba(253,230,138,0.95) 0%, rgba(253,230,138,0.35) 45%, transparent 70%)",
    stageGradient: "bg-gradient-to-b from-[#0F172A] via-[#14532D] to-[#14532D]",
    cardBorder: "border-[#FDE68A]",
    cardTint: "bg-[#FEF3C7]",
    accentButton: "bg-[#DC2626] hover:bg-[#B91C1C]",
    accentText: "text-[#DC2626]",
    labelChip: "bg-[#FEF3C7] text-[#B45309]",
    eyebrowClass: "bg-[#FEE2E2] text-[#DC2626]",
  },
  pumpkin: {
    variant: "pumpkin",
    itemEmoji: "🎃",
    itemName: "南瓜",
    title: "萬聖節禮物",
    eyebrow: "HALLOWEEN GIFT",
    fallingText: "南瓜從天上掉下來了…",
    revealedText: "叮！南瓜出現了 ✨",
    glow: "radial-gradient(circle, rgba(251,146,60,0.95) 0%, rgba(251,146,60,0.35) 45%, transparent 70%)",
    stageGradient: "bg-gradient-to-b from-[#1C1917] via-[#7C2D12] to-[#7C2D12]",
    cardBorder: "border-[#FDBA74]",
    cardTint: "bg-[#FFF7ED]",
    accentButton: "bg-[#EA580C] hover:bg-[#C2410C]",
    accentText: "text-[#EA580C]",
    labelChip: "bg-[#FFEDD5] text-[#9A3412]",
    eyebrowClass: "bg-[#FFEDD5] text-[#C2410C]",
  },
  envelope: {
    variant: "envelope",
    itemEmoji: "🧧",
    itemName: "紅包",
    title: "新春紅包",
    eyebrow: "LUNAR NEW YEAR GIFT",
    fallingText: "紅包從天上掉下來了…",
    revealedText: "叮！紅包出現了 ✨",
    glow: "radial-gradient(circle, rgba(252,211,77,0.95) 0%, rgba(220,38,38,0.4) 45%, transparent 70%)",
    stageGradient: "bg-gradient-to-b from-[#1C1917] via-[#7F1D1D] to-[#7F1D1D]",
    cardBorder: "border-[#FCA5A5]",
    cardTint: "bg-[#FEF2F2]",
    accentButton: "bg-[#B91C1C] hover:bg-[#991B1B]",
    accentText: "text-[#B91C1C]",
    labelChip: "bg-[#FEE2E2] text-[#991B1B]",
    eyebrowClass: "bg-[#FEE2E2] text-[#B91C1C]",
  },
};

/** 主題 → 該節慶的禮物外觀；未知主題一律回禮物盒。 */
export function giftVisualForTheme(
  themeKey: FestivalThemeKey | string | null | undefined,
): GiftVariantVisual {
  return GIFT_VARIANT_VISUALS[giftVariantForTheme(themeKey)];
}
