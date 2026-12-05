// 活動排程純規則（不碰 DB，測試可直接 import）：
// - 排程型別與 payload 驗證
// - 台北牆上時間 ⇄ UTC 轉換（台灣 UTC+8、無日光節約）
// - 排程狀態（即將開始／進行中／已結束／已停用）與進行中解析
// - 主題排程的解析順序（見下方 resolveScheduledTheme）
// 執行模型：沒有背景程式——每次載入時對照現在時間算出哪些排程正
// 在進行中；時間一到活動自己出現，時間過了自己消失。
import { FESTIVAL_THEMES, type FestivalThemeKey } from "./festival";

export type ScheduleType = "theme" | "banner" | "gift" | "redeem" | "announcement";

export const SCHEDULE_TYPES: ScheduleType[] = ["theme", "banner", "gift", "redeem", "announcement"];

export const SCHEDULE_TYPE_LABELS: Record<ScheduleType, string> = {
  theme: "主題切換",
  banner: "宣傳橫幅",
  gift: "禮物活動",
  redeem: "兌換代碼",
  announcement: "公告上架",
};

export interface ThemeSchedulePayload {
  themeKey: FestivalThemeKey;
}
export interface BannerSchedulePayload {
  text: string;
  badge?: string;
  actionText?: string;
  actionHref?: string;
}
export type GiftSchedulePayload = Record<string, never>;
export interface RedeemSchedulePayload {
  codeId: string;
  featured?: boolean;
}
export interface AnnouncementSchedulePayload {
  announcementId: string;
}

export type SchedulePayload =
  | ThemeSchedulePayload
  | BannerSchedulePayload
  | GiftSchedulePayload
  | RedeemSchedulePayload
  | AnnouncementSchedulePayload;

export interface ScheduleRow {
  id: string;
  type: ScheduleType;
  title: string;
  payload: Record<string, unknown>;
  startAt: Date | string;
  endAt: Date | string;
  isEnabled: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export type ScheduleStatus = "upcoming" | "active" | "ended" | "disabled";

export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
  upcoming: "即將開始",
  active: "進行中",
  ended: "已結束",
  disabled: "已停用",
};

// ---------- 台北時間 ----------
// 台灣全年 UTC+8、沒有日光節約，所以牆上時間轉 UTC 就是減 8 小時。
export const TAIPEI_UTC_OFFSET_HOURS = 8;

