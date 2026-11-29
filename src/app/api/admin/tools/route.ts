import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingTools, processingJobs } from "@/db/schema";
import { eq, asc, sql } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const rows = await db.select().from(processingTools).orderBy(asc(processingTools.category));

  // 統計所有工具的實際調用次數與點數消耗
  const usageStats = await db
    .select({
      toolId: processingJobs.toolId,
      totalCalls: sql<number>`count(*)::int`,
      totalCredits: sql<number>`coalesce(sum(${processingJobs.creditsCharged}), 0)::int`,
      completedCalls: sql<number>`count(case when ${processingJobs.status} = 'completed' then 1 end)::int`,
      failedCalls: sql<number>`count(case when ${processingJobs.status} = 'failed' then 1 end)::int`,
    })
    .from(processingJobs)
    .groupBy(processingJobs.toolId);

  // 聚合 AI 總用量指標
  let aiTotalCalls = 0;
  let aiTotalCredits = 0;
  const statsMap: Record<string, { totalCalls: number; totalCredits: number; completedCalls: number; failedCalls: number }> = {};

  usageStats.forEach((s) => {
    statsMap[s.toolId] = s;
  });

  rows.forEach((t) => {
    if (t.isAi) {
      const s = statsMap[t.id];
      if (s) {
        aiTotalCalls += s.totalCalls;
        aiTotalCredits += s.totalCredits;
      }
    }
  });

  return NextResponse.json({
    tools: rows,
    statsMap,
    aiSummary: {
      totalAiTools: rows.filter((t) => t.isAi).length,
      aiTotalCalls,
      aiTotalCredits,
    },
  });
}

export async function PATCH(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const { id, ...fields } = await req.json();

  const patch: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (fields.creditCost !== undefined) patch.creditCost = Number(fields.creditCost);
  if (fields.maxFileSizeMb !== undefined) patch.maxFileSizeMb = Number(fields.maxFileSizeMb);
  if (fields.isEnabled !== undefined) patch.isEnabled = Boolean(fields.isEnabled);
  if (fields.isMaintenance !== undefined) patch.isMaintenance = Boolean(fields.isMaintenance);
  if (fields.isAi !== undefined) patch.isAi = Boolean(fields.isAi);
  if (fields.aiModel !== undefined) patch.aiModel = String(fields.aiModel);
  if (fields.name !== undefined) patch.name = String(fields.name);
  if (fields.description !== undefined) patch.description = String(fields.description);

  await db.update(processingTools).set(patch).where(eq(processingTools.id, id));
  await audit(admin.id, "update_tool", "tool", id, JSON.stringify(patch));

  return NextResponse.json({ ok: true });
}
