// 生日禮伺服器端 helpers：生日狀態查詢、生當日特惠次數的原子預留／釋放。
// 純邏輯（會員日、生日月、生當日、鎖一年、點數）全部在 src/lib/membership.ts，
// 這裡只做讀寫資料庫；絕不另外寫一份數字。
import { db } from "@/db";
import { users, birthdayClaims, birthdayDayUses } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import {
  BIRTHDAY_DAY_MAX_USES,
  birthdayMonthPointsForPlan,
  isBirthdayEditable,
  isBirthdayMonth,
  isBirthdayToday,
  taipeiDateString,
  taipeiYear,
} from "./membership";

export interface BirthdayStatus {
  birthMonth: number | null;
  birthDay: number | null;
  canEdit: boolean;
  /** 下次可更改日期（台北 YYYY-MM-DD；可改時為 null） */
  nextEditableAt: string | null;
  isBirthdayMonth: boolean;
  isBirthdayToday: boolean;
  claimedThisYear: boolean;
  /** 今年已領的生日月點數（未領為 null） */
  claimedPoints: number | null;
  /** 該方案生日月可領的點數 */
  monthPoints: number;
  /** 生日當天剩餘特惠次數（不是生日當天為 0） */
  birthdayUsesLeft: number;
}

export async function getBirthdayStatus(userId: string, planSlug: string): Promise<BirthdayStatus> {
  const now = new Date();
  const year = taipeiYear(now);
  const today = taipeiDateString(now);
  const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const u = userRows[0];
  const birthMonth = u?.birthMonth ?? null;
  const birthDay = u?.birthDay ?? null;
  const birthdayToday = isBirthdayToday(birthMonth, birthDay, now);
  const birthdayUsesLeft = birthdayToday ? await getBirthdayUsesLeft(userId, today) : 0;

  let claimRows: (typeof birthdayClaims.$inferSelect)[] = [];
  try {
    claimRows = await db
      .select()
      .from(birthdayClaims)
      .where(and(eq(birthdayClaims.userId, userId), eq(birthdayClaims.year, year)))
      .limit(1);
  } catch {
    // birthday_claims 表尚未建立（舊資料庫未跑 db:push）：當作尚未領取，不讓頁面壞掉
    claimRows = [];
  }

  const canEdit = isBirthdayEditable(u?.birthdaySetAt ?? null, now);
  let nextEditableAt: string | null = null;
  if (!canEdit && u?.birthdaySetAt) {
    const setAt = u.birthdaySetAt instanceof Date ? u.birthdaySetAt : new Date(u.birthdaySetAt);
    nextEditableAt = taipeiDateString(new Date(setAt.getTime() + 365 * 24 * 60 * 60 * 1000));
  }

  return {
    birthMonth,
    birthDay,
    canEdit,
    nextEditableAt,
    isBirthdayMonth: isBirthdayMonth(birthMonth, now),
    isBirthdayToday: birthdayToday,
    claimedThisYear: claimRows.length > 0,
    claimedPoints: claimRows[0]?.pointsAwarded ?? null,
    monthPoints: birthdayMonthPointsForPlan(planSlug),
    birthdayUsesLeft,
  };
}

/**
 * 原子預留一次生日當天特惠：同一句 SQL 完成「不存在就建一列／已存在就 +1，
 * 且只有 use_count < 5 時才 +1」。並發搶用也只會有一方成功。
 * 回傳 true = 預留成功，false = 今天 5 次已用完。
 */
export async function reserveBirthdayDayUse(userId: string, taipeiDate: string): Promise<boolean> {
  const result = await db.execute(sql`
    INSERT INTO birthday_day_uses (user_id, birthday_date, use_count)
    VALUES (${userId}, ${taipeiDate}, 1)
    ON CONFLICT (user_id, birthday_date)
    DO UPDATE SET use_count = birthday_day_uses.use_count + 1
    WHERE birthday_day_uses.use_count < ${BIRTHDAY_DAY_MAX_USES}
    RETURNING *
  `);
  return result.rows.length > 0;
}

/** 釋放一次已預留的生日特惠（工作建立失敗時退回次數；用完為 0 時不扣成負數）。 */
export async function releaseBirthdayDayUse(userId: string, taipeiDate: string): Promise<void> {
  await db
    .update(birthdayDayUses)
    .set({ useCount: sql`GREATEST(${birthdayDayUses.useCount} - 1, 0)` })
    .where(
      and(
        eq(birthdayDayUses.userId, userId),
        eq(birthdayDayUses.birthdayDate, taipeiDate),
        sql`${birthdayDayUses.useCount} > 0`,
      ),
    );
}

/** 生日當天剩餘特惠次數（還沒用過為 5；taipeiDate 不是生日也照算，呼叫端自己判斷是不是生日）。 */
export async function getBirthdayUsesLeft(userId: string, taipeiDate: string): Promise<number> {
  const rows = await db
    .select()
    .from(birthdayDayUses)
    .where(and(eq(birthdayDayUses.userId, userId), eq(birthdayDayUses.birthdayDate, taipeiDate)))
    .limit(1);
  if (!rows[0]) return BIRTHDAY_DAY_MAX_USES;
  return Math.max(0, BIRTHDAY_DAY_MAX_USES - rows[0].useCount);
}
