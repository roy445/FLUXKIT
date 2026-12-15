import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, notifications } from "@/db/schema";
import { eq, and, gte } from "drizzle-orm";
import { requireUser, spendCredits, refundCredits, ensureWallet } from "@/lib/auth";
import { getTool } from "@/lib/tools";
import { ensureSeed, getSetting, getActiveCampaignState } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { calculateAiToolCost } from "@/lib/pricing";
import { applyMemberPricing, isEarlyAccessActive, canUseEarlyAccessTool } from "@/lib/membership";
import { reserveBirthdayDayUse, releaseBirthdayDayUse } from "@/lib/birthday";
import { taipeiDateString } from "@/lib/gift";
import { taipeiMidnightUtc } from "@/lib/taipei";
import {
  editImageWithAi,
  generateImageWithAi,
  ocrImageWithAi,
  isNvidiaConfigured,
  AiError,
} from "@/lib/ai/nvidia";
import { getAiConfig, isAiToolId, type AiToolId } from "@/lib/ai/config";
import { getAiTokenPricingSettings } from "@/lib/feature-settings-server";
import {
  prepareTokenCharge,
  spendTokenHold,
  settleTokenCharge,
  failTokenCharge,
  releaseTokenChargeReservation,
  logAiUsage,
  type PreparedTokenCharge,
} from "@/lib/token-billing-server";
import { estimateOcrTokens, resolveTokenUsage } from "@/lib/token-pricing";
import { objectRemovePrompt, colorizePrompt, stylePrompt } from "@/lib/ai-image-tools";

// AI 生成可能需要 2 分鐘以上（免費方案排隊）；Render 不設短超時，設高一點。
export const maxDuration = 180;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 單張輸入圖片上限 10MB
const MAX_PROMPT_CHARS = 2000;

function base64Bytes(b64: string): number {
  const clean = b64.replace(/^data:[^;]+;base64,/, "");
  return Math.floor((clean.length * 3) / 4);
}

