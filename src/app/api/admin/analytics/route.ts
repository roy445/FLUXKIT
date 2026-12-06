import { NextResponse } from "next/server";
import { db } from "@/db";
import { users, processingJobs, creditTransactions, creditWallets, plans } from "@/db/schema";
import { sql, eq, gte } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { taipeiMidnightUtc } from "@/lib/taipei";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  // 「今天」以台北半夜 00:00 起算，和每日上限、簽到一致。
  const today = taipeiMidnightUtc();
  const totalUsers = await db.select({ n: sql<number>`count(*)::int` }).from(users);
  const todayUsers = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(gte(users.createdAt, today));
  const freeCount = await db.select({ n: sql<number>`count(*)::int` }).from(users).innerJoin(plans, eq(users.planId, plans.id)).where(eq(plans.slug, "free"));
  const proCount = await db.select({ n: sql<number>`count(*)::int` }).from(users).innerJoin(plans, eq(users.planId, plans.id)).where(eq(plans.slug, "professional"));
  const processing = await db.select({ n: sql<number>`count(*)::int` }).from(processingJobs).where(eq(processingJobs.status, "processing"));
  const todayDone = await db.select({ n: sql<number>`count(*)::int` }).from(processingJobs).where(gte(processingJobs.createdAt, today));
  const todayFailed = await db.select({ n: sql<number>`count(*)::int` }).from(processingJobs).where(eq(processingJobs.status, "failed"));
  const totalJobs = await db.select({ n: sql<number>`count(*)::int` }).from(processingJobs);
  const storage = await db.select({ input: sql<number>`coalesce(sum(input_size),0)::int`, output: sql<number>`coalesce(sum(output_size),0)::int` }).from(processingJobs);
  const granted = await db.select({ n: sql<number>`coalesce(sum(amount),0)::int` }).from(creditTransactions).where(eq(creditTransactions.type, "grant"));
  const spent = await db.select({ n: sql<number>`coalesce(sum(-amount),0)::int` }).from(creditTransactions).where(eq(creditTransactions.type, "spend"));
  const byCategory = await db.select({ category: processingJobs.category, n: sql<number>`count(*)::int` }).from(processingJobs).groupBy(processingJobs.category);
  const byTool = await db.select({ toolName: processingJobs.toolName, n: sql<number>`count(*)::int` }).from(processingJobs).groupBy(processingJobs.toolName).orderBy(sql`count(*) desc`).limit(10);
  const daily = await db.select({ day: sql<string>`to_char(created_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD')`, n: sql<number>`count(*)::int` }).from(processingJobs).where(gte(processingJobs.createdAt, new Date(Date.now() - 14 * 24 * 60 * 60 * 1000))).groupBy(sql`to_char(created_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD')`).orderBy(sql`to_char(created_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD')`);
  const walletSum = await db.select({ n: sql<number>`coalesce(sum(balance),0)::int` }).from(creditWallets);
  return NextResponse.json({ totalUsers: totalUsers[0].n, todayUsers: todayUsers[0].n, freeCount: freeCount[0].n, proCount: proCount[0].n, processing: processing[0].n, todayDone: todayDone[0].n, todayFailed: todayFailed[0].n, totalJobs: totalJobs[0].n, storage: storage[0], granted: granted[0].n, spent: spent[0].n, byCategory, byTool, daily, walletBalance: walletSum[0].n });
}
