import { NextResponse } from "next/server";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select({ id: auditLogs.id, adminEmail: users.email, action: auditLogs.action, targetType: auditLogs.targetType, targetId: auditLogs.targetId, details: auditLogs.details, createdAt: auditLogs.createdAt }).from(auditLogs).leftJoin(users, eq(auditLogs.adminId, users.id)).orderBy(desc(auditLogs.createdAt)).limit(200);
  return NextResponse.json({ logs: rows });
}
