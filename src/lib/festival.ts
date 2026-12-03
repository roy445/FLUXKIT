export type FestivalThemeKey =
  | "default"
  | "christmas"
  | "lunar_new_year"
  | "halloween"
  | "black_friday"
  | "double_10"
  | "double_11"
  | "new_year";

// 主題由管理員決定（後台 → 活動管理 → /api/festival），訪客不能切換。
// 2026-12-01 起移除訪客選擇器：舊版存在 localStorage 的選擇一律忽略，
// 避免殘留選擇蓋過管理員設定。解析順序：管理員設定的伺服器主題 →
// 日期自動排程（萬聖節 10/1–10/31、聖誕節 12/1–12/26、2027 農曆新年
// 2/1–2/20）→ 預設主題。舊選擇的 localStorage 鍵（fluxkit-festival-choice）由 provider 在
// 掛載時清除，見 FestivalThemeProvider。
export const FESTIVAL_CHOICE_STORAGE_KEY = "fluxkit-festival-choice";

// Date-based auto schedule, mirroring WEIYUEN.DEV: Halloween Oct 1–31,
// Christmas Dec 1–26, Lunar New Year 2027 Feb 1–20 (New Year's Eve
// 2027-02-05, New Year's Day 2027-02-06, Lantern Festival 2027-02-20 —
// verified dates), otherwise the default theme. Lunar New Year moves
// every year, so the 2028 window must be added separately when it comes;
// the admin can always set any festival manually.
export function autoFestivalTheme(d: Date): FestivalThemeKey {
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  if (month === 10) return "halloween";
  if (month === 12 && day <= 26) return "christmas";
  if (year === 2027 && month === 2 && day >= 1 && day <= 20) return "lunar_new_year";
  return "default";
}

// Resolve the effective theme: the admin-set server theme wins when it
// is a festival; otherwise the date-based schedule. `serverTheme` is
// null until /api/festival answers (or when the request fails) — the
// date rule fills that gap so decorations still render without a database.
export function resolveFestivalTheme(
  serverTheme: FestivalThemeKey | null,
  d: Date,
): FestivalThemeKey {
  if (serverTheme && serverTheme !== "default") return serverTheme;
  return autoFestivalTheme(d);
}

export interface FestivalThemeConfig {
  key: FestivalThemeKey;
  name: string;
  subtitle: string;
  tag: string;
  badgeBg: string;
  bannerGradient: string;
  bannerMessage: string;
  accentColor: string;
  promoCode: string;
  promoCredits: number;
  promoDiscount: string;
  hasSnow: boolean;
  hasLanterns: boolean;
  hasBats: boolean;
  hasFireworks: boolean;
  hasConfetti: boolean;
  mascotHat: "santa" | "new_year" | "witch" | "party" | "none";
}

