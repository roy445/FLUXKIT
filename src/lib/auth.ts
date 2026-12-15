import { cookies } from "next/headers";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { db } from "@/db";
import { sessions, users, creditWallets, creditTransactions, plans, subscriptions, planGrants, auditLogs, birthdayDayUses } from "@/db/schema";
import { eq, and, gt, or, isNull } from "drizzle-orm";
import { BIRTHDAY_DAY_MAX_USES, isBirthdayMonth, isBirthdayToday, isMemberDay } from "./membership";
import { taipeiDateString } from "./gift";

export const SESSION_COOKIE = "fluxkit_session";

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [salt, hash] = stored.split(":");
    if (!salt || !hash) return false;
    const candidate = scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, "hex");
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  } catch { return false; }
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({ userId, tokenHash: hashToken(token), expiresAt });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", expires: expiresAt, secure: process.env.NODE_ENV === "production" });
  return token;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  jar.delete(SESSION_COOKIE);
}

export type CurrentUser = { id: string; email: string; name: string; role: string; status: string; planId: string | null; planSlug: string; planName: string; canProMode: boolean; canAdvanced: boolean; maxFileSizeMb: number; maxBatch: number; dailyLimit: number; balance: number; /** 限時會員授權到期日（ISO 字串；null = 無授權或永久） */ planExpiresAt: string | null; /** 生日（月／日，不含年份） */ birthMonth: number | null; birthDay: number | null; birthdaySetAt: string | null; /** 今天（台北）是不是會員日（每月 17 號） */ isMemberDay: boolean; /** 今天（台北）是不是使用者生日 */ isBirthdayToday: boolean; /** 這個月（台北）是不是使用者生日月 */ isBirthdayMonth: boolean; /** 生日當天剩餘特惠次數（不是生日為 0） */ birthdayUsesLeft: number };

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await db.select({ user: users, session: sessions }).from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!rows.length) return null;
  const u = rows[0].user;
  if (u.status === "suspended") return null;
  const planRows = u.planId
    ? await db.select().from(plans).where(eq(plans.id, u.planId)).limit(1)
    : await db.select().from(plans).where(eq(plans.slug, "free")).limit(1);
  let plan = planRows[0];
  // 限時會員授權（例如聖誕禮物）：只採計未到期的授權，取優先順序最高者；
  // 到期自動失效、回到原本方案，絕不覆蓋或降級使用者的付費方案。
  let planExpiresAt: string | null = null;
  try {
    const grantRows = await db
      .select({ plan: plans, expiresAt: planGrants.expiresAt })
      .from(planGrants)
      .innerJoin(plans, eq(planGrants.planId, plans.id))
      .where(and(eq(planGrants.userId, u.id), or(isNull(planGrants.expiresAt), gt(planGrants.expiresAt, new Date()))));
    for (const g of grantRows) {
      if ((g.plan.priority ?? 0) > (plan?.priority ?? 0)) {
        plan = g.plan;
        planExpiresAt = g.expiresAt ? g.expiresAt.toISOString() : null;
      }
    }
  } catch {
    // plan_grants 表尚未建立（舊資料庫未跑 db:push）時，退回原本方案，不讓登入壞掉
  }
  const walletRows = await db.select().from(creditWallets).where(eq(creditWallets.userId, u.id)).limit(1);
  // 會員日／生日狀態（台北日期）：只在生日當天才多查一次生日特惠次數，避免每次請求都多一次查詢
  const now = new Date();
  const birthdayToday = isBirthdayToday(u.birthMonth, u.birthDay, now);
  let birthdayUsesLeft = 0;
  if (birthdayToday) {
    try {
      const useRows = await db
        .select()
        .from(birthdayDayUses)
        .where(and(eq(birthdayDayUses.userId, u.id), eq(birthdayDayUses.birthdayDate, taipeiDateString(now))))
        .limit(1);
      birthdayUsesLeft = useRows[0] ? Math.max(0, BIRTHDAY_DAY_MAX_USES - useRows[0].useCount) : BIRTHDAY_DAY_MAX_USES;
    } catch {
      // birthday_day_uses 表尚未建立（舊資料庫未跑 db:push）：當作還有全部次數，不讓登入壞掉
      birthdayUsesLeft = BIRTHDAY_DAY_MAX_USES;
    }
  }
  return {
    id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, planId: u.planId,
    planSlug: plan?.slug ?? "free", planName: plan?.name ?? "Free",
    canProMode: plan?.canProMode ?? false, canAdvanced: plan?.canAdvanced ?? false,
    maxFileSizeMb: plan?.maxFileSizeMb ?? 50, maxBatch: plan?.maxBatch ?? 3, dailyLimit: plan?.dailyLimit ?? 20,
    balance: walletRows[0]?.balance ?? 0,
    planExpiresAt,
    birthMonth: u.birthMonth ?? null,
    birthDay: u.birthDay ?? null,
    birthdaySetAt: u.birthdaySetAt ? u.birthdaySetAt.toISOString() : null,
    isMemberDay: isMemberDay(now),
    isBirthdayToday: birthdayToday,
    isBirthdayMonth: isBirthdayMonth(u.birthMonth, now),
    birthdayUsesLeft,
  };
}

export async function requireUser() {
  const u = await getCurrentUser();
  if (!u) throw new Error("UNAUTHORIZED");
  return u;
}

export async function requireAdmin() {
  const u = await requireUser();
  if (u.role !== "admin") throw new Error("FORBIDDEN");
  return u;
}

export async function ensureWallet(userId: string) {
  const rows = await db.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
  if (rows[0]) return rows[0];
  const inserted = await db.insert(creditWallets).values({ userId, balance: 0 }).returning();
  return inserted[0];
}