function stripDataUrl(b64: string): string {
  return b64.replace(/^data:[^;]+;base64,/, "");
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
    return NextResponse.json({ error: "請先登入才能使用 AI 功能" }, { status: 401 });
  }
  const maintenance = await getSetting("maintenance_mode", false);
  if (maintenance === true) return NextResponse.json({ error: "系統維護中，請稍後再試" }, { status: 503 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "請求內容格式錯誤" }, { status: 400 });
  }

  const toolId = String(body.toolId ?? "");
  if (!isAiToolId(toolId)) {
    return NextResponse.json({ error: "此工具沒有 AI 模式" }, { status: 400 });
  }
  const tool = getTool(toolId);
  if (!tool) return NextResponse.json({ error: "未知工具" }, { status: 400 });
  const toolName = tool.name;
  if (tool.comingSoon) return NextResponse.json({ error: "此工具尚未開放，敬請期待" }, { status: 503 });
  // 搶先體驗：到期前只有 ULTIMATE 能用（伺服器端強制，前端徽章只是提示）。
  if (isEarlyAccessActive(tool.earlyAccessUntil) && !canUseEarlyAccessTool(user.planSlug)) {
    return NextResponse.json({ error: "此工具為 ULTIMATE 搶先體驗，尚未開放一般會員使用" }, { status: 403 });
  }

  const config = await getAiConfig(toolId as AiToolId);
  // 只有這四個工具有本地模式；AI-only 工具（擴圖/文生圖/批次 5）不能叫使用者改用本地。
  const hasLocalMode = ["img-upscale", "img-repair", "img-bgremove", "img-ocr"].includes(toolId);
  if (!config.enabled) {
    return NextResponse.json(
      { error: hasLocalMode ? "此 AI 模式目前已由管理員停用，請改用本地模式" : "此 AI 功能目前已由管理員停用，請稍後再試" },
      { status: 503 },
    );
  }
  // 管理員可於後台指定 allowedModels 內的模型；請求帶 model 時必須在允許清單內
  const requestedModel = typeof body.model === "string" ? body.model : null;
  const model = requestedModel && config.allowedModels.includes(requestedModel as never)
    ? (requestedModel as typeof config.model)
    : config.model;

  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, MAX_PROMPT_CHARS) : "";
  const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
  const imageMime = typeof body.imageMime === "string" ? body.imageMime : "image/png";

  // 輸入驗證（依工具）
  if (toolId === "img-generate") {
    if (!prompt.trim()) return NextResponse.json({ error: "請輸入圖片描述" }, { status: 400 });
  } else if (!imageBase64) {
    return NextResponse.json({ error: "請提供圖片" }, { status: 400 });
  } else if (base64Bytes(imageBase64) > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "圖片超過 10MB 上限，請先壓縮或裁切" }, { status: 400 });
  }
  if (prompt.length > MAX_PROMPT_CHARS) {
    return NextResponse.json({ error: "提示詞過長（上限 2000 字）" }, { status: 400 });
  }

  // 每日任務上限（與本地工具共用；台北半夜 00:00 重算，不是伺服器半夜）
  const today = taipeiMidnightUtc();
  const todayJobs = await db
    .select()
    .from(processingJobs)
    .where(and(eq(processingJobs.userId, user.id), gte(processingJobs.createdAt, today)));
  if (todayJobs.length >= user.dailyLimit) {
    return NextResponse.json({ error: `已達每日 ${user.dailyLimit} 次上限` }, { status: 429 });
  }

  // 點數（伺服器端重新計算，不信任前端傳來的數字）。
  // AI OCR 依實際用量計價（費率後台第 44 區調整）：預扣預估點數
  // （餘額 ≥ 預估即可），成功後多退少補（補扣以剩餘餘額為上限、
  // 差額免除）。圖片 AI 工具沒有用量回報，維持固定價。
  const campaignState = await getActiveCampaignState();
  const todayStr = taipeiDateString();
  let charge: PreparedTokenCharge | null = null;
  let cost: number;
  let birthdayUseReserved = false;
  if (toolId === "img-ocr") {
    const prepared = await prepareTokenCharge({
      user,
      label: "AI 文字辨識",
      settings: await getAiTokenPricingSettings(),
      campaignState: {
        isFreeTrial: Boolean(campaignState.isFreeTrial),
        discountPercent: campaignState.discountPercent || 0,
      },
      estimatedTokens: estimateOcrTokens(base64Bytes(imageBase64)),
    });
    if (!prepared.ok) {
      return NextResponse.json({ error: prepared.error }, { status: 402 });
    }
    charge = prepared.charge;
    cost = charge.holdPoints;
  } else {
    const aiPricing = calculateAiToolCost(tool, config.creditCost, user.canProMode, {
      isFreeTrial: Boolean(campaignState.isFreeTrial),
      discountPercent: campaignState.discountPercent || 0,
    });
    // 會員定價（伺服器端為準）：會員日折扣／生日當天上限 10 點，取較低價、不疊加。
    // 生日特惠要先原子性預約一次次數；預約失敗（並行搶光）時退回會員日價重算。
    let memberPricing = applyMemberPricing({
      planSlug: user.planSlug,
      baseCost: aiPricing.totalCost,
      birthdayToday: user.isBirthdayToday,
      birthdayUsesLeft: user.birthdayUsesLeft,
    });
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
    cost = memberPricing.finalCost;
    const wallet = await ensureWallet(user.id);
    if (wallet.balance < cost) {
      if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
      return NextResponse.json({ error: `點數不足：AI 模式需要 ${cost} 點，目前餘額 ${wallet.balance} 點` }, { status: 402 });
    }
  }

  // 金鑰未設定：明確 503，並記錄一次用量（status=error），方便管理員在後台看到
  if (!isNvidiaConfigured()) {
    if (charge) await releaseTokenChargeReservation(charge, user.id);
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    await logAiUsage({
      userId: user.id,
      toolId,
      model,
      status: "error",
      latencyMs: 0,
      inputBytes: base64Bytes(imageBase64),
      outputBytes: 0,
      creditsCharged: 0,
      error: "NVIDIA_API_KEY 未設定",
    });
    return NextResponse.json(
      { error: hasLocalMode ? "AI 功能尚未設定：管理員尚未設定 AI 服務金鑰，請改用本地模式" : "AI 功能尚未設定：管理員尚未設定 AI 服務金鑰，請稍後再試" },
      { status: 503 }
    );
  }

  // 建立任務並先扣點；失敗時依 H-5 原子轉移退款（只有仍為 processing 才退）。
  const [job] = await db
    .insert(processingJobs)
    .values({
      userId: user.id,
      toolId,
      toolName: `${toolName}（AI）`,
      category: tool.category,
      status: "processing",
      inputNames: toolId === "img-generate" ? ["AI 生成"] : ["AI 輸入圖片"],
      inputSize: base64Bytes(imageBase64),
      creditsCharged: cost,
      engine: `NVIDIA ${model}`,
      params: charge ? { prompt, model, estimatedPoints: charge.estimatedPoints } : { prompt, model },
    })
    .returning();

  const spent = charge
    ? await spendTokenHold(charge, user.id, job.id)
    : await spendCredits(user.id, cost, job.id, `使用 ${toolName}（AI）`);
  if (!spent.ok) {
    // 扣點失敗（並行搶點數）：預約到的生日次數還回去，不白白消耗。
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: "點數不足", completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")));
    return NextResponse.json({ error: "點數不足（沒有扣點）" }, { status: 402 });
  }

  const startedAt = Date.now();
  const inputBytes = base64Bytes(imageBase64);

  async function failJob(message: string, status: string, httpStatus: number) {
    const updated = await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: message, completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (updated.length) {
      if (charge) {
        await failTokenCharge({ charge, userId: user.id, jobId: job.id });
      } else {
        await refundCredits(user.id, cost, job.id, `AI 任務失敗退款：${toolName}`);
        if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
      }
    }
    await logAiUsage({
      userId: user.id,
      toolId,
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
    if (toolId === "img-ocr") {
      const out = await ocrImageWithAi({ imageBase64: stripDataUrl(imageBase64), imageMime, planSlug: user.planSlug });
      const textBytes = Buffer.byteLength(out.text, "utf8");
      const updated = await db
        .update(processingJobs)
        .set({ status: "completed", progress: 100, outputNames: ["ocr_result.txt"], outputSize: textBytes, completedAt: new Date() })
        .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
        .returning();
      if (!updated.length) throw new AiError("UNKNOWN", "任務狀態異常", 500);
      const usage = resolveTokenUsage(out.usage, prompt, out.text);
      const settled = await settleTokenCharge({ charge: charge!, user, jobId: job.id, usage });
      await db.update(processingJobs).set({ creditsCharged: settled.finalPoints }).where(eq(processingJobs.id, job.id));
      await logAiUsage({ userId: user.id, toolId, model, status: "success", latencyMs: out.latencyMs, inputBytes, outputBytes: textBytes, creditsCharged: settled.finalPoints, usage, shortfallPoints: settled.shortfallPoints, estimatedPoints: charge!.estimatedPoints, duePoints: settled.duePoints });
      return NextResponse.json({ ok: true, jobId: job.id, kind: "text", text: out.text, creditsCharged: settled.finalPoints, estimatedPoints: charge!.estimatedPoints, balance: settled.balance });
    }

    if (toolId === "img-generate") {
      const out = await generateImageWithAi({ prompt, planSlug: user.planSlug });
      const outBytes = base64Bytes(out.base64);
      const updated = await db
        .update(processingJobs)
        .set({ status: "completed", progress: 100, outputNames: [out.mime === "image/jpeg" ? "ai_generated.jpg" : "ai_generated.png"], outputSize: outBytes, completedAt: new Date() })
        .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
        .returning();
      if (!updated.length) throw new AiError("UNKNOWN", "任務狀態異常", 500);
      await logAiUsage({ userId: user.id, toolId, model, status: "success", latencyMs: out.latencyMs, inputBytes: 0, outputBytes: outBytes, creditsCharged: cost });
      await db.insert(notifications).values({ userId: user.id, type: "job_completed", title: "AI 任務完成", content: `「${toolName}（AI）」已生成完成。` });
      return NextResponse.json({ ok: true, jobId: job.id, kind: "image", mime: out.mime, base64: out.base64, name: out.mime === "image/jpeg" ? "ai_generated.jpg" : "ai_generated.png", creditsCharged: cost });
    }

    // img-upscale / img-repair / img-bgremove / img-outpaint /
    // img-object-remove / img-colorize / img-style：圖片編輯
    // 擴圖與批次 5 三個工具：客戶端只傳選項（option）與選填提示，
    // 伺服器端以白名單組裝完整指令，前端不能竄改核心提示詞。
    const option = typeof body.option === "string" ? body.option.slice(0, 64) : "";
    const outpaintDefault =
      "Extend this photo seamlessly to fill the entire canvas: continue the scene, background, lighting and style into the blurred border areas so the whole image looks like one natural wider photo. The sharp photo in the center must stay completely unchanged. Photorealistic, no text, no watermark, no border or frame.";
    const editPrompt =
      toolId === "img-outpaint"
        ? prompt.trim()
          ? `${outpaintDefault} Additional direction for the extended area: ${prompt.trim()}`
          : outpaintDefault
        : toolId === "img-object-remove"
          ? // 客戶端已把選取區域塗成洋紅標記；提示詞明講標記的意義，
            // 使用者選填的物件描述只是輔助說明。
            objectRemovePrompt(prompt.trim().slice(0, 200))
          : toolId === "img-colorize"
            ? colorizePrompt(option, prompt.trim().slice(0, 200))
            : toolId === "img-style"
              ? stylePrompt(option, prompt.trim().slice(0, 200))
              : prompt ||
                (toolId === "img-repair"
                  ? "Fill the white masked area naturally with the surrounding content, photorealistic, seamless, keep the rest of the image unchanged."
                  : toolId === "img-bgremove"
                    ? "Regenerate this image with the main subject preserved exactly and placed on a pure solid white background, nothing else in the background."
                    : "Enhance this image: restore fine details, sharpen edges, reduce noise, keep the composition and colors unchanged. Do not add new objects.");
    const outputBase =
      toolId === "img-outpaint"
        ? "ai_outpaint"
        : toolId === "img-object-remove"
          ? "ai_object_remove"
          : toolId === "img-colorize"
            ? "ai_colorize"
            : toolId === "img-style"
              ? "ai_style"
              : "ai_result";
    const out = await editImageWithAi({ model: model as "black-forest-labs/flux.2-klein-4b", imageBase64: stripDataUrl(imageBase64), imageMime, prompt: editPrompt, planSlug: user.planSlug });
    const outBytes = base64Bytes(out.base64);
    const updated = await db
      .update(processingJobs)
      .set({ status: "completed", progress: 100, outputNames: [`${outputBase}${out.mime === "image/jpeg" ? ".jpg" : ".png"}`], outputSize: outBytes, completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (!updated.length) throw new AiError("UNKNOWN", "任務狀態異常", 500);
    await logAiUsage({ userId: user.id, toolId, model, status: "success", latencyMs: out.latencyMs, inputBytes, outputBytes: outBytes, creditsCharged: cost });
    await db.insert(notifications).values({ userId: user.id, type: "job_completed", title: "AI 任務完成", content: `「${toolName}（AI）」已處理完成。` });
    return NextResponse.json({ ok: true, jobId: job.id, kind: "image", mime: out.mime, base64: out.base64, name: `${outputBase}${out.mime === "image/jpeg" ? ".jpg" : ".png"}`, creditsCharged: cost });
  } catch (e) {
    if (e instanceof AiError) {
      const status = e.code === "RATE_LIMITED" ? "rate_limited" : e.code === "TIMEOUT" || e.code === "UPSTREAM" ? "failed" : "error";
      return failJob(e.message, status, e.status);
    }
    return failJob(e instanceof Error ? e.message : "AI 處理失敗", "error", 500);
  }
}
