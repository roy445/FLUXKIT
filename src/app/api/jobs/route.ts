import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, processingTools, notifications } from "@/db/schema";
import { eq, desc, and, gte } from "drizzle-orm";
import { requireUser, spendCredits, refundCredits, ensureWallet } from "@/lib/auth";
import { getTool } from "@/lib/tools";
import { ensureSeed, getSetting } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const jobs = await db.select().from(processingJobs).where(eq(processingJobs.userId, user.id)).orderBy(desc(processingJobs.createdAt)).limit(100);
    return NextResponse.json({ jobs });
  } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
}

import { validateCsrfOrigin, sanitizeFileName, sanitizeProcessingParams } from "@/lib/security";

export async function POST(req: Request) {
  // 滲透防禦: CSRF 來源防偽驗證
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF 防禦已攔截)" }, { status: 403 });
  }

  await ensureSeed();
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "請先登入" }, { status: 401 }); }
  const maintenance = await getSetting("maintenance_mode", false);
  if (maintenance === true) return NextResponse.json({ error: "系統維護中，請稍後再試" }, { status: 503 });

  const { toolId, inputNames, inputSize, params } = await req.json();
  const tool = getTool(toolId);
  if (!tool) return NextResponse.json({ error: "未知工具" }, { status: 400 });
  if (!Array.isArray(inputNames) || !inputNames.length) return NextResponse.json({ error: "請提供輸入檔案" }, { status: 400 });

  // 滲透防禦: 檔名淨化，防範 Directory Traversal
  const safeInputNames = inputNames.slice(0, 50).map((n) => sanitizeFileName(String(n)));
  const safeParams = sanitizeProcessingParams(params ?? {});

  if (safeInputNames.length > user.maxBatch && tool.multiFile) {
    return NextResponse.json({ error: `批次上限 ${user.maxBatch} 個檔案` }, { status: 400 });
  }
  if (Number(inputSize) > user.maxFileSizeMb * 1024 * 1024 * Math.max(1, safeInputNames.length)) {
    return NextResponse.json({ error: "檔案超過方案容量上限" }, { status: 400 });
  }

  // daily limit
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayJobs = await db.select().from(processingJobs).where(and(eq(processingJobs.userId, user.id), gte(processingJobs.createdAt, today)));
  if (todayJobs.length >= user.dailyLimit) return NextResponse.json({ error: `已達每日 ${user.dailyLimit} 次上限` }, { status: 429 });

  // tool enabled check
  const toolRows = await db.select().from(processingTools).where(eq(processingTools.id, toolId)).limit(1);
  const dbTool = toolRows[0];
  if (dbTool && (!dbTool.isEnabled || dbTool.isMaintenance)) return NextResponse.json({ error: "此工具維護中" }, { status: 503 });

  // 動態點數計算：結合 2K/4K 等輸出參數、PRO 會員資格（非 PRO 享受 PRO 功能改為 5 倍）、與全站營運活動（免費試用/折扣）
  const { calculateDynamicToolCost } = await import("@/lib/pricing");
  const { getActiveCampaignState } = await import("@/lib/seed");
  const campaignState = await getActiveCampaignState();
  const isPro = user.canProMode;

  const pricing = calculateDynamicToolCost(
    tool,
    safeParams,
    safeInputNames.length,
    isPro,
    {
      isFreeTrial: Boolean(campaignState.isFreeTrial),
      discountPercent: campaignState.discountPercent || 0,
      title: campaignState.title || undefined,
      bannerMessage: campaignState.bannerMessage || undefined,
    }
  );

  const cost = pricing.totalCost;
  const wallet = await ensureWallet(user.id);

  if (wallet.balance < cost) {
    const tip = (!isPro && tool.requiresPro)
      ? `PRO 旗艦功能：本次消耗 ${cost} 點（PRO 會員特惠僅需 ${pricing.baseCost * Math.max(1, safeInputNames.length)} 點），您目前餘額為 ${wallet.balance} 點。`
      : `點數不足：本工作需要 ${cost} 點，目前餘額 ${wallet.balance} 點`;
    return NextResponse.json({ error: tip }, { status: 402 });
  }

  const [job] = await db.insert(processingJobs).values({
    userId: user.id,
    toolId,
    toolName: tool.name,
    category: tool.category,
    status: "processing",
    inputNames: safeInputNames,
    inputSize: Number(inputSize) || 0,
    creditsCharged: cost,
    engine: tool.engine,
    params: safeParams,
  }).returning();

  const spentNote = pricing.isFreeTrial
    ? `使用 ${tool.name}（全站限時免費試用）`
    : `使用 ${tool.name}${!isPro && tool.requiresPro ? "（一般會員 5x 體驗）" : ""}`;

  const spent = await spendCredits(user.id, cost, job.id, spentNote);
  if (!spent.ok) return NextResponse.json({ error: "點數不足" }, { status: 402 });
  return NextResponse.json({ job, creditsCharged: cost, multiplier: pricing.multiplier, pricing });
}

export async function PATCH(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF Protected)" }, { status: 403 });
  }

  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
  const { jobId, status, outputNames, outputSize, errorMessage } = await req.json();
  const safeOutputNames = Array.isArray(outputNames) ? outputNames.map((n) => sanitizeFileName(String(n))) : [];
  const rows = await db.select().from(processingJobs).where(eq(processingJobs.id, jobId)).limit(1);
  const job = rows[0];
  if (!job || job.userId !== user.id) return NextResponse.json({ error: "查無任務" }, { status: 404 });
  if (status === "completed") {
    await db.update(processingJobs).set({ status: "completed", progress: 100, outputNames: outputNames ?? [], outputSize: Number(outputSize) || 0, completedAt: new Date() }).where(eq(processingJobs.id, jobId));
    await db.insert(notifications).values({ userId: user.id, type: "job_completed", title: "任務完成", content: `「${job.toolName}」已處理完成，可至歷史紀錄下載結果。` });
  } else if (status === "failed") {
    await db.update(processingJobs).set({ status: "failed", errorMessage: String(errorMessage ?? "處理失敗"), completedAt: new Date() }).where(eq(processingJobs.id, jobId));
    await refundCredits(user.id, job.creditsCharged, job.id, `任務失敗退款：${job.toolName}`);
    await db.insert(notifications).values({ userId: user.id, type: "job_failed", title: "任務失敗", content: `「${job.toolName}」失敗：${errorMessage}。已退回 ${job.creditsCharged} 點。` });
  } else if (status === "cancelled") {
    await db.update(processingJobs).set({ status: "cancelled", completedAt: new Date() }).where(eq(processingJobs.id, jobId));
    await refundCredits(user.id, job.creditsCharged, job.id, `任務取消退款：${job.toolName}`);
  }
  return NextResponse.json({ ok: true });
}