export async function grantCredits(userId: string, amount: number, note: string, type = "grant") {
  const wallet = await ensureWallet(userId);
  const newBalance = wallet.balance + amount;
  await db.update(creditWallets).set({ balance: newBalance, totalEarned: wallet.totalEarned + Math.max(0, amount), updatedAt: new Date() }).where(eq(creditWallets.userId, userId));
  await db.insert(creditTransactions).values({ userId, type, amount, balanceAfter: newBalance, note });
  return newBalance;
}

import { sql } from "drizzle-orm";

export async function spendCredits(userId: string, amount: number, jobId: string, note: string): Promise<{ ok: boolean; balance: number }> {
  if (amount < 0) return { ok: false, balance: 0 };
  await ensureWallet(userId);

  // 滲透防禦: 原子性條件更新，防止多執行緒非同步並發造成負數餘額 (Race Condition)
  const result = await db
    .update(creditWallets)
    .set({
      balance: sql`${creditWallets.balance} - ${amount}`,
      totalSpent: sql`${creditWallets.totalSpent} + ${amount}`,
      updatedAt: new Date(),
    })
    .where(and(eq(creditWallets.userId, userId), sql`${creditWallets.balance} >= ${amount}`))
    .returning({ balance: creditWallets.balance });

  if (!result.length) {
    const cur = await db.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
    return { ok: false, balance: cur[0]?.balance ?? 0 };
  }

  const newBalance = result[0].balance;
  await db.insert(creditTransactions).values({ userId, type: "spend", amount: -amount, balanceAfter: newBalance, jobId, note });
  return { ok: true, balance: newBalance };
}

/**
 * 原子性「最多扣 maxAmount 點」：餘額夠就扣滿，不夠就扣到 0 為止，
 * 永不扣成負數。文字 AI 用量計價結算補扣差額用（預扣預估點數、
 * 成功後依實際用量多退少補，補不滿的差額免除）。
 * 單句 SQL 以 FOR UPDATE 鎖住錢包列並回傳扣前/扣後餘額，
 * 實際扣額 = 扣前 − 扣後，並行扣點也不會算錯。
 * note 以實際扣額組裝（呼叫端傳函式），帳本只寫實際扣點。
 */
export async function spendCreditsUpTo(
  userId: string,
  maxAmount: number,
  jobId: string,
  note: (charged: number) => string,
): Promise<{ charged: number; balance: number }> {
  const amount = Math.max(0, Math.floor(maxAmount));
  const wallet = await ensureWallet(userId);
  if (amount === 0) return { charged: 0, balance: wallet.balance };

  const result = await db.execute(sql`
    WITH prev AS (
      SELECT balance AS before_balance FROM credit_wallets
      WHERE user_id = ${userId} FOR UPDATE
    ),
    upd AS (
      UPDATE credit_wallets
      SET balance = GREATEST(balance - ${amount}, 0),
          total_spent = total_spent + LEAST(balance, ${amount}),
          updated_at = now()
      WHERE user_id = ${userId}
      RETURNING balance
    )
    SELECT prev.before_balance AS before_balance, upd.balance AS after_balance
    FROM prev, upd
  `);
  const row = result.rows[0] as { before_balance: number; after_balance: number } | undefined;
  if (!row) return { charged: 0, balance: wallet.balance };
  const charged = Math.max(0, row.before_balance - row.after_balance);
  await db.insert(creditTransactions).values({
    userId,
    type: "spend",
    amount: -charged,
    balanceAfter: row.after_balance,
    jobId,
    note: note(charged),
  });
  return { charged, balance: row.after_balance };
}

export async function refundCredits(userId: string, amount: number, jobId: string, note: string) {
  if (amount <= 0) return;
  await ensureWallet(userId);
  // H-5（次要）：原子性加回點數，避免兩個退款並行時讀到同一餘額而互相覆蓋。
  const result = await db
    .update(creditWallets)
    .set({
      balance: sql`${creditWallets.balance} + ${amount}`,
      totalSpent: sql`GREATEST(${creditWallets.totalSpent} - ${amount}, 0)`,
      updatedAt: new Date(),
    })
    .where(eq(creditWallets.userId, userId))
    .returning({ balance: creditWallets.balance });
  const newBalance = result[0]?.balance ?? 0;
  await db.insert(creditTransactions).values({ userId, type: "refund", amount, balanceAfter: newBalance, jobId, note });
  return newBalance;
}

/**
 * 帳本備註（金額 0）：用量計價結算時預扣額剛好等於實際點數、沒有差額
 * 可退時，用一筆 0 點紀錄把結算結果寫進帳本，讓使用者看得到實際扣點。
 * 不改餘額；回傳目前餘額。
 */
export async function recordCreditNote(userId: string, jobId: string, note: string): Promise<number> {
  const wallet = await ensureWallet(userId);
  await db.insert(creditTransactions).values({
    userId,
    type: "adjustment",
    amount: 0,
    balanceAfter: wallet.balance,
    jobId,
    note,
  });
  return wallet.balance;
}

export async function assignPlanWithDays(userId: string, planId: string, days: number) {
  await db.update(users).set({ planId, updatedAt: new Date() }).where(eq(users.id, userId));
  await db.insert(subscriptions).values({ userId, planId, status: "active", expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000) });
}

/** 月繳開通：訂閱有效期 30 天（年繳請用 assignPlanWithDays(..., 365)）。 */
export async function assignPlan(userId: string, planId: string) {
  await assignPlanWithDays(userId, planId, 30);
}

export async function audit(adminId: string, action: string, targetType: string, targetId?: string, details?: string) {
  await db.insert(auditLogs).values({ adminId, action, targetType, targetId, details });
}
