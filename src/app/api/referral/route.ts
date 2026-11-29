import { NextResponse } from "next/server";
import { db } from "@/db";
import { users, referrals } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export function inviteCodeFor(userId: string): string {
  return "FK-" + userId.replace(/-/g, "").slice(0, 8).toUpperCase();
}

export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const code = inviteCodeFor(user.id);
    const invited = await db.select({ n: sql<number>`count(*)::int` }).from(referrals).where(eq(referrals.inviterId, user.id));
    const earned = invited[0].n * 20;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";
    return NextResponse.json({ code, link: siteUrl ? `${siteUrl}/register?invite=${code}` : `/register?invite=${code}`, invitedCount: invited[0].n, earnedPoints: earned, rewardPerInvite: 20 });
  } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
}
