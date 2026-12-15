import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs, processingTools, notifications } from "@/db/schema";
import { eq, desc, and, gte, lt } from "drizzle-orm";
import { requireUser, spendCredits, refundCredits, ensureWallet } from "@/lib/auth";
import { getTool } from "@/lib/tools";
import { ensureSeed, getSetting } from "@/lib/seed";
import { getJobsListSettings, getJobNotificationsSettings, getPhotoTemplatesSettings, getPhotoCollageSettings, getAudioCompressSettings, getGifCompressSettings, getDocMediaCompressSettings, getIdPhotoSettings, getQrCodeSettings, getPaletteSettings, getImageTextSettings, getVideoCropSettings, getVideoReverseSettings, getSubtitleBurnSettings, getVideoThumbnailSettings, getAudioTranscriptSettings, getAudioDenoiseSettings, getVoiceChangeSettings, getAudioWaveformSettings, getPdfPageNumSettings, getMarkdownSettings, getAiCopywriteSettings, getVideoChromakeySettings, getVideoStabilizeSettings, getVideoFramesSettings, getFaceBlurSettings, getSimilarPhotosSettings, getExifStripSettings, getPdfTableSettings, getPdfSearchableSettings, getAudioLoudnormSettings } from "@/lib/feature-settings-server";
import { applyMemberPricing, isEarlyAccessActive, canUseEarlyAccessTool } from "@/lib/membership";
import { reserveBirthdayDayUse, releaseBirthdayDayUse } from "@/lib/birthday";
import { taipeiDateString } from "@/lib/gift";
import { taipeiMidnightUtc } from "@/lib/taipei";

// H-5: 卡在 processing 超過 30 分鐘的任務（分頁關閉、瀏覽器當機）視為逾時失敗並自動退款。
// 此處為機會式回收：使用者下次呼叫 GET/POST 時順帶執行（本專案沒有排程器）。
const STALE_JOB_MS = 30 * 60 * 1000;

async function reapStaleJobs(userId: string) {
  const cutoff = new Date(Date.now() - STALE_JOB_MS);
  const stale = await db
    .select()
    .from(processingJobs)
    .where(and(eq(processingJobs.userId, userId), eq(processingJobs.status, "processing"), lt(processingJobs.createdAt, cutoff)));
  for (const job of stale) {
    // 原子性狀態轉移：只有仍為 processing 才退款，避免重複退款
    const updated = await db
      .update(processingJobs)
      .set({ status: "failed", errorMessage: "任務逾時未完成（瀏覽器關閉或中斷），已自動退款", completedAt: new Date() })
      .where(and(eq(processingJobs.id, job.id), eq(processingJobs.status, "processing")))
      .returning();
    if (updated.length) {
      await refundCredits(userId, job.creditsCharged, job.id, `任務逾時自動退款：${job.toolName}`);
    }
  }
}

