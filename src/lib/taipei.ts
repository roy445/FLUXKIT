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
