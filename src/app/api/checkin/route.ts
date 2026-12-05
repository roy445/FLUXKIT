import { NextResponse } from "next/server";
import { db } from "@/db";
import { creditTransactions, creditWallets, dailyCheckins } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { taipeiDateString } from "@/lib/gift";
import { checkinPointsToday } from "@/lib/membership";

/**
 * 每日簽到（2026-12-01 新制，Wei 核准）：
 * 須登入、每天一次（以亞洲／台北時區的日期為準）、點數依方案：
 * 免費 10 點／PRO 20 點／ULTIMATE 50 點。無週次上限、無每月上限、無連續天數。
 * 每月 17 號會員日簽到雙倍（20／40／100 點）。
 * 並發重複簽到以 uq_daily_checkin 唯一索引＋onConflictDoNothing 擋下。
 */
export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const today = taipeiDateString();
    const rows = await db
      .select()
      .from(dailyCheckins)
      .where(and(eq(dailyCheckins.userId, user.id), eq(dailyCheckins.checkinDate, today)))
      .limit(1);
    const { points, isMemberDay } = checkinPointsToday(user.planSlug);
    return NextResponse.json({ checkedIn: rows.length > 0, points, isMemberDay });
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
}

export async function POST() {
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }
  const today = taipeiDateString();
  const { points, isMemberDay } = checkinPointsToday(user.planSlug);

  try {
    const result = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(dailyCheckins)
        .values({ userId: user.id, checkinDate: today, pointsAwarded: points })
        .onConflictDoNothing()
        .returning();
      if (!inserted.length) return null; // 今日已簽到
      const walletRows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, user.id)).limit(1);
      let wallet = walletRows[0];
      if (!wallet) {
        const created = await tx.insert(creditWallets).values({ userId: user.id, balance: 0 }).returning();
        wallet = created[0];
      }
      const newBalance = wallet.balance + points;
      await tx
        .update(creditWallets)
        .set({ balance: newBalance, totalEarned: wallet.totalEarned + points, updatedAt: new Date() })
        .where(eq(creditWallets.userId, user.id));
      await tx
        .insert(creditTransactions)
        .values({ userId: user.id, type: "grant", amount: points, balanceAfter: newBalance, note: isMemberDay ? "每日簽到獎勵（會員日雙倍）" : "每日簽到獎勵" });
      return { balance: newBalance };
    });
    if (!result) return NextResponse.json({ error: "今日已簽到，明日再來" }, { status: 409 });
    return NextResponse.json({ ok: true, points, isMemberDay, balance: result.balance });
  } catch (e) {
    console.error("[checkin]", e);
    return NextResponse.json({ error: "簽到失敗，請稍後再試" }, { status: 500 });
  }
}
