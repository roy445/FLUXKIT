import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs } from "@/db/schema";
import { eq, and, gte } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed, getActiveCampaignState } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { getSubtitleTranslationSettings, getAiTokenPricingSettings } from "@/lib/feature-settings-server";
import {
  prepareTokenCharge,
  spendTokenHold,
  settleTokenCharge,
  failTokenCharge,
  releaseTokenChargeReservation,
  logAiUsage,
} from "@/lib/token-billing-server";
import { estimateSubtitleTokens, resolveTokenUsage } from "@/lib/token-pricing";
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
// 計費規則：依實際用量計算（費率後台第 44 區調整），執行前預扣預估
// 點數（餘額 ≥ 預估即可），成功後多退少補（補扣以剩餘餘額為上限、
// 差額免除）；任何失敗（模型未設定、點數不足、
// 模型錯誤、回應格式異常）都不扣點、預扣全額退回。絕不回傳原文充當翻譯。
export const maxDuration = 120;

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

  // 點數（伺服器端為準，不信任前端傳來的數字）：依實際用量計價，
  // 執行前預扣預估點數（與 /api/ai/estimate 顯示相同，活動/會員日/
  // 生日折扣照常套用），成功後依真實用量多退少補。
  // 預估以字幕總字數與句數推算（輸出約等長、含逐句編號開銷）。
  const campaignState = await getActiveCampaignState();
  const prepared = await prepareTokenCharge({
    user,
    label: "字幕翻譯",
    settings: await getAiTokenPricingSettings(),
    campaignState: {
      isFreeTrial: Boolean(campaignState.isFreeTrial),
      discountPercent: campaignState.discountPercent || 0,
    },
    estimatedTokens: estimateSubtitleTokens(segments.map((seg) => seg.text).join("\n"), false),
  });
  if (!prepared.ok) {
    return NextResponse.json({ error: prepared.error }, { status: 402 });
  }
  const charge = prepared.charge;

  if (!isNvidiaConfigured()) {
    await releaseTokenChargeReservation(charge, user.id);
    await logAiUsage({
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
      creditsCharged: charge.holdPoints,
      engine: "AI 翻譯",
      params: { targetLanguage, sourceLanguage, model, estimatedPoints: charge.estimatedPoints },
    })
    .returning();

  const spent = await spendTokenHold(charge, user.id, job.id);
  if (!spent.ok) {
    await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: "點數不足", completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")));
    return NextResponse.json({ error: "點數不足（沒有扣點）" }, { status: 402 });
  }

  const startedAt = Date.now();
  const inputBytes = Buffer.byteLength(segments.map((s) => s.text).join("\n"), "utf8");

  async function failJob(rawMessage: string, status: string, httpStatus: number) {
    const message = rawMessage.includes("沒有扣點") ? rawMessage : `${rawMessage}（沒有扣點）`;
    const updated = await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: message, completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (updated.length) {
      await failTokenCharge({ charge, userId: user.id, jobId: job.id });
    }
    await logAiUsage({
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
    const usage = resolveTokenUsage(out.usage, `${system}\n${userPrompt}`, out.texts.join("\n"));
    const settled = await settleTokenCharge({ charge, user, jobId: job.id, usage });
    await db.update(processingJobs).set({ creditsCharged: settled.finalPoints }).where(eq(processingJobs.id, job.id));
    await logAiUsage({
      userId: user.id,
      toolId: "vid-subtitles",
      model,
      status: "success",
      latencyMs: out.latencyMs,
      inputBytes,
      outputBytes,
      creditsCharged: settled.finalPoints,
      usage,
      shortfallPoints: settled.shortfallPoints,
      estimatedPoints: charge.estimatedPoints,
      duePoints: settled.duePoints,
    });
    return NextResponse.json({
      ok: true,
      jobId: job.id,
      segments: translated,
      creditsCharged: settled.finalPoints,
      estimatedPoints: charge.estimatedPoints,
      balance: settled.balance,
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