/** 台北牆上時間 "YYYY-MM-DDTHH:mm"（datetime-local 的值）→ UTC Date；格式錯誤回傳 null。 */
export function taipeiWallToDate(input: unknown): Date | null {
  if (typeof input !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(input);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const date = new Date(Date.UTC(y, mo - 1, d, h - TAIPEI_UTC_OFFSET_HOURS, mi));
  // 2/30 這類不存在的日期會被 Date 進位，來回換算驗算擋掉
  //（直接比 UTC 年月日會錯：台北半夜 00:00–07:59 換算後 UTC 是前一天）。
  if (toTaipeiInputValue(date) !== `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`) return null;
  return date;
}

/** UTC Date → 台北牆上時間 "YYYY-MM-DDTHH:mm"（給 datetime-local 輸入框回填）。 */
export function toTaipeiInputValue(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** UTC Date → 台北顯示 "YYYY/MM/DD HH:mm"。 */
export function formatTaipei(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

function toTime(value: Date | string): number {
  return typeof value === "string" ? new Date(value).getTime() : value.getTime();
}

// ---------- payload 驗證 ----------
// 髒資料一律回傳 null（不讓壞排程上線）；banner 文字上限 200 字、
// 徽章與按鈕文字各 20 字，避免一張投影片塞爆橫幅。
export function parseSchedulePayload(
  type: ScheduleType,
  raw: unknown,
): SchedulePayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    // gift 型別不需要 payload，空物件也算合法。
    return type === "gift" ? {} : null;
  }
  const p = raw as Record<string, unknown>;
  switch (type) {
    case "theme": {
      const themeKey = p.themeKey;
      if (typeof themeKey !== "string" || !FESTIVAL_THEMES[themeKey as FestivalThemeKey]) return null;
      return { themeKey: themeKey as FestivalThemeKey };
    }
    case "banner": {
      const text = typeof p.text === "string" ? p.text.trim() : "";
      if (!text || text.length > 200) return null;
      const out: BannerSchedulePayload = { text };
      if (typeof p.badge === "string" && p.badge.trim()) out.badge = p.badge.trim().slice(0, 20);
      if (typeof p.actionText === "string" && p.actionText.trim()) {
        out.actionText = p.actionText.trim().slice(0, 20);
      }
      if (typeof p.actionHref === "string" && p.actionHref.trim()) {
        const href = p.actionHref.trim();
        // 只允許站內連結，避免排程被拿來導到外部釣魚站。
        if (href.startsWith("/")) out.actionHref = href.slice(0, 200);
      }
      return out;
    }
    case "gift":
      return {};
    case "redeem": {
      if (typeof p.codeId !== "string" || !p.codeId.trim()) return null;
      return { codeId: p.codeId.trim(), featured: p.featured === true };
    }
    case "announcement": {
      if (typeof p.announcementId !== "string" || !p.announcementId.trim()) return null;
      return { announcementId: p.announcementId.trim() };
    }
    default:
      return null;
  }
}

export function isScheduleType(value: unknown): value is ScheduleType {
  return typeof value === "string" && (SCHEDULE_TYPES as string[]).includes(value);
}

// ---------- 狀態與解析 ----------

/** 排程在這個時間點的狀態：停用優先於時間判斷；結束時間含當下那一刻。 */
export function scheduleStatus(schedule: ScheduleRow, now: Date = new Date()): ScheduleStatus {
  if (!schedule.isEnabled) return "disabled";
  const t = now.getTime();
  if (t < toTime(schedule.startAt)) return "upcoming";
  if (t > toTime(schedule.endAt)) return "ended";
  return "active";
}

export function isScheduleActive(schedule: ScheduleRow, now: Date = new Date()): boolean {
  return scheduleStatus(schedule, now) === "active";
}

/** 這個時間點正在進行中的排程（已啟用且在窗口內），依開始時間排序。 */
export function activeSchedules(rows: ScheduleRow[], now: Date = new Date()): ScheduleRow[] {
  return rows
    .filter((r) => isScheduleActive(r, now))
    .sort((a, b) => toTime(a.startAt) - toTime(b.startAt));
}

export function activeOfType(rows: ScheduleRow[], type: ScheduleType, now: Date = new Date()): ScheduleRow[] {
  return activeSchedules(rows, now).filter((r) => r.type === type);
}

/**
 * 主題排程解析：多個主題排程同時進行中時，最晚開始的那個贏
 * （後排的活動蓋過先排的）；同時間開始則取最新建立的。
 * 回傳主題 key，沒有進行中的主題排程時回傳 null（不動既有機制）。
 */
export function resolveScheduledTheme(rows: ScheduleRow[], now: Date = new Date()): FestivalThemeKey | null {
  const active = activeOfType(rows, "theme", now);
  if (!active.length) return null;
  const sorted = [...active].sort((a, b) => {
    const byStart = toTime(b.startAt) - toTime(a.startAt);
    if (byStart !== 0) return byStart;
    return toTime(b.createdAt) - toTime(a.createdAt);
  });
  const payload = parseSchedulePayload("theme", sorted[0].payload);
  return payload && "themeKey" in payload ? payload.themeKey : null;
}

/**
 * 主題解析總順序（跟 /api/festival 與 FestivalThemeProvider 共用）：
 * 手動指定（非 default）→ 排程主題 → 日期自動排程（節慶窗口）
 * → 預設主題。手動指定永遠贏；排程只在沒有手動指定時生效。
 */
export function resolveThemeWithSchedule(
  manualTheme: FestivalThemeKey | null,
  scheduledTheme: FestivalThemeKey | null,
  autoTheme: FestivalThemeKey,
): FestivalThemeKey {
  if (manualTheme && manualTheme !== "default") return manualTheme;
  if (scheduledTheme) return scheduledTheme;
  return autoTheme;
}

// ---------- 禮物 / 兌換窗口 ----------

/** 是否存在任何已啟用的禮物排程（有 = 開放時間改由排程決定）。 */
export function hasGiftSchedules(rows: ScheduleRow[]): boolean {
  return rows.some((r) => r.type === "gift" && r.isEnabled);
}

/** 禮物排程窗口內是否有進行中的（只看排程，不管手動開關）。 */
export function isGiftWindowOpen(rows: ScheduleRow[], now: Date = new Date()): boolean {
  return activeOfType(rows, "gift", now).length > 0;
}

/** 某個兌換代碼是否有已啟用的排程（有 = 只能在窗口內兌換）。 */
export function hasRedeemSchedules(rows: ScheduleRow[], codeId: string): boolean {
  return rows.some((r) => {
    if (r.type !== "redeem" || !r.isEnabled) return false;
    const p = parseSchedulePayload("redeem", r.payload);
    return p && "codeId" in p && p.codeId === codeId;
  });
}

/** 某個兌換代碼的排程窗口現在是否開放。 */
export function isRedeemWindowOpen(rows: ScheduleRow[], codeId: string, now: Date = new Date()): boolean {
  return activeOfType(rows, "redeem", now).some((r) => {
    const p = parseSchedulePayload("redeem", r.payload);
    return p && "codeId" in p && p.codeId === codeId;
  });
}

/** 進行中且標示「橫幅顯示」的兌換排程（最新的開始時間優先）。 */
export function scheduledFeaturedRedeem(rows: ScheduleRow[], now: Date = new Date()): { codeId: string } | null {
  const actives = activeOfType(rows, "redeem", now)
    .map((r) => ({ row: r, payload: parseSchedulePayload("redeem", r.payload) }))
    .filter(
      (x): x is { row: ScheduleRow; payload: RedeemSchedulePayload } =>
        !!x.payload && "codeId" in x.payload && x.payload.featured === true,
    )
    .sort((a, b) => toTime(b.row.startAt) - toTime(a.row.startAt));
  return actives.length ? { codeId: actives[0].payload.codeId } : null;
}

/** 進行中的公告排程帶的公告 id（去重，依開始時間排序）。 */
export function scheduledAnnouncementIds(rows: ScheduleRow[], now: Date = new Date()): string[] {
  const ids: string[] = [];
  for (const r of activeOfType(rows, "announcement", now)) {
    const p = parseSchedulePayload("announcement", r.payload);
    if (p && "announcementId" in p && !ids.includes(p.announcementId)) ids.push(p.announcementId);
  }
  return ids;
}