export const FESTIVAL_THEMES: Record<FestivalThemeKey, FestivalThemeConfig> = {
  default: {
    key: "default",
    name: "標準簡約科技",
    subtitle: "清新白藍 · 高對比現代設計",
    tag: "經典版",
    badgeBg: "bg-blue-100 text-blue-800",
    bannerGradient: "from-[#0284C7] via-[#0369A1] to-[#7C3AED]",
    bannerMessage: "💎 FLUXKIT 點數永久累積不歸零！全平台支援 50+ 真實檔案處理工具",
    accentColor: "#0284C7",
    promoCode: "FLUXKIT2026",
    promoCredits: 100,
    promoDiscount: "新用戶免信用卡領 50 點",
    hasSnow: false,
    hasLanterns: false,
    hasBats: false,
    hasFireworks: false,
    hasConfetti: false,
    mascotHat: "none",
  },
  christmas: {
    key: "christmas",
    name: "聖誕狂歡節 (Christmas)",
    subtitle: "浪漫飄雪 · 聖誕紅綠金 · 佳節暖心大特惠",
    tag: "聖誕限定",
    badgeBg: "bg-red-100 text-red-800",
    // 金色佔比提高（2026-12-03）：中段由綠改為亮金 #D4AF37，尾段改為
    // 深綠 #166534——紅→亮金→深綠，金色是視覺中段、佔比最大。
    bannerGradient: "from-[#DC2626] via-[#D4AF37] to-[#166534]",
    bannerMessage: "🎄【Merry Christmas!】聖誕飄雪慶典！輸入代碼【XMAS2026】立領 150 點聖誕禮金！",
    accentColor: "#DC2626",
    promoCode: "XMAS2026",
    promoCredits: 150,
    promoDiscount: "全站 PRO 旗艦工具聖誕限時特惠",
    hasSnow: true,
    hasLanterns: false,
    hasBats: false,
    hasFireworks: false,
    hasConfetti: true,
    mascotHat: "santa",
  },
  lunar_new_year: {
    key: "lunar_new_year",
    name: "新春迎福過年 (Lunar New Year)",
    subtitle: "喜慶大紅金 · 迎春開運紅包 · 龍騰新歲",
    tag: "新春限定",
    badgeBg: "bg-amber-100 text-amber-900",
    bannerGradient: "from-[#B91C1C] via-[#DC2626] to-[#D97706]",
    bannerMessage: "🏮【吉祥如意】新春迎福大拜年！輸入代碼【LNY888】立享 168 點開運大紅包！",
    accentColor: "#B91C1C",
    promoCode: "LNY888",
    promoCredits: 168,
    promoDiscount: "新春開運大紅包，點數永久有效",
    hasSnow: false,
    hasLanterns: true,
    hasBats: false,
    hasFireworks: true,
    hasConfetti: true,
    mascotHat: "new_year",
  },
  halloween: {
    key: "halloween",
    name: "萬聖奇幻夜 (Halloween)",
    subtitle: "神秘魔幻紫橘 · 南瓜幽靈 · 不給糖就搗蛋",
    tag: "萬聖限定",
    badgeBg: "bg-purple-100 text-purple-900",
    bannerGradient: "from-[#EA580C] via-[#7C3AED] to-[#1E1B4B]",
    bannerMessage: "🎃【Trick or Treat!】萬聖奇幻之夜！輸入代碼【SPOOKY】立即領取 120 點魔法糖果！",
    accentColor: "#EA580C",
    promoCode: "SPOOKY",
    promoCredits: 120,
    promoDiscount: "萬聖狂歡夜，夜間處理點數 5 折",
    hasSnow: false,
    hasLanterns: false,
    hasBats: true,
    hasFireworks: false,
    hasConfetti: false,
    mascotHat: "witch",
  },
  black_friday: {
    key: "black_friday",
    name: "黑色星期五 (Black Friday)",
    subtitle: "黑金極致奢華 · 狂殺封頂折扣 · 終極特惠",
    tag: "年度最大檔",
    badgeBg: "bg-yellow-100 text-yellow-900",
    bannerGradient: "from-[#0F172A] via-[#1E293B] to-[#F59E0B]",
    bannerMessage: "⚡【BLACK FRIDAY SALE】年度最大檔期！輸入代碼【BLKFRIDAY】兌換 200 點狂歡金！",
    accentColor: "#F59E0B",
    promoCode: "BLKFRIDAY",
    promoCredits: 200,
    promoDiscount: "年度終極特惠，全站訂閱首月半價",
    hasSnow: false,
    hasLanterns: false,
    hasBats: false,
    hasFireworks: false,
    hasConfetti: true,
    mascotHat: "party",
  },
  double_10: {
    key: "double_10",
    name: "雙十國慶慶典 (Double 10)",
    subtitle: "國慶藍白紅光輝 · 盛大歡騰 · 國慶加碼",
    tag: "國慶限定",
    badgeBg: "bg-blue-100 text-blue-900",
    bannerGradient: "from-[#1D4ED8] via-[#DC2626] to-[#0284C7]",
    bannerMessage: "🇹🇼【光輝雙十】國慶歡騰加碼！輸入代碼【ROC1010】現領 100 點國慶賀禮！",
    accentColor: "#1D4ED8",
    promoCode: "ROC1010",
    promoCredits: 100,
    promoDiscount: "雙十假期全功能加碼贈點",
    hasSnow: false,
    hasLanterns: false,
    hasBats: false,
    hasFireworks: true,
    hasConfetti: true,
    mascotHat: "party",
  },
  double_11: {
    key: "double_11",
    name: "雙11 購物狂歡節 (11.11)",
    subtitle: "全民瘋搶 · 點數翻倍 · 5折狂歡盛典",
    tag: "狂歡購物節",
    badgeBg: "bg-pink-100 text-pink-900",
    bannerGradient: "from-[#E11D48] via-[#C026D3] to-[#F97316]",
    bannerMessage: "🛍️【雙11狂歡節】年度剁手慶典！輸入代碼【DOUBLE11】領取 111 點購物禮金！",
    accentColor: "#E11D48",
    promoCode: "DOUBLE11",
    promoCredits: 111,
    promoDiscount: "雙十一全站工具點數直接對折",
    hasSnow: false,
    hasLanterns: false,
    hasBats: false,
    hasFireworks: true,
    hasConfetti: true,
    mascotHat: "party",
  },
  new_year: {
    key: "new_year",
    name: "跨年元旦迎新 (New Year 2026)",
    subtitle: "燦爛煙火 · 香檳金色 · 跨年倒數新起點",
    tag: "跨年迎新",
    badgeBg: "bg-amber-100 text-amber-900",
    bannerGradient: "from-[#7C3AED] via-[#2563EB] to-[#F59E0B]",
    bannerMessage: "🎆【Happy New Year!】跨年倒數璀璨迎新！輸入代碼【NEWYEAR2026】領取 202.6 點元旦金！",
    accentColor: "#7C3AED",
    promoCode: "NEWYEAR2026",
    promoCredits: 202,
    promoDiscount: "新年新氣象，點數終身累積無期限",
    hasSnow: true,
    hasLanterns: false,
    hasBats: false,
    hasFireworks: true,
    hasConfetti: true,
    mascotHat: "party",
  },
};
