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
// 排程管理正在進行中的主題排程 → 日期自動排程（萬聖節 10/1–10/31、
// 聖誕節 12/1–12/26、2027 農曆新年 2/1–2/20；管理員可在後台延長/
// 縮短窗口，見下方的排程覆寫）→ 預設主題。
// 舊選擇的 localStorage 鍵（fluxkit-festival-choice）由 provider 在
// 掛載時清除，見 FestivalThemeProvider。
export const FESTIVAL_CHOICE_STORAGE_KEY = "fluxkit-festival-choice";

// Date-based auto schedule, mirroring WEIYUEN.DEV: Halloween Oct 1–31,
// Christmas Dec 1–26, Lunar New Year 2027 Feb 1–20 (New Year's Eve
// 2027-02-05, New Year's Day 2027-02-06, Lantern Festival 2027-02-20 —
// verified dates), otherwise the default theme. Lunar New Year moves
// every year, so the 2028 window must be added separately when it comes
// (or set by the admin as a schedule override); the admin can always set
// any festival manually.
export function autoFestivalTheme(
  d: Date,
  overrides: FestivalScheduleOverrides = {},
): FestivalThemeKey {
  const iso = isoOfDate(d);
  for (const w of resolveFestivalWindows(d.getFullYear(), overrides)) {
    if (iso >= w.start && iso <= w.end) return w.key;
  }
  return "default";
}

// Resolve the effective theme: the admin-set server theme wins when it
// is a festival; otherwise the date-based schedule. `serverTheme` is
// null until /api/festival answers (or when the request fails) — the
// date rule fills that gap so decorations still render without a database.
// `overrides` are the admin-set schedule windows from /api/festival.
// `scheduledTheme` is the currently-active theme from 排程管理
// (src/lib/schedules): it sits between manual override and the date
// auto-schedule — manual still wins, schedule beats the built-in
// festival windows (e.g. 黑五 11/24–11/30, or 聖誕提前開始）.
export function resolveFestivalTheme(
  serverTheme: FestivalThemeKey | null,
  d: Date,
  overrides: FestivalScheduleOverrides = {},
  scheduledTheme: FestivalThemeKey | null = null,
): FestivalThemeKey {
  if (serverTheme && serverTheme !== "default") return serverTheme;
  if (scheduledTheme) return scheduledTheme;
  return autoFestivalTheme(d, overrides);
}

// ---------- 節慶排程（管理員可在後台調整，不用改程式） ----------
// 有排程窗口的節慶只有三個：萬聖節、聖誕節、農曆新年。其他主題
// （黑五、雙十、雙十一、跨年）沒有自動窗口，只能由管理員手動指定。
export type ScheduledFestivalKey = "halloween" | "christmas" | "lunar_new_year";
export const SCHEDULED_THEME_KEYS: ScheduledFestivalKey[] = [
  "halloween",
  "christmas",
  "lunar_new_year",
];

// 排程覆寫存在 systemSettings，key 就是這個。值是 { [theme]: { start, end } }，
// 日期是完整日期（YYYY-MM-DD），只對該覆寫的年份生效；沒有覆寫的年份
// 一律用預設窗口。覆寫只改「日期」，不改主題本身。
export const FESTIVAL_SCHEDULE_OVERRIDES_KEY = "festival_schedule_overrides";

export interface FestivalWindow {
  key: FestivalThemeKey;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
}

export type FestivalScheduleOverrides = Partial<
  Record<FestivalThemeKey, { start: string; end: string }>
>;

// 倒數顯示用的節慶短名（橫幅倒數藥丸、後台排程表共用）。
export const FESTIVAL_SHORT_NAMES: Record<FestivalThemeKey, string> = {
  default: "標準版",
  christmas: "聖誕節",
  lunar_new_year: "農曆新年",
  halloween: "萬聖節",
  black_friday: "黑色星期五",
  double_10: "雙十節",
  double_11: "雙十一",
  new_year: "跨年",
};

function isISODate(s: unknown): s is string {
  if (typeof s !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// 驗證並清理管理員傳入的排程覆寫：未知的主題、格式錯誤的日期、
// 開始晚於結束的窗口一律丟棄（不讓髒資料蓋掉預設排程）。
export function parseScheduleOverrides(value: unknown): FestivalScheduleOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: FestivalScheduleOverrides = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!SCHEDULED_THEME_KEYS.includes(key as ScheduledFestivalKey)) continue;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const { start, end } = raw as { start?: unknown; end?: unknown };
    if (!isISODate(start) || !isISODate(end) || start > end) continue;
    out[key as ScheduledFestivalKey] = { start, end };
  }
  return out;
}

// 某年的預設窗口。農曆新年每年移動，目前只定義了 2027 年
//（2/1–2/20）；2028 年的窗口要另外加上（或由管理員在後台用覆寫設定）。
export function defaultFestivalWindows(year: number): FestivalWindow[] {
  const windows: FestivalWindow[] = [
    { key: "halloween", start: `${year}-10-01`, end: `${year}-10-31` },
    { key: "christmas", start: `${year}-12-01`, end: `${year}-12-26` },
  ];
  if (year === 2027) {
    windows.push({ key: "lunar_new_year", start: "2027-02-01", end: "2027-02-20" });
  }
  return windows;
}

