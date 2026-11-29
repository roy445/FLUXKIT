import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { verifyPassword, createSession } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { checkRateLimit, clientIp } from "@/lib/ratelimit";

export async function POST(req: Request) {
  if (!checkRateLimit(`login:${clientIp(req)}`, 10, 60 * 1000)) return NextResponse.json({ error: "登入嘗試過於頻繁，請稍後再試" }, { status: 429 });
  await ensureSeed();
  const { email, password } = await req.json();
  if (!email || !password) return NextResponse.json({ error: "請輸入帳號密碼" }, { status: 400 });
  const rows = await db.select().from(users).where(eq(users.email, String(email).toLowerCase())).limit(1);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash)) return NextResponse.json({ error: "帳號或密碼錯誤" }, { status: 401 });
  if (user.status === "suspended") return NextResponse.json({ error: "帳號已停權，請聯繫客服" }, { status: 403 });
  await createSession(user.id);
  return NextResponse.json({ ok: true, role: user.role });
}
