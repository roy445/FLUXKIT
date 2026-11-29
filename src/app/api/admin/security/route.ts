import { NextResponse } from "next/server";
import { db } from "@/db";
import { users, sessions } from "@/db/schema";
import { sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const activeSessions = await db.select({ n: sql<number>`count(*)::int` }).from(sessions);
  const suspended = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(sql`status = 'suspended'`);
  const total = await db.select({ n: sql<number>`count(*)::int` }).from(users);
  return NextResponse.json({ activeSessions: activeSessions[0].n, suspended: suspended[0].n, totalUsers: total[0].n, notes: ["密碼以 scrypt 雜湊儲存", "Session Token 僅存 SHA-256 雜湊", "檔案於瀏覽器端處理，不上傳第三方", "管理操作均記錄 Audit Logs", "正式上線請啟用 HTTPS 與 Secure Cookie"] });
}
