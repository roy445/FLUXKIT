import { NextResponse } from "next/server";
import { db } from "@/db";
import { users, creditWallets, plans } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { requireAdmin, audit, assignPlan, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select({ id: users.id, email: users.email, name: users.name, role: users.role, status: users.status, planId: users.planId, createdAt: users.createdAt, balance: creditWallets.balance }).from(users).leftJoin(creditWallets, eq(users.id, creditWallets.userId)).orderBy(desc(users.createdAt)).limit(200);
  const planRows = await db.select().from(plans);
  return NextResponse.json({ users: rows, plans: planRows });
}
export async function PATCH(req: Request) {
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const { userId, status, planId, creditAdjust, note } = await req.json();
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!rows.length) return NextResponse.json({ error: "查無使用者" }, { status: 404 });
  if (status) { await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, userId)); await audit(admin.id, "set_status", "user", userId, `status=${status}`); }
  if (planId) { await assignPlan(userId, planId); await audit(admin.id, "change_plan", "user", userId, `plan=${planId}`); }
  if (creditAdjust !== undefined && Number(creditAdjust) !== 0) { await grantCredits(userId, Number(creditAdjust), note ?? "管理員手動調整", Number(creditAdjust) > 0 ? "grant" : "adjust"); await audit(admin.id, "adjust_credits", "user", userId, `amount=${creditAdjust} note=${note ?? ""}`); }
  return NextResponse.json({ ok: true });
}
