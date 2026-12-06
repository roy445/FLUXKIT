import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, aiUsage } from "@/db/schema";
import { eq, and, gte } from "drizzle-orm";
import { requireUser, spendCredits, refundCredits, ensureWallet } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { getSubtitleTranslationSettings } from "@/lib/feature-settings-server";
import {
  translateTextsWithAi,
  isNvidiaConfigured,
  AiError,
} from "@/lib/ai/nvidia";
import {
  translationGuard,
  validateTranslationInput,
  buildTranslationPrompt,
} from "@/lib/translation";
import { taipeiMidnightUtc } from "@/lib/taipei";

// 字幕翻譯（AI 翻譯）：逐句翻譯，時間軸不變。
// 計費規則：成功才扣點。任何失敗（模型未設定、點數不足、模型錯誤、回應格式異常）
// 都不扣點；已預扣的點數立即退回。絕不回傳原文充當翻譯。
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
    return NextResponse.json({ error: "請先登入才能使用字幕翻譯" }, { status: 401 });
  }

  // 功能開關與模型設定（管理員在後台功能設定填寫；模型為空時絕不放行）
  const settings = await getSubtitleTranslationSettings();
  const guard = translationGuard(settings);
  if (guard) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const model = settings.model.trim();

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "請求內容格式錯誤" }, { status: 400 });
  }
  const validated = validateTranslationInput(body);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  const { segments, targetLanguage, sourceLanguage } = validated.input;

  // 每日任務上限（與其他 AI 工具共用；台北半夜 00:00 重算）
  const today = taipeiMidnightUtc();
  const todayJobs = await db
    .select()
    .from(processingJobs)
    .where(and(eq(processingJobs.userId, user.id), gte(processingJobs.createdAt, today)));
  if (todayJobs.length >= user.dailyLimit) {
    return NextResponse.json({ error: `已達每日 ${user.dailyLimit} 次上限` }, { status: 429 });
  }

  // 點數（伺服器端為準，不信任前端傳來的數字）
  const cost = Math.max(0, Math.floor(Number(settings.pricePoints) || 0));
  const wallet = await ensureWallet(user.id);
  if (wallet.balance < cost) {
    return NextResponse.json(
      { error: `點數不足：字幕翻譯需要 ${cost} 點，目前餘額 ${wallet.balance} 點` },
      { status: 402 }
    );
  }

  if (!isNvidiaConfigured()) {
    await logUsage({
      userId: user.id,
      toolId: "vid-subtitles",
      model,
      status: "error",
      latencyMs: 0,
      inputBytes: Buffer.byteLength(segments.map((s) => s.text).join("\n"), "utf8"),
      outputBytes: 0,
      creditsCharged: 0,
      error: "NVIDIA_API_KEY 未設定",
    });
    return NextResponse.json(
      { error: "AI 功能尚未設定：管理員尚未設定 AI 服務金鑰，請稍後再試" },
      { status: 503 }
    );
  }

  // 建立任務並先扣點；失敗時退款（只有仍為 processing 才退，避免重複退款）
  const [job] = await db
    .insert(processingJobs)
    .values({
      userId: user.id,
      toolId: "vid-subtitles",
      toolName: "影片字幕（AI 翻譯）",
      category: "video",
      status: "processing",
      inputNames: [`字幕翻譯 ${segments.length} 句`],
      inputSize: Buffer.byteLength(segments.map((s) => s.text).join("\n"), "utf8"),
      creditsCharged: cost,
      engine: "AI 翻譯",
      params: { targetLanguage, sourceLanguage, model },
    })
    .returning();

  const spent = await spendCredits(user.id, cost, job.id, "字幕翻譯（AI 翻譯）");
  if (!spent.ok) {
    return NextResponse.json({ error: "點數不足" }, { status: 402 });
  }

  const startedAt = Date.now();
  const inputBytes = Buffer.byteLength(segments.map((s) => s.text).join("\n"), "utf8");

  async function failJob(message: string, status: string, httpStatus: number) {
    const updated = await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: message, completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (updated.length) {
      await refundCredits(user.id, cost, job.id, "字幕翻譯失敗退款");
    }
    await logUsage({
      userId: user.id,
      toolId: "vid-subtitles",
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
    const { system, user: userPrompt } = buildTranslationPrompt(segments, sourceLanguage, targetLanguage);
    const out = await translateTextsWithAi({
      model,
      system,
      user: userPrompt,
      expectedCount: segments.length,
      planSlug: user.planSlug,
    });
    const translated = segments.map((s, i) => ({ ...s, text: out.texts[i] }));
    const outputBytes = Buffer.byteLength(translated.map((s) => s.text).join("\n"), "utf8");
    const updated = await db
      .update(processingJobs)
      .set({ status: "completed", progress: 100, outputNames: ["translated.srt"], outputSize: outputBytes, completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (!updated.length) throw new AiError("UNKNOWN", "任務狀態異常", 500);
    await logUsage({
      userId: user.id,
      toolId: "vid-subtitles",
      model,
      status: "success",
      latencyMs: out.latencyMs,
      inputBytes,
      outputBytes,
      creditsCharged: cost,
    });
    return NextResponse.json({
      ok: true,
      jobId: job.id,
      segments: translated,
      creditsCharged: cost,
      balance: spent.balance,
    });
  } catch (e) {
    if (e instanceof AiError) {
      const status =
        e.code === "RATE_LIMITED" ? "rate_limited" : e.code === "TIMEOUT" || e.code === "UPSTREAM" ? "failed" : "error";
      return failJob(e.message, status, e.status);
    }
    return failJob("翻譯失敗，請稍後再試", "error", 500);
  }
}
