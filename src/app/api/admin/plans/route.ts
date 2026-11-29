import { NextResponse } from "next/server";
import { db } from "@/db";
import { plans } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select().from(plans).orderBy(asc(plans.sortOrder));
  return NextResponse.json({ plans: rows });
}
export async function PATCH(req: Request) {
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const { id, ...fields } = await req.json();
  await db.update(plans).set({ ...fields, price: Number(fields.price ?? 0), monthlyCredits: Number(fields.monthlyCredits ?? 0), dailyLimit: Number(fields.dailyLimit ?? 0), maxFileSizeMb: Number(fields.maxFileSizeMb ?? 0), maxBatch: Number(fields.maxBatch ?? 0), historyDays: Number(fields.historyDays ?? 0) }).where(eq(plans.id, id));
  await audit(admin.id, "update_plan", "plan", id, JSON.stringify(fields));
  return NextResponse.json({ ok: true });
}