export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    await reapStaleJobs(user.id).catch(() => {});
    const jobs = await db.select().from(processingJobs).where(eq(processingJobs.userId, user.id)).orderBy(desc(processingJobs.createdAt)).limit(100);
    const jobsList = await getJobsListSettings();
    return NextResponse.json({ jobs, jobsList: { enabled: jobsList.enabled, retentionDays: jobsList.retentionDays } });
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
  await reapStaleJobs(user.id).catch(() => {});
  const maintenance = await getSetting("maintenance_mode", false);
  if (maintenance === true) return NextResponse.json({ error: "系統維護中，請稍後再試" }, { status: 503 });

  const { toolId, inputNames, inputSize, params } = await req.json();
  const tool = getTool(toolId);
  if (!tool) return NextResponse.json({ error: "未知工具" }, { status: 400 });
  if (tool.noFileInput) return NextResponse.json({ error: "此工具請使用 AI 模式（不需上傳檔案）" }, { status: 400 });
  if (tool.comingSoon) return NextResponse.json({ error: "此工具尚未開放，敬請期待" }, { status: 503 });
  // 搶先體驗：到期前只有 ULTIMATE 能用（伺服器端強制，前端徽章只是提示）。
  if (isEarlyAccessActive(tool.earlyAccessUntil) && !canUseEarlyAccessTool(user.planSlug)) {
    return NextResponse.json({ error: "此工具為 ULTIMATE 搶先體驗，尚未開放一般會員使用" }, { status: 403 });
  }
  if (!Array.isArray(inputNames) || !inputNames.length) return NextResponse.json({ error: "請提供輸入檔案" }, { status: 400 });

  // 滲透防禦: 檔名淨化，防範 Directory Traversal
  const safeInputNames = inputNames.slice(0, 50).map((n) => sanitizeFileName(String(n)));
  const safeParams = sanitizeProcessingParams(params ?? {});

  // 批次上限：拼貼是一次任務帶多張輸入照片，不是多個任務，免除此檢查；
  // 拼貼的照片數上限（20 張）由下方 img-collage-monthly 區塊另外強制。
  // 工具 id 是 img-collage-monthly（2026-12-09 由 img-collage-retro 改名，配合「不出現 retro 字眼」；
  // img-collage 已是另一個工具（圖片拼貼／合併），不能用那個 slug）。id 只出現在程式內部與工具網址。
  if (safeInputNames.length > user.maxBatch && tool.multiFile && tool.id !== "img-collage-monthly") {
    return NextResponse.json({ error: `批次上限 ${user.maxBatch} 個檔案` }, { status: 400 });
  }
  if (Number(inputSize) > user.maxFileSizeMb * 1024 * 1024 * Math.max(1, safeInputNames.length)) {
    return NextResponse.json({ error: "檔案超過方案容量上限" }, { status: 400 });
  }

  // daily limit（台北半夜 00:00 重算，不是伺服器半夜）
  const today = taipeiMidnightUtc();
  const todayJobs = await db.select().from(processingJobs).where(and(eq(processingJobs.userId, user.id), gte(processingJobs.createdAt, today)));
  if (todayJobs.length >= user.dailyLimit) return NextResponse.json({ error: `已達每日 ${user.dailyLimit} 次上限` }, { status: 429 });

  // tool enabled check
  const toolRows = await db.select().from(processingTools).where(eq(processingTools.id, toolId)).limit(1);
  const dbTool = toolRows[0];
  if (dbTool && (!dbTool.isEnabled || dbTool.isMaintenance)) return NextResponse.json({ error: "此工具維護中" }, { status: 503 });

  // 照片套版：管理員開關與單價（/admin/features → feature_photo_templates，伺服器端強制，前端只是顯示）。
  let photoTemplatePrice: number | undefined;
  if (tool.id === "img-template") {
    const tplSettings = await getPhotoTemplatesSettings();
    if (!tplSettings.enabled) return NextResponse.json({ error: "照片套版功能目前暫停開放" }, { status: 503 });
    const tplId = String(safeParams.template ?? "minimal");
    if (!tplSettings.templates.some((t) => t.id === tplId && t.active)) {
      return NextResponse.json({ error: "此套版目前未開放" }, { status: 400 });
    }
    photoTemplatePrice = tplSettings.pricePoints;
  }

  // 照片拼貼 / 月報：管理員開關、模板開關、照片數上下限與依照片數計價
  // （/admin/features → feature_photo_collage，伺服器端強制，前端只是顯示）。
  // 伺服器端只驗證：功能開啟、模板在啟用清單、照片數 1–20 張、依照片數計價。
  // 不驗證模板與照片數是否相符（例如 recap-16 配 16 張照片）：模板格數定義在
  // src/lib/photo-collage.ts（另一位工作者進行中的檔案），伺服器端不 import 它；
  // 模板與照片數的適配由工作區在客戶端強制，使用者選錯模板時工作區會擋下。
  let photoCollagePrice: number | undefined;
  if (tool.id === "img-collage-monthly") {
    const collageSettings = await getPhotoCollageSettings();
    if (!collageSettings.enabled) return NextResponse.json({ error: "照片拼貼功能目前暫停開放" }, { status: 503 });
    const tplId = String(safeParams.template ?? "recap-16");
    if (!collageSettings.templates.some((t) => t.id === tplId && t.active)) {
      return NextResponse.json({ error: "此拼貼模板目前未開放" }, { status: 400 });
    }
    const photoCount = safeInputNames.length;
    if (photoCount < 1 || photoCount > 20) {
      return NextResponse.json({ error: "照片拼貼一次需要 1–20 張照片" }, { status: 400 });
    }
    photoCollagePrice = collageSettings.basePricePoints + collageSettings.perPhotoPoints * (photoCount - 1);
  }

  // 壓縮工具三件套（2026-12-13）：管理員開關與單價（/admin/features → feature_audio_compress /
  // feature_gif_compress / feature_doc_media_compress，伺服器端強制，前端只是顯示）。
  // 單價取代登錄價（非相加），再由 calculateDynamicToolCost 按檔案數計價、套用活動與會員價。
  let audioCompressPrice: number | undefined;
  if (tool.id === "aud-compress") {
    const s = await getAudioCompressSettings();
    if (!s.enabled) return NextResponse.json({ error: "音檔壓縮功能目前暫停開放" }, { status: 503 });
    audioCompressPrice = s.pricePoints;
  }
  let gifCompressPrice: number | undefined;
  if (tool.id === "img-gif-compress") {
    const s = await getGifCompressSettings();
    if (!s.enabled) return NextResponse.json({ error: "GIF 動圖壓縮功能目前暫停開放" }, { status: 503 });
    gifCompressPrice = s.pricePoints;
  }
  let docMediaCompressPrice: number | undefined;
  if (tool.id === "doc-media-compress") {
    const s = await getDocMediaCompressSettings();
    if (!s.enabled) return NextResponse.json({ error: "文件圖片壓縮功能目前暫停開放" }, { status: 503 });
    docMediaCompressPrice = s.pricePoints;
  }

  // 圖片工具批次 1（2026-12-15）：管理員開關與單價（/admin/features 第 19–22 區，
  // 伺服器端強制，前端只是顯示）。單價取代登錄價（非相加）。
  let idPhotoPrice: number | undefined;
  if (tool.id === "img-id-photo") {
    const s = await getIdPhotoSettings();
    if (!s.enabled) return NextResponse.json({ error: "證件照製作功能目前暫停開放" }, { status: 503 });
    idPhotoPrice = s.pricePoints;
  }
  let qrCodePrice: number | undefined;
  if (tool.id === "img-qr") {
    const s = await getQrCodeSettings();
    if (!s.enabled) return NextResponse.json({ error: "QR Code 功能目前暫停開放" }, { status: 503 });
    qrCodePrice = s.pricePoints;
  }
  let palettePrice: number | undefined;
  if (tool.id === "img-palette") {
    const s = await getPaletteSettings();
    if (!s.enabled) return NextResponse.json({ error: "圖片取色功能目前暫停開放" }, { status: 503 });
    palettePrice = s.pricePoints;
  }
  let imageTextPrice: number | undefined;
  if (tool.id === "img-text") {
    const s = await getImageTextSettings();
    if (!s.enabled) return NextResponse.json({ error: "圖片加字功能目前暫停開放" }, { status: 503 });
    imageTextPrice = s.pricePoints;
  }

  // 影片工具批次 2（2026-12-15）：管理員開關與單價（/admin/features 第 23–26 區，
  // 伺服器端強制，前端只是顯示）。單價取代登錄價（非相加）。
  let videoCropPrice: number | undefined;
  if (tool.id === "vid-crop") {
    const s = await getVideoCropSettings();
    if (!s.enabled) return NextResponse.json({ error: "影片畫面裁切功能目前暫停開放" }, { status: 503 });
    videoCropPrice = s.pricePoints;
  }
  let videoReversePrice: number | undefined;
  if (tool.id === "vid-reverse") {
    const s = await getVideoReverseSettings();
    if (!s.enabled) return NextResponse.json({ error: "影片倒放功能目前暫停開放" }, { status: 503 });
    videoReversePrice = s.pricePoints;
  }
  let subtitleBurnPrice: number | undefined;
  if (tool.id === "vid-subtitle-burn") {
    const s = await getSubtitleBurnSettings();
    if (!s.enabled) return NextResponse.json({ error: "字幕燒錄功能目前暫停開放" }, { status: 503 });
    subtitleBurnPrice = s.pricePoints;
  }
  let videoThumbnailPrice: number | undefined;
  if (tool.id === "vid-thumbnail") {
    const s = await getVideoThumbnailSettings();
    if (!s.enabled) return NextResponse.json({ error: "影片封面製作功能目前暫停開放" }, { status: 503 });
    videoThumbnailPrice = s.pricePoints;
  }

  // 音訊工具批次 3（2026-12-15）：管理員開關與單價（/admin/features 第 27–30 區，
  // 伺服器端強制，前端只是顯示）。單價取代登錄價（非相加）。
  let audioTranscriptPrice: number | undefined;
  if (tool.id === "aud-transcript") {
    const s = await getAudioTranscriptSettings();
    if (!s.enabled) return NextResponse.json({ error: "音檔轉逐字稿功能目前暫停開放" }, { status: 503 });
    audioTranscriptPrice = s.pricePoints;
  }
  let audioDenoisePrice: number | undefined;
  if (tool.id === "aud-denoise") {
    const s = await getAudioDenoiseSettings();
    if (!s.enabled) return NextResponse.json({ error: "音訊降噪功能目前暫停開放" }, { status: 503 });
    audioDenoisePrice = s.pricePoints;
  }
  let voiceChangePrice: number | undefined;
  if (tool.id === "aud-voice") {
    const s = await getVoiceChangeSettings();
    if (!s.enabled) return NextResponse.json({ error: "變聲功能目前暫停開放" }, { status: 503 });
    voiceChangePrice = s.pricePoints;
  }
  let audioWaveformPrice: number | undefined;
  if (tool.id === "aud-waveform") {
    const s = await getAudioWaveformSettings();
    if (!s.enabled) return NextResponse.json({ error: "波形圖產生功能目前暫停開放" }, { status: 503 });
    audioWaveformPrice = s.pricePoints;
  }

  // 文件工具批次 4（2026-12-15）：管理員開關與單價（/admin/features 第 31–33 區，
  // 伺服器端強制，前端只是顯示）。單價取代登錄價（非相加）。
  // AI 文案平常走 /api/ai/copywrite（生成成功才扣點），這裡的覆寫是同一套價格鏈的保險。
  let pdfPageNumPrice: number | undefined;
  if (tool.id === "pdf-pagenum") {
    const s = await getPdfPageNumSettings();
    if (!s.enabled) return NextResponse.json({ error: "PDF 加頁碼功能目前暫停開放" }, { status: 503 });
    pdfPageNumPrice = s.pricePoints;
  }
  let markdownPrice: number | undefined;
  if (tool.id === "doc-markdown") {
    const s = await getMarkdownSettings();
    if (!s.enabled) return NextResponse.json({ error: "Markdown 轉換功能目前暫停開放" }, { status: 503 });
    markdownPrice = s.pricePoints;
  }
  let aiCopywritePrice: number | undefined;
  if (tool.id === "doc-ai-copy") {
    const s = await getAiCopywriteSettings();
    if (!s.enabled) return NextResponse.json({ error: "AI 文案產生功能目前暫停開放" }, { status: 503 });
    aiCopywritePrice = s.pricePoints;
  }

  // 影片工具批次 6（2026-12-15）：管理員開關與單價（/admin/features 第 34–36 區，
  // 伺服器端強制，前端只是顯示）。單價取代登錄價（非相加）。
  let videoChromakeyPrice: number | undefined;
  if (tool.id === "vid-chromakey") {
    const s = await getVideoChromakeySettings();
    if (!s.enabled) return NextResponse.json({ error: "影片綠幕去背功能目前暫停開放" }, { status: 503 });
    videoChromakeyPrice = s.pricePoints;
  }
  let videoStabilizePrice: number | undefined;
  if (tool.id === "vid-stabilize") {
    const s = await getVideoStabilizeSettings();
    if (!s.enabled) return NextResponse.json({ error: "影片畫面穩定功能目前暫停開放" }, { status: 503 });
    videoStabilizePrice = s.pricePoints;
  }
  let videoFramesPrice: number | undefined;
  if (tool.id === "vid-frames") {
    const s = await getVideoFramesSettings();
    if (!s.enabled) return NextResponse.json({ error: "影片抽幀打包功能目前暫停開放" }, { status: 503 });
    videoFramesPrice = s.pricePoints;
  }

  // 隱私工具批次 7（2026-12-15）：管理員開關與單價（/admin/features 第 37–39 區，
  // 伺服器端強制，前端只是顯示）。單價取代登錄價（非相加）。
  let faceBlurPrice: number | undefined;
  if (tool.id === "img-face-blur") {
    const s = await getFaceBlurSettings();
    if (!s.enabled) return NextResponse.json({ error: "人臉自動馬賽克功能目前暫停開放" }, { status: 503 });
    faceBlurPrice = s.pricePoints;
  }
  let similarPhotosPrice: number | undefined;
  if (tool.id === "img-similar") {
    const s = await getSimilarPhotosSettings();
    if (!s.enabled) return NextResponse.json({ error: "相似照片查找功能目前暫停開放" }, { status: 503 });
    similarPhotosPrice = s.pricePoints;
  }
  let exifStripPrice: number | undefined;
  if (tool.id === "img-exif-strip") {
    const s = await getExifStripSettings();
    if (!s.enabled) return NextResponse.json({ error: "照片去 EXIF 功能目前暫停開放" }, { status: 503 });
    exifStripPrice = s.pricePoints;
  }

  // PDF 工具批次 8（2026-12-15）：管理員開關與單價（/admin/features 第 40–41 區，
  // 伺服器端強制，前端只是顯示）。單價取代登錄價（非相加）。
  let pdfTablePrice: number | undefined;
  if (tool.id === "pdf-table") {
    const s = await getPdfTableSettings();
    if (!s.enabled) return NextResponse.json({ error: "PDF 表格擷取功能目前暫停開放" }, { status: 503 });
    pdfTablePrice = s.pricePoints;
  }
  let pdfSearchablePrice: number | undefined;
  if (tool.id === "pdf-searchable") {
    const s = await getPdfSearchableSettings();
    if (!s.enabled) return NextResponse.json({ error: "掃描 PDF 變可搜尋功能目前暫停開放" }, { status: 503 });
    pdfSearchablePrice = s.pricePoints;
  }

  // 批次 9（2026-12-15）：響度正規化管理員開關與單價（/admin/features
  // 第 43 區，伺服器端強制，前端只是顯示）。字幕檔翻譯走專屬 AI 路由計價。
  let audioLoudnormPrice: number | undefined;
  if (tool.id === "aud-loudnorm") {
    const s = await getAudioLoudnormSettings();
    if (!s.enabled) return NextResponse.json({ error: "響度正規化功能目前暫停開放" }, { status: 503 });
    audioLoudnormPrice = s.pricePoints;
  }

  // 動態點數計算：結合 2K/4K 等輸出參數、PRO 會員資格（非 PRO 享受 PRO 功能改為 5 倍）、與全站營運活動（免費試用/折扣）
  const { calculateDynamicToolCost } = await import("@/lib/pricing");
  const { getActiveCampaignState } = await import("@/lib/seed");
  const campaignState = await getActiveCampaignState();
  const isPro = user.canProMode;

  // 拼貼的 photoCollagePrice 已是整件任務的總價（含全部照片），不能再乘上照片數：
  // calculateDynamicToolCost 會把 base（override 取代登錄價，非相加）乘上 fileCount，
  // 所以拼貼以 1 張計（總價不變），其餘工具維持原本的每檔 × 張數。
  const pricingFileCount = tool.id === "img-collage-monthly" ? 1 : safeInputNames.length;
  const pricing = calculateDynamicToolCost(
    tool,
    safeParams,
    pricingFileCount,
    isPro,
    {
      isFreeTrial: Boolean(campaignState.isFreeTrial),
      discountPercent: campaignState.discountPercent || 0,
      title: campaignState.title || undefined,
      bannerMessage: campaignState.bannerMessage || undefined,
    },
    photoTemplatePrice ?? photoCollagePrice ?? audioCompressPrice ?? gifCompressPrice ?? docMediaCompressPrice ?? idPhotoPrice ?? qrCodePrice ?? palettePrice ?? imageTextPrice ?? videoCropPrice ?? videoReversePrice ?? subtitleBurnPrice ?? videoThumbnailPrice ?? audioTranscriptPrice ?? audioDenoisePrice ?? voiceChangePrice ?? audioWaveformPrice ?? pdfPageNumPrice ?? markdownPrice ?? aiCopywritePrice ?? videoChromakeyPrice ?? videoStabilizePrice ?? videoFramesPrice ?? faceBlurPrice ?? similarPhotosPrice ?? exifStripPrice ?? pdfTablePrice ?? pdfSearchablePrice ?? audioLoudnormPrice,
  );

  // 會員定價（伺服器端為準，前端顯示只是預估）：會員日折扣／生日當天
  // 上限 10 點，取較低價、不疊加。生日特惠要先原子性預約一次次數；
  // 預約失敗（並行搶光）時退回會員日價重算，絕不超發。
  const todayStr = taipeiDateString();
  let memberPricing = applyMemberPricing({
    planSlug: user.planSlug,
    baseCost: pricing.totalCost,
    birthdayToday: user.isBirthdayToday,
    birthdayUsesLeft: user.birthdayUsesLeft,
  });
  let birthdayUseReserved = false;
  if (memberPricing.consumesBirthdayUse) {
    birthdayUseReserved = await reserveBirthdayDayUse(user.id, todayStr);
    if (!birthdayUseReserved) {
      memberPricing = applyMemberPricing({
        planSlug: user.planSlug,
        baseCost: pricing.totalCost,
        birthdayToday: false,
        birthdayUsesLeft: 0,
      });
    }
  }
  pricing.memberApplied = memberPricing.applied;
  pricing.memberNote = memberPricing.note;
  pricing.memberOriginalCost = memberPricing.originalCost;
  const cost = memberPricing.finalCost;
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
  if (!spent.ok) {
    // 扣點失敗（並行搶點數）：預約到的生日次數還回去，不白白消耗。
    if (birthdayUseReserved) await releaseBirthdayDayUse(user.id, todayStr).catch(() => {});
    return NextResponse.json({ error: "點數不足" }, { status: 402 });
  }
  return NextResponse.json({ job, creditsCharged: cost, multiplier: pricing.multiplier, pricing });
}

