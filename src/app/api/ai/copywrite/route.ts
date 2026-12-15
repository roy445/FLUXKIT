import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, aiUsage, notifications } from "@/db/schema";
import { eq, and, gte } from "drizzle-orm";
import { requireUser, spendCredits, refundCredits, ensureWallet } from "@/lib/auth";
import { getTool } from "@/lib/tools";
import { ensureSeed, getSetting, getActiveCampaignState } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { calculateAiToolCost } from "@/lib/pricing";
import { applyMemberPricing } from "@/lib/membership";
import { reserveBirthdayDayUse, releaseBirthdayDayUse } from "@/lib/birthday";
import { taipeiDateString } from "@/lib/gift";
import { taipeiMidnightUtc } from "@/lib/taipei";
import { getAiCopywriteSettings } from "@/lib/feature-settings-server";
import { generateTextWithAi, isNvidiaConfigured, AiError } from "@/lib/ai/nvidia";
import {
  validateCopywriteInput,
  buildCopywritePrompt,
  cleanCopywriteOutput,
  copywriteGuard,
} from "@/lib/document-tools";

// AI 文案產生（文件工具批次 4，2026-12-15）：主題 + 類型 + 語氣 + 長度 → 文案。
// 與字幕翻譯同一條伺服器端 AI 文字路徑（模型由管理員在 /admin/features 第 33 區設定，
// 預設為已驗證的文字模型；模型留空時功能停用，絕不放行未驗證模型）。
// 計費：生成成功才扣點。任何失敗（未設定、點數不足、模型錯誤、回應為空）
// 都不扣點；已預扣的點數立即退回。絕不回傳範本文案充數，錯誤一律白話。
export const maxDuration = 120;

