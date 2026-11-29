import { NextResponse } from "next/server";
import { db } from "@/db";
import { users, creditWallets, creditTransactions, plans, legalAcceptances, referrals } from "@/db/schema";
import { eq } from "drizzle-orm";
import { hashPassword, createSession, assignPlan, grantCredits } from "@/lib/auth";
import { ensureSeed, getSetting } from "@/lib/seed";
import { inviteCodeFor } from "@/app/api/referral/route";
import { checkRateLimit, clientIp } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!checkRateLimit(`register:${clientIp(req)}`, 5, 60 * 1000)) return NextResponse.json({ error: "註冊過於頻繁，請稍後再試" }, { status: 429 });
  try {
    await ensureSeed();
    const enabled = await getSetting("registration_enabled", true);
    if (!enabled) return NextResponse.json({ error: "目前暫停註冊" }, { status: 403 });
    const body = await req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const inviteCode = typeof body?.inviteCode === "string" ? body.inviteCode.trim().toUpperCase() : "";
    if (!email || !password || !name) return NextResponse.json({ error: "請填寫完整資料" }, { status: 400 });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Email 格式錯誤" }, { status: 400 });
    if (password.length < 8) return NextResponse.json({ error: "密碼至少 8 字元" }, { status: 400 });
    const exists = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (exists.length) return NextResponse.json({ error: "此 Email 已註冊" }, { status: 409 });
    const freePlans = await db.select().from(plans).where(eq(plans.slug, "free")).limit(1);
    const free = freePlans[0];
    const [user] = await db.insert(users).values({ email, passwordHash: hashPassword(password), name, planId: free?.id }).returning();
    if (!user) return NextResponse.json({ error: "帳號建立失敗，請稍後再試" }, { status: 500 });
    const initialCredits = free?.monthlyCredits ?? 50;
    await db.insert(creditWallets).values({ userId: user.id, balance: initialCredits, totalEarned: initialCredits });
    await db.insert(creditTransactions).values({ userId: user.id, type: "grant", amount: initialCredits, balanceAfter: initialCredits, note: "註冊贈送點數" });
    if (free) await assignPlan(user.id, free.id);
    if (inviteCode) {
      const allUsers = await db.select().from(users);
      const inviter = allUsers.find((candidate) => inviteCodeFor(candidate.id) === inviteCode && candidate.id !== user.id);
      if (inviter) {
        await db.insert(referrals).values({ inviterId: inviter.id, inviteeId: user.id, inviteCode }).onConflictDoNothing();
        await grantCredits(user.id, 20, `使用邀請碼 ${inviteCode} 獎勵`, "grant");
        await grantCredits(inviter.id, 20, `邀請好友 ${email} 獎勵`, "grant");
      }
    }
    await db.insert(legalAcceptances).values([
      { userId: user.id, docType: "terms", version: "1.0" },
      { userId: user.id, docType: "privacy", version: "1.0" },
      { userId: user.id, docType: "copyright", version: "1.0" },
    ]);
    await createSession(user.id);
    return NextResponse.json({ ok: true, role: user.role });
  } catch (error) {
    console.error("Registration failed", error);
    return NextResponse.json({ error: "註冊服務暫時無法使用，請稍後再試" }, { status: 500 });
  }
}