export async function PATCH(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF Protected)" }, { status: 403 });
  }

  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
  // 工作完成／失敗通知：只有管理員開啟 feature_job_notifications 才寫入通知表；
  // 沒真的開始跑的工作不會走到這裡（只有 processing 的任務能結案），不會假造完成通知。
  const notify = await getJobNotificationsSettings();
  const { jobId, status, outputNames, outputSize, errorMessage } = await req.json();
  const safeOutputNames = Array.isArray(outputNames) ? outputNames.map((n) => sanitizeFileName(String(n))) : [];
  const rows = await db.select().from(processingJobs).where(eq(processingJobs.id, jobId)).limit(1);
  const job = rows[0];
  if (!job || job.userId !== user.id) return NextResponse.json({ error: "查無任務" }, { status: 404 });
  // H-5: 原子性狀態轉移——只有仍為 processing 的任務才能結案/退款。
  // 重複 PATCH（重試、雙擊、並行）時只有第一次會真正轉移狀態，之後的都是 no-op，不再重複退款。
  if (status === "completed") {
    const updated = await db.update(processingJobs).set({ status: "completed", progress: 100, outputNames: outputNames ?? [], outputSize: Number(outputSize) || 0, completedAt: new Date() }).where(and(eq(processingJobs.id, jobId), eq(processingJobs.status, "processing"))).returning();
    if (updated.length && notify.enabled) {
      await db.insert(notifications).values({ userId: user.id, type: "job", title: "任務完成", content: `「${job.toolName}」已處理完成，可至歷史紀錄下載結果。` });
    }
  } else if (status === "failed") {
    const updated = await db.update(processingJobs).set({ status: "failed", errorMessage: String(errorMessage ?? "處理失敗"), completedAt: new Date() }).where(and(eq(processingJobs.id, jobId), eq(processingJobs.status, "processing"))).returning();
    if (updated.length) {
      await refundCredits(user.id, job.creditsCharged, job.id, `任務失敗退款：${job.toolName}`);
      if (notify.enabled) {
        await db.insert(notifications).values({ userId: user.id, type: "job", title: "任務失敗", content: `「${job.toolName}」失敗：${errorMessage}。已退回 ${job.creditsCharged} 點。` });
      }
    }
  } else if (status === "cancelled") {
    const updated = await db.update(processingJobs).set({ status: "cancelled", completedAt: new Date() }).where(and(eq(processingJobs.id, jobId), eq(processingJobs.status, "processing"))).returning();
    if (updated.length) {
      await refundCredits(user.id, job.creditsCharged, job.id, `任務取消退款：${job.toolName}`);
    }
  }
  return NextResponse.json({ ok: true });
}
