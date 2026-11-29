import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, creditWallets } from "@/db/schema";
import { sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const byStatus = await db.select({ status: processingJobs.status, n: sql<number>`count(*)::int`, input: sql<number>`coalesce(sum(input_size),0)::int`, output: sql<number>`coalesce(sum(output_size),0)::int` }).from(processingJobs).groupBy(processingJobs.status);
  const wallets = await db.select({ n: sql<number>`count(*)::int`, balance: sql<number>`coalesce(sum(balance),0)::int` }).from(creditWallets);
  return NextResponse.json({ byStatus, wallets: wallets[0] });
}