async function logUsage(row: {
  userId: string | null;
  toolId: string;
  model: string;
  status: string;
  latencyMs: number;
  inputBytes: number;
  outputBytes: number;
  creditsCharged: number;
  error?: string | null;
}) {
  try {
    await db.insert(aiUsage).values({
      userId: row.userId,
      toolId: row.toolId,
      model: row.model,
      status: row.status,
      latencyMs: row.latencyMs,
      inputBytes: row.inputBytes,
      outputBytes: row.outputBytes,
      creditsCharged: row.creditsCharged,
      error: row.error ?? null,
    });
  } catch {
    // 用量紀錄失敗不應拖垮主流程
  }
}

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF 防禦已攔截)" }, { status: 403 });
  }

  await ensureSeed();
  let user: Awaited<ReturnType<typeof requireUser>>;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入才能使用 AI 文案產生" }, { status: 401 });
  }
  const maintenance = await getSetting("maintenance_mode", false);
  if (maintenance === true) return NextResponse.json({ error: "系統維護中，請稍後再試" }, { status: 503 });

  // 功能開關、單價與模型（管理員在 /admin/features 第 33 區設定；模型為空時絕不放行）
  const settings = await getAiCopywriteSettings();
  const guard = copywriteGuard(settings);
  if (guard) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const model = settings.model.trim();
  const tool = getTool("doc-ai-copy");
  if (!tool) return NextResponse.json({ error: "未知工具" }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "請求內容格式錯誤" }, { status: 400 });
  }
  const validated = validateCopywriteInput(body);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  const input = validated.input;

  // 每日任務上限（與其他工具共用；台北半夜 00:00 重算）
  const today = taipeiMidnightUtc();
  const todayJobs = await db
    .select()
    .from(processingJobs)
    .where(and(eq(processingJobs.userId, user.id), gte(processingJobs.createdAt, today)));
  if (todayJobs.length >= user.dailyLimit) {
    return NextResponse.json({ error: `已達每日 ${user.dailyLimit} 次上限` }, { status: 429 });
  }

  // 點數（伺服器端重新計算，不信任前端傳來的數字）：
  // 管理員單價 → 全站活動（免費試用／折扣）→ 會員定價（會員日／生日）。
  const campaignState = await getActiveCampaignState();
  const aiPricing = calculateAiToolCost(
    tool,
    Math.max(0, Math.floor(Number(settings.pricePoints) || 0)),
    user.canProMode,
    {
      isFreeTrial: Boolean(campaignState.isFreeTrial),
      discountPercent: campaignState.discountPercent || 0,
    },
  );
  const todayStr = taipeiDateString();
  let memberPricing = applyMemberPricing({
    planSlug: user.planSlug,
    baseCost: aiPricing.totalCost,
    birthdayToday: user.isBirthdayToday,
    birthdayUsesLeft: user.birthdayUsesLeft,
  });
  let birthdayUseReserved = false;
  if (memberPricing.consumesBirthdayUse) {
    birthdayUseReserved = await reserveBirthdayDayUse(user.id, todayStr);
    if (!birthdayUseReserved) {
      memberPricing = applyMemberPricing({
        planSlug: user.planSlug,
        baseCost: aiPricing.totalCost,
        birthdayToday: false,
        birthdayUsesLeft: 0,
      });
    }
  }
  const cost = memberPricing.finalCost;
  const wallet = await ensureWallet(user.id);
  if (wallet.balance < cost) {
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    return NextResponse.json(
      { error: `點數不足：AI 文案產生需要 ${cost} 點，目前餘額 ${wallet.balance} 點` },
      { status: 402 },
    );
  }

  const { system, user: userPrompt } = buildCopywritePrompt(input);
  const inputBytes = Buffer.byteLength(userPrompt, "utf8");

  if (!isNvidiaConfigured()) {
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    await logUsage({
      userId: user.id,
      toolId: "doc-ai-copy",
      model,
      status: "error",
      latencyMs: 0,
      inputBytes,
      outputBytes: 0,
      creditsCharged: 0,
      error: "NVIDIA_API_KEY 未設定",
    });
    return NextResponse.json(
      { error: "AI 功能尚未設定：管理員尚未設定 AI 服務金鑰，請稍後再試（沒有扣點）" },
      { status: 503 },
    );
  }

  // 建立任務並先扣點；失敗時依原子轉移退款（只有仍為 processing 才退）。
  const [job] = await db
    .insert(processingJobs)
    .values({
      userId: user.id,
      toolId: "doc-ai-copy",
      toolName: "AI 文案產生",
      category: "document",
      status: "processing",
      inputNames: [`文案主題：${input.topic.slice(0, 60)}`],
      inputSize: inputBytes,
      creditsCharged: cost,
      engine: "AI 文案生成",
      params: { type: input.type, tone: input.tone, length: input.length, model },
    })
    .returning();

  const spent = await spendCredits(user.id, cost, job.id, "使用 AI 文案產生");
  if (!spent.ok) {
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: "點數不足", completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")));
    return NextResponse.json({ error: "點數不足" }, { status: 402 });
  }

  const startedAt = Date.now();

  async function failJob(rawMessage: string, status: string, httpStatus: number) {
    // 失敗一律明講沒有扣點（退款在下方原子轉移成功時執行）。
    const message = rawMessage.includes("沒有扣點") ? rawMessage : `${rawMessage}（沒有扣點）`;
    const updated = await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: message, completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (updated.length) {
      await refundCredits(user.id, cost, job.id, "AI 文案產生失敗退款");
      if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    }
    await logUsage({
      userId: user.id,
      toolId: "doc-ai-copy",
      model,
      status,
      latencyMs: Date.now() - startedAt,
      inputBytes,
      outputBytes: 0,
      creditsCharged: 0,
      error: message,
    });
    return NextResponse.json({ error: message }, { status: httpStatus });
  }

  try {
    const out = await generateTextWithAi({ model, system, user: userPrompt, planSlug: user.planSlug });
    const text = cleanCopywriteOutput(out.text);
    if (!text) {
      return failJob("AI 文案未收到回應，請稍後再試（沒有扣點）", "failed", 502);
    }
    const outputBytes = Buffer.byteLength(text, "utf8");
    const updated = await db
      .update(processingJobs)
      .set({ status: "completed", progress: 100, outputNames: ["ai_copy.txt"], outputSize: outputBytes, completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (!updated.length) throw new AiError("UNKNOWN", "任務狀態異常，請稍後再試（沒有扣點）", 500);
    await logUsage({
      userId: user.id,
      toolId: "doc-ai-copy",
      model,
      status: "success",
      latencyMs: out.latencyMs,
      inputBytes,
      outputBytes,
      creditsCharged: cost,
    });
    await db.insert(notifications).values({
      userId: user.id,
      type: "job_completed",
      title: "AI 文案完成",
      content: "「AI 文案產生」已生成完成。",
    });
    return NextResponse.json({
      ok: true,
      jobId: job.id,
      text,
      creditsCharged: cost,
      balance: spent.balance,
    });
  } catch (e) {
    if (e instanceof AiError) {
      const status =
        e.code === "RATE_LIMITED" ? "rate_limited" : e.code === "TIMEOUT" || e.code === "UPSTREAM" ? "failed" : "error";
      return failJob(e.message, status, e.status);
    }
    return failJob("AI 文案產生失敗，請稍後再試（沒有扣點）", "error", 500);
  }
}
