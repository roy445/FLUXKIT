import { NextResponse } from "next/server";
import { db } from "@/db";
import { creditTransactions, dailyCheckins } from "@/db/schema";
import { eq, and, gte, lte, gt, sum, count } from "drizzle-orm";
import { requireUser, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

function todayStr() { return new Date().toISOString().slice(0, 10); }
function monthStart() { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)); }
function weekStartStr() {
  const now = new Date();
  const day = now.getUTCDay();
  const mondayOffset = day === 0 ? 6 : day - 1;
  now.setUTCDate(now.getUTCDate() - mondayOffset);
  return now.toISOString().slice(0, 10);
}

export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const rows = await db.select().from(dailyCheckins).where(and(eq(dailyCheckins.userId, user.id), eq(dailyCheckins.checkinDate, todayStr()))).limit(1);
    return NextResponse.json({ checkedIn: rows.length > 0, points: 10 });
  } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
}

export async function POST() {
  await ensureSeed();
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "請先登入" }, { status: 401 }); }
  const today = todayStr();
  const existing = await db.select().from(dailyCheckins).where(and(eq(dailyCheckins.userId, user.id), eq(dailyCheckins.checkinDate, today))).limit(1);
  if (existing.length) return NextResponse.json({ error: "今日已簽到，明日再來" }, { status: 409 });
  const weekly = await db.select({ total: count() }).from(dailyCheckins).where(and(eq(dailyCheckins.userId, user.id), gte(dailyCheckins.checkinDate, weekStartStr()), lte(dailyCheckins.checkinDate, today))).limit(1);
  if (Number(weekly[0]?.total ?? 0) >= 4) return NextResponse.json({ error: "本週已達 4 次簽到上限，下週再來" }, { status: 429 });

  const monthly = await db.select({ total: sum(creditTransactions.amount) }).from(creditTransactions).where(and(eq(creditTransactions.userId, user.id), gt(creditTransactions.amount, 0), gte(creditTransactions.createdAt, monthStart()))).limit(1);
  const earnedThisMonth = Number(monthly[0]?.total ?? 0);
  const points = Math.min(10, Math.max(0, 500 - earnedThisMonth));
  if (points <= 0) return NextResponse.json({ error: "本月獲得點數已達 500 點上限，下月再簽到" }, { status: 429 });

  await db.insert(dailyCheckins).values({ userId: user.id, checkinDate: today, pointsAwarded: points });
  const balance = await grantCredits(user.id, points, "每日簽到獎勵", "grant");
  return NextResponse.json({ ok: true, points, balance, weeklyLimit: 4, monthlyEarnLimit: 500 });
}