// 某年的有效窗口：該年份的覆寫取代預設窗口。
export function resolveFestivalWindows(
  year: number,
  overrides: FestivalScheduleOverrides = {},
): FestivalWindow[] {
  const windows = defaultFestivalWindows(year);
  for (const key of SCHEDULED_THEME_KEYS) {
    const o = overrides[key];
    if (!o) continue;
    if (Number(o.start.slice(0, 4)) !== year) continue;
    const win: FestivalWindow = { key, start: o.start, end: o.end };
    const idx = windows.findIndex((w) => w.key === key);
    if (idx >= 0) windows[idx] = win;
    else windows.push(win);
  }
  return windows;
}

// 本地日期 → YYYY-MM-DD（用本地年月日，不用 UTC，避免時區差一天）。
export function isoOfDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// 台北今天（Asia/Taipei）："2026-12-03"。伺服器在 UTC，訪客在台
// 灣——排程邊界（例如 12/26 午夜）必須用台北日期算，否則會差一天。
export function taipeiISODate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// YYYY-MM-DD → 本地午夜 Date（給 resolveFestivalTheme 等 Date 參數用）。
export function dateFromISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysBetween(aISO: string, bISO: string): number {
  const ms = Date.parse(`${bISO}T00:00:00Z`) - Date.parse(`${aISO}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

export interface FestivalScheduleRow {
  key: FestivalThemeKey;
  name: string;
  shortName: string;
  start: string;
  end: string;
  isOverridden: boolean;
  isActive: boolean;
}

// 後台排程表：萬聖節/聖誕節用今年，農曆新年用 2027 年（目前唯一
// 有定義的年份；管理員改覆寫的年份就能設定 2028 年的窗口）。
export function getFestivalSchedule(
  overrides: FestivalScheduleOverrides = {},
  today: Date = new Date(),
): FestivalScheduleRow[] {
  const iso = isoOfDate(today);
  const year = today.getFullYear();
  const rows: FestivalScheduleRow[] = [];
  for (const key of SCHEDULED_THEME_KEYS) {
    const winYear =
      key === "lunar_new_year"
        ? overrides.lunar_new_year
          ? Number(overrides.lunar_new_year.start.slice(0, 4))
          : 2027
        : year;
    const win = resolveFestivalWindows(winYear, overrides).find((w) => w.key === key);
    if (!win) continue;
    rows.push({
      key,
      name: FESTIVAL_THEMES[key].name,
      shortName: FESTIVAL_SHORT_NAMES[key],
      start: win.start,
      end: win.end,
      isOverridden: Boolean(overrides[key]),
      isActive: iso >= win.start && iso <= win.end,
    });
  }
  return rows;
}

export interface FestivalScheduleEvent {
  key: FestivalThemeKey;
  name: string;
  kind: "start" | "end";
  date: string; // YYYY-MM-DD
}

// 下一個排程邊界（開始或結束）：看今年與明年的窗口，取最近一個
// 不早於今天的邊界；今天正在進行中的窗口，其結束日也算（今天就是邊界）。
export function getNextScheduleEvent(
  d: Date,
  overrides: FestivalScheduleOverrides = {},
): FestivalScheduleEvent | null {
  const iso = isoOfDate(d);
  const year = d.getFullYear();
  const events: FestivalScheduleEvent[] = [];
  for (const y of [year, year + 1]) {
    for (const w of resolveFestivalWindows(y, overrides)) {
      if (w.start >= iso) {
        events.push({ key: w.key, name: FESTIVAL_THEMES[w.key].name, kind: "start", date: w.start });
      }
      if (w.end >= iso) {
        events.push({ key: w.key, name: FESTIVAL_THEMES[w.key].name, kind: "end", date: w.end });
      }
    }
  }
  events.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "end" ? -1 : 1,
  );
  return events[0] ?? null;
}

export type FestivalCountdown =
  | { state: "active"; label: string; daysLeft: number; end: string }
  | { state: "upcoming"; label: string; daysUntilStart: number; start: string };

// 節慶倒數：進行中算到窗口結束（還剩幾天；0 表示今天是最後一天），
// 未開始算到下一個窗口開始。只對有排程窗口的節慶有倒數；沒有窗口
//（例如手動指定的黑五、雙十一）就不顯示。end / start 是窗口的 ISO
// 日期，頁尾主題指示（目前主題：聖誕節（至 12/26））用它顯示結束日。
export function getFestivalCountdown(
  d: Date,
  themeKey: FestivalThemeKey,
  overrides: FestivalScheduleOverrides = {},
): FestivalCountdown | null {
  if (!SCHEDULED_THEME_KEYS.includes(themeKey as ScheduledFestivalKey)) return null;
  const iso = isoOfDate(d);
  const year = d.getFullYear();
  const label = FESTIVAL_SHORT_NAMES[themeKey];
  const windows: FestivalWindow[] = [];
  for (const y of [year, year + 1]) {
    windows.push(
      ...resolveFestivalWindows(y, overrides).filter((w) => w.key === themeKey),
    );
  }
  for (const w of windows) {
    if (iso >= w.start && iso <= w.end) {
      return { state: "active", label, daysLeft: daysBetween(iso, w.end), end: w.end };
    }
  }
  const next = windows.find((w) => w.start > iso);
  if (next) return { state: "upcoming", label, daysUntilStart: daysBetween(iso, next.start), start: next.start };
  return null;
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
    bannerMessage: "💎 FLUXKIT 點數永久累積不歸零！全平台支援 66 個真實檔案處理工具",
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
