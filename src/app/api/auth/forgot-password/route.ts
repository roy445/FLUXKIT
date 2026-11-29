import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { checkRateLimit, clientIp } from "@/lib/ratelimit";
// 本機示範：直接重設密碼（正式環境應寄送一次性連結）
export async function POST(req: Request) {
  if (!checkRateLimit(`forgot:${clientIp(req)}`, 5, 60 * 1000)) return NextResponse.json({ error: "請求過於頻繁，請稍後再試" }, { status: 429 });
  await ensureSeed();
  const { email, newPassword } = await req.json();
  if (!email || !newPassword || String(newPassword).length < 8) return NextResponse.json({ error: "請輸入 Email 與至少 8 字元新密碼" }, { status: 400 });
  const rows = await db.select().from(users).where(eq(users.email, String(email).toLowerCase())).limit(1);
  if (!rows.length) return NextResponse.json({ error: "查無此 Email" }, { status: 404 });
  await db.update(users).set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() }).where(eq(users.id, rows[0].id));
  return NextResponse.json({ ok: true, message: "密碼已重設，請使用新密碼登入" });
}
