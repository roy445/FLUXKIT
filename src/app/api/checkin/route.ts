import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailyCheckins } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { requireUser, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

function todayStr() { return new Date().toISOString().slice(0, 10); }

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
  await db.insert(dailyCheckins).values({ userId: user.id, checkinDate: today, pointsAwarded: 10 });
  const balance = await grantCredits(user.id, 10, "每日簽到獎勵", "grant");
  return NextResponse.json({ ok: true, points: 10, balance });
}
