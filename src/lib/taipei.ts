// 台北時間唯一的定義：簽到、會員日、生日、每日上限、排程全部以此為準。
// 之前台北日期散在三處（gift.ts、membership.ts、festival.ts 各寫一份），
// 現在統一在這裡；其他地方只轉出口，不再自己算。
// 台北是 UTC+8 且沒有夏令時間，所以「台北午夜」可以直接用固定 +8 小時換算。

/** 亞洲／台北時區的年月日（簽到、會員日、生日全部以此為準，不用 UTC 日期） */
export function taipeiParts(date: Date = new Date()): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day") };
}

export function taipeiYear(date: Date = new Date()): number {
  return taipeiParts(date).y;
}

/** 亞洲／台北時區的今天（YYYY-MM-DD），簽到以此為準，不用 UTC 日期 */
export function taipeiDateString(date: Date = new Date()): string {
  const t = taipeiParts(date);
  return `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
}

/**
 * 台北今天 00:00 對應的時間點（Date）。
 * 資料庫 createdAt 是 timestamptz（UTC 存），要算「今天用了幾次」時，
 * 拿這個時間點去比 createdAt >= 台北午夜，配額才會在台北半夜 00:00 重算，
 * 而不是伺服器半夜（Render 是 UTC，差 8 小時）。
 */
export function taipeiMidnightUtc(date: Date = new Date()): Date {
  const t = taipeiParts(date);
  return new Date(Date.UTC(t.y, t.m - 1, t.d) - 8 * 60 * 60 * 1000);
}

/**
 * 台北週 key（ISO 週，週一～週日）：例如 2026-12-07（週一）→ "2026-W50"。
 * 以該週的週四決定年份：2027-01-01（週五）仍屬 2026-W53，2027-01-04（週一）才是 2027-W01。
 */
export function taipeiWeekKey(date: Date = new Date()): string {
  const { y, m, d } = taipeiParts(date);
  const day = new Date(Date.UTC(y, m - 1, d));
  const dow = (day.getUTCDay() + 6) % 7; // 週一=0 … 週日=6
  const thursday = new Date(day.getTime() + (3 - dow) * 24 * 60 * 60 * 1000);
  const weekYear = thursday.getUTCFullYear();
  const jan1 = new Date(Date.UTC(weekYear, 0, 1));
  const jan1Dow = (jan1.getUTCDay() + 6) % 7;
  const firstThursday = new Date(jan1.getTime() + (((3 - jan1Dow) + 7) % 7) * 24 * 60 * 60 * 1000);
  const week = Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1;
  return `${weekYear}-W${String(week).padStart(2, "0")}`;
}

export interface TaipeiWeekRange {
  weekKey: string;
  /** 台北週一 YYYY-MM-DD */
  monday: string;
  /** 台北週日 YYYY-MM-DD */
  sunday: string;
  /** 台北週一 00:00 對應的 UTC 時間點（拿來比 createdAt） */
  start: Date;
  /** 下週一 00:00 對應的 UTC 時間點（不含） */
  end: Date;
}

/** date 所在的台北週一～週日範圍。 */
export function taipeiWeekRange(date: Date = new Date()): TaipeiWeekRange {
  const { y, m, d } = taipeiParts(date);
  const day = new Date(Date.UTC(y, m - 1, d));
  const dow = (day.getUTCDay() + 6) % 7;
  const monday = new Date(day.getTime() - dow * 24 * 60 * 60 * 1000);
  const sunday = new Date(monday.getTime() + 6 * 24 * 60 * 60 * 1000);
  const fmt = (t: Date) =>
    `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
  const start = new Date(Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate()) - 8 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { weekKey: taipeiWeekKey(date), monday: fmt(monday), sunday: fmt(sunday), start, end };
}
