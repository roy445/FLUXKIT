import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, users } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select({ id: processingJobs.id, userId: processingJobs.userId, email: users.email, toolName: processingJobs.toolName, category: processingJobs.category, status: processingJobs.status, inputSize: processingJobs.inputSize, outputSize: processingJobs.outputSize, creditsCharged: processingJobs.creditsCharged, engine: processingJobs.engine, errorMessage: processingJobs.errorMessage, createdAt: processingJobs.createdAt, completedAt: processingJobs.completedAt }).from(processingJobs).leftJoin(users, eq(processingJobs.userId, users.id)).orderBy(desc(processingJobs.createdAt)).limit(200);
  return NextResponse.json({ jobs: rows });
}
