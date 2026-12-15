import { NextResponse } from "next/server";
import { db } from "@/db";
import { aiUsage, aiModelConfig } from "@/db/schema";
import { desc, sql, gte } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { listAiConfigs, AI_TOOL_DEFAULTS, type AiToolId } from "@/lib/ai/config";
import { isNvidiaConfigured } from "@/lib/ai/nvidia";

export async function GET() {
  await ensureSeed();
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const totals = await db
    .select({
      calls: sql<number>`count(*)::int`,
      success: sql<number>`count(case when ${aiUsage.status} = 'success' then 1 end)::int`,
      failed: sql<number>`count(case when ${aiUsage.status} = 'failed' then 1 end)::int`,
      rateLimited: sql<number>`count(case when ${aiUsage.status} = 'rate_limited' then 1 end)::int`,
      errors: sql<number>`count(case when ${aiUsage.status} = 'error' then 1 end)::int`,
      avgLatency: sql<number>`coalesce(avg(${aiUsage.latencyMs}), 0)::int`,
      totalCredits: sql<number>`coalesce(sum(${aiUsage.creditsCharged}), 0)::int`,
    })
    .from(aiUsage);

  const perModel = await db
    .select({
      model: aiUsage.model,
      calls: sql<number>`count(*)::int`,
      success: sql<number>`count(case when ${aiUsage.status} = 'success' then 1 end)::int`,
      avgLatency: sql<number>`coalesce(avg(${aiUsage.latencyMs}), 0)::int`,
      totalCredits: sql<number>`coalesce(sum(${aiUsage.creditsCharged}), 0)::int`,
    })
    .from(aiUsage)
    .groupBy(aiUsage.model)
    .orderBy(desc(sql`count(*)`));

  const perTool = await db
    .select({
      toolId: aiUsage.toolId,
      calls: sql<number>`count(*)::int`,
      success: sql<number>`count(case when ${aiUsage.status} = 'success' then 1 end)::int`,
      avgLatency: sql<number>`coalesce(avg(${aiUsage.latencyMs}), 0)::int`,
      totalCredits: sql<number>`coalesce(sum(${aiUsage.creditsCharged}), 0)::int`,
    })
    .from(aiUsage)
    .groupBy(aiUsage.toolId)
    .orderBy(desc(sql`count(*)`));

  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const daily = await db
    .select({
      day: sql<string>`to_char(${aiUsage.createdAt}, 'YYYY-MM-DD')`,
      calls: sql<number>`count(*)::int`,
      success: sql<number>`count(case when ${aiUsage.status} = 'success' then 1 end)::int`,
    })
    .from(aiUsage)
    .where(gte(aiUsage.createdAt, since))
    .groupBy(sql`to_char(${aiUsage.createdAt}, 'YYYY-MM-DD')`)
    .orderBy(sql`to_char(${aiUsage.createdAt}, 'YYYY-MM-DD')`);

  // 最近呼叫（含 token 數，後台查看）。舊資料庫尚未補 token 欄位時
  // 明確欄位查詢會失敗，退回不含 token 的欄位清單，頁面照常顯示。
  const baseColumns = {
    id: aiUsage.id,
    toolId: aiUsage.toolId,
    model: aiUsage.model,
    status: aiUsage.status,
    latencyMs: aiUsage.latencyMs,
    inputBytes: aiUsage.inputBytes,
    outputBytes: aiUsage.outputBytes,
    creditsCharged: aiUsage.creditsCharged,
    error: aiUsage.error,
    createdAt: aiUsage.createdAt,
  };
  let recent: Array<Record<string, unknown>>;
  let totalTokens = 0;
  try {
    recent = await db
      .select({
        ...baseColumns,
        promptTokens: aiUsage.promptTokens,
        completionTokens: aiUsage.completionTokens,
        totalTokens: aiUsage.totalTokens,
        usageEstimated: aiUsage.usageEstimated,
      })
      .from(aiUsage)
      .orderBy(desc(aiUsage.createdAt))
      .limit(50);
    const tokenSum = await db
      .select({ total: sql<number>`coalesce(sum(${aiUsage.totalTokens}), 0)::int` })
      .from(aiUsage);
    totalTokens = tokenSum[0]?.total ?? 0;
  } catch {
    recent = await db.select(baseColumns).from(aiUsage).orderBy(desc(aiUsage.createdAt)).limit(50);
  }

  const configs = await listAiConfigs();

  return NextResponse.json({
    keyConfigured: isNvidiaConfigured(),
    totals: { ...(totals[0] ?? { calls: 0, success: 0, failed: 0, rateLimited: 0, errors: 0, avgLatency: 0, totalCredits: 0 }), totalTokens },
    perModel,
    perTool,
    daily,
    recent,
    configs,
  });
}

export async function PATCH(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const toolId = String(body.toolId ?? "");
  const def = (AI_TOOL_DEFAULTS as Record<string, (typeof AI_TOOL_DEFAULTS)[AiToolId]>)[toolId];
  if (!def) return NextResponse.json({ error: "未知 AI 工具" }, { status: 400 });

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (body.model !== undefined) {
    const model = String(body.model);
    if (!def.allowedModels.includes(model as never)) {
      return NextResponse.json({ error: `此工具不支援模型 ${model}` }, { status: 400 });
    }
    patch.model = model;
  }
  if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
  if (body.creditCost !== undefined) {
    const cost = Number(body.creditCost);
    if (!Number.isFinite(cost) || cost < 0 || cost > 1000) {
      return NextResponse.json({ error: "點數需介於 0–1000" }, { status: 400 });
    }
    patch.creditCost = Math.floor(cost);
  }

  await db
    .insert(aiModelConfig)
    .values({ toolId, model: (patch.model as string) ?? def.defaultModel, enabled: (patch.enabled as boolean) ?? true, creditCost: (patch.creditCost as number) ?? def.creditCost })
    .onConflictDoUpdate({ target: aiModelConfig.toolId, set: patch });
  await audit(admin.id, "update_ai_config", "ai_tool", toolId, JSON.stringify(patch));

  return NextResponse.json({ ok: true });
}
