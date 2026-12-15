import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, notifications } from "@/db/schema";
import { eq, and, gte } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getTool } from "@/lib/tools";
import { ensureSeed, getSetting, getActiveCampaignState } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { taipeiMidnightUtc } from "@/lib/taipei";
import { getSubtitleFileTranslateSettings, getAiTokenPricingSettings } from "@/lib/feature-settings-server";
import {
  prepareTokenCharge,
  spendTokenHold,
  settleTokenCharge,
  failTokenCharge,
  releaseTokenChargeReservation,
  logAiUsage,
} from "@/lib/token-billing-server";
import { estimateSubtitleTokens, resolveTokenUsage, sumTokenUsage, type TokenUsage } from "@/lib/token-pricing";
import { translateTextsWithAi, isNvidiaConfigured, AiError } from "@/lib/ai/nvidia";
import { buildTranslationPrompt } from "@/lib/translation";
import {
  validateSubtitleFileInput,
  subtitleFileTranslateGuard,
  chunkCues,
} from "@/lib/subtitle-translate";

// 字幕檔翻譯（批次 9，2026-12-15）：上傳 .srt/.vtt（瀏覽器端嚴格解析）
// → 逐條 AI 翻譯，時間軸/條數/順序不變。與字幕翻譯／AI 文案同一條
// 伺服器端 AI 文字路徑（模型由管理員在 /admin/features 第 42 區設定，
// 預設為已驗證的文字模型；模型留空時功能停用，絕不放行未驗證模型）。
// 長字幕檔分段翻譯（每段 ≤100 條），每段譯文句數嚴格驗證；任一段
// 失敗整份失敗。計費：依實際用量計算（各段用量加總，費率後台第 44 區
// 調整），執行前預扣預估點數（餘額 ≥ 預估即可），全部成功才多退少補
// （補扣以剩餘餘額為上限、差額免除），
// 失敗原子退款、明講沒有扣點。
// 絕不回傳原文充當譯文。
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF 防禦已攔截)" }, { status: 403 });
  }

  await ensureSeed();
  let user: Awaited<ReturnType<typeof requireUser>>;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入才能使用字幕檔翻譯" }, { status: 401 });
  }
  const maintenance = await getSetting("maintenance_mode", false);
  if (maintenance === true) return NextResponse.json({ error: "系統維護中，請稍後再試" }, { status: 503 });

  // 功能開關、單價與模型（管理員在 /admin/features 第 42 區設定；模型為空時絕不放行）
  const settings = await getSubtitleFileTranslateSettings();
  const guard = subtitleFileTranslateGuard(settings);
  if (guard) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const model = settings.model.trim();
  const tool = getTool("vid-subtitle-translate");
  if (!tool) return NextResponse.json({ error: "未知工具" }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "請求內容格式錯誤" }, { status: 400 });
  }
  const validated = validateSubtitleFileInput(body);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  const { cues, sourceLanguage, targetLanguage } = validated.input;
  const fileName =
    typeof body.fileName === "string" && body.fileName.trim()
      ? body.fileName.trim().slice(0, 120)
      : "字幕檔";

  // 每日任務上限（與其他工具共用；台北半夜 00:00 重算）
  const today = taipeiMidnightUtc();
  const todayJobs = await db
    .select()
    .from(processingJobs)
    .where(and(eq(processingJobs.userId, user.id), gte(processingJobs.createdAt, today)));
  if (todayJobs.length >= user.dailyLimit) {
    return NextResponse.json({ error: `已達每日 ${user.dailyLimit} 次上限` }, { status: 429 });
  }

  // 點數（伺服器端重新計算，不信任前端傳來的數字）：依實際用量計價，
  // 執行前預扣預估點數（與 /api/ai/estimate 顯示相同，活動/會員日/
  // 生日折扣照常套用），成功後依各段用量加總多退少補。
  // 預估以字幕總字數與條數推算（輸出約等長、含編號與分段開銷）。
  const inputBytes = Buffer.byteLength(cues.map((c) => c.text).join("\n"), "utf8");
  const campaignState = await getActiveCampaignState();
  const prepared = await prepareTokenCharge({
    user,
    label: "字幕檔翻譯",
    settings: await getAiTokenPricingSettings(),
    campaignState: {
      isFreeTrial: Boolean(campaignState.isFreeTrial),
      discountPercent: campaignState.discountPercent || 0,
    },
    estimatedTokens: estimateSubtitleTokens(cues.map((c) => c.text).join("\n"), true),
  });
  if (!prepared.ok) {
    return NextResponse.json({ error: prepared.error }, { status: 402 });
  }
  const charge = prepared.charge;

  if (!isNvidiaConfigured()) {
    await releaseTokenChargeReservation(charge, user.id);
    await logAiUsage({
      userId: user.id,
      toolId: "vid-subtitle-translate",
      model,
      status: "error",
      latencyMs: 0,
      inputBytes,
      outputBytes: 0,
      creditsCharged: 0,
      error: "AI 服務金鑰未設定",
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
      toolId: "vid-subtitle-translate",
      toolName: "字幕檔翻譯",
      category: "video",
      status: "processing",
      inputNames: [fileName],
      inputSize: inputBytes,
      creditsCharged: charge.holdPoints,
      engine: "AI 翻譯",
      params: { sourceLanguage, targetLanguage, cueCount: cues.length, model, estimatedPoints: charge.estimatedPoints },
    })
    .returning();

  const spent = await spendTokenHold(charge, user.id, job.id);
  if (!spent.ok) {
    await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: "點數不足", completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")));
    return NextResponse.json({ error: "點數不足" }, { status: 402 });
  }

  const startedAt = Date.now();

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
      toolId: "vid-subtitle-translate",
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
    // 分段翻譯：每段句數由 translateTextsWithAi 嚴格驗證（parseTranslationResponse），
    // 任一段回應句數不符就整份失敗退款，絕不讓譯文與時間軸錯位。
    const chunks = chunkCues(cues);
    const translatedTexts: string[] = [];
    const usages: TokenUsage[] = [];
    let latencyMs = 0;
    for (const chunk of chunks) {
      const { system, user: userPrompt } = buildTranslationPrompt(chunk, sourceLanguage, targetLanguage);
      const out = await translateTextsWithAi({
        model,
        system,
        user: userPrompt,
        expectedCount: chunk.length,
        planSlug: user.planSlug,
      });
      if (out.texts.length !== chunk.length) {
        throw new AiError("UPSTREAM", "翻譯回應句數不符，請再試一次", 502);
      }
      translatedTexts.push(...out.texts);
      usages.push(resolveTokenUsage(out.usage, `${system}\n${userPrompt}`, out.texts.join("\n")));
      latencyMs += out.latencyMs;
    }
    if (translatedTexts.length !== cues.length) {
      throw new AiError("UPSTREAM", "翻譯回應句數不符，請再試一次", 502);
    }
    const translated = cues.map((c, i) => ({ ...c, text: translatedTexts[i] }));
    const outputBytes = Buffer.byteLength(translatedTexts.join("\n"), "utf8");
    const updated = await db
      .update(processingJobs)
      .set({
        status: "completed",
        progress: 100,
        outputNames: [`${fileName.replace(/\.[^.]+$/, "")}_translated`],
        outputSize: outputBytes,
        completedAt: new Date(),
      })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (!updated.length) throw new AiError("UNKNOWN", "任務狀態異常，請稍後再試", 500);
    const usage = sumTokenUsage(usages);
    const settled = await settleTokenCharge({ charge, user, jobId: job.id, usage });
    await db.update(processingJobs).set({ creditsCharged: settled.finalPoints }).where(eq(processingJobs.id, job.id));
    await logAiUsage({
      userId: user.id,
      toolId: "vid-subtitle-translate",
      model,
      status: "success",
      latencyMs,
      inputBytes,
      outputBytes,
      creditsCharged: settled.finalPoints,
      usage,
      shortfallPoints: settled.shortfallPoints,
      estimatedPoints: charge.estimatedPoints,
      duePoints: settled.duePoints,
    });
    await db.insert(notifications).values({
      userId: user.id,
      type: "job_completed",
      title: "字幕檔翻譯完成",
      content: `「字幕檔翻譯」已翻譯完成（${cues.length} 條字幕）。`,
    });
    return NextResponse.json({
      ok: true,
      jobId: job.id,
      cues: translated,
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
    return failJob("字幕檔翻譯失敗，請稍後再試", "error", 500);
  }
}
