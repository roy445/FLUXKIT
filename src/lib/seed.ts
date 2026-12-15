import { db } from "@/db";
import { plans, processingTools, systemSettings, announcements, campaigns, redeemCodes, aiModelConfig } from "@/db/schema";
import { FESTIVAL_THEMES, type FestivalThemeKey } from "./festival";
import { eq } from "drizzle-orm";
import { TOOLS } from "./tools";
import { AI_TOOL_DEFAULTS, AI_TOOL_IDS } from "./ai/config";

let seedPromise: Promise<void> | null = null;

async function syncTools() {
  for (const t of TOOLS) {
    await db
      .insert(processingTools)
      .values({
        id: t.id,
        name: t.name,
        category: t.category,
        description: t.description,
        creditCost: t.creditCost,
        isEnabled: true,
        isMaintenance: false,
        isAi: Boolean(t.isAi),
        aiModel: t.aiModel || null,
        // 注意：processingTools.maxFileSizeMb 不參與任何檢查（執行路徑只讀
        // 方案的 maxFileSizeMb：/api/auth/me → 各工作區、/api/jobs 伺服器
        // 檢查），這裡只是佔位預設值，不要把它接成上限——否則所有方案
        // 都會被壓到 25MB。管理員在 /admin/tools 改它也不會生效。
        maxFileSizeMb: 25,
      })
      .onConflictDoUpdate({
        target: processingTools.id,
        set: {
          creditCost: t.creditCost,
          name: t.name,
          description: t.description,
          isAi: Boolean(t.isAi),
          aiModel: t.aiModel || null,
          updatedAt: new Date(),
        },
      });
  }
}

async function syncAiModelConfig() {
  // AI 模型設定預設值（管理員可在 /admin/ai-usage 覆寫；此處只補缺，不覆寫管理員改過的值）
  for (const toolId of AI_TOOL_IDS) {
    const def = AI_TOOL_DEFAULTS[toolId];
    await db
      .insert(aiModelConfig)
      .values({ toolId, model: def.defaultModel, enabled: def.enabled, creditCost: def.creditCost })
      .onConflictDoNothing();
  }
}

async function seedDatabase() {
  await syncTools();
  await syncAiModelConfig();
  // 方案單檔上限（2026-12-04 調整）：免費 50MB、PRO 500MB、ULTIMATE 1000MB。
  // 依據：手機照片約 5–15MB，手機 4K 短片輕鬆 100–400MB；瀏覽器端
  // FFmpeg.wasm／Canvas 實際可處理上限約 500MB–1GB（手機更低）。
  // 檔案內容全在瀏覽器端處理、不進資料庫，所以上限不受資料庫容量綁定，
  // 真正的限制是瀏覽器記憶體與方案公平性。
  // 注意：此處 insert 用 onConflictDoNothing，線上既有方案不會自動跟著改；
  // 線上套用請跑 scripts/sql/plan-file-limits.sql（或在 /admin/plans 手動改）。
  const hadPlans = (await db.select({ id: plans.id }).from(plans).limit(1)).length > 0;
  await db.insert(plans).values([
    { slug: "free", name: "Free", price: 0, monthlyCredits: 50, dailyLimit: 20, maxFileSizeMb: 50, maxBatch: 3, canProMode: false, canAdvanced: false, priority: 0, historyDays: 7, isActive: true, sortOrder: 0 },
    { slug: "professional", name: "Professional", price: 299, monthlyCredits: 600, dailyLimit: 200, maxFileSizeMb: 500, maxBatch: 20, canProMode: true, canAdvanced: true, priority: 10, historyDays: 365, isActive: true, sortOrder: 1 },
    { slug: "ultimate", name: "Ultimate", price: 599, monthlyCredits: 2000, dailyLimit: 1000, maxFileSizeMb: 1000, maxBatch: 50, canProMode: true, canAdvanced: true, priority: 20, historyDays: 365, isActive: true, sortOrder: 2 },
  ]).onConflictDoNothing();

  // 補上初始活動項目 (可在管理後台直接一鍵開啟)
  const existingCampaigns = await db.select().from(campaigns);
  if (!existingCampaigns.length) {
    await db.insert(campaigns).values([
      {
        slug: "free-trial-all",
        title: "全站功能限時免費試用",
        description: `開啟後全站 ${TOOLS.length} 個工具全部免扣除點數 (0 點)，供會員盡情體驗！`,
        type: "free_trial",
        discountPercent: 100,
        bannerMessage: "🎉【限時慶典】全站功能免費試用進行中，所有工具 0 點任您使用！",
        isActive: false,
      },
      {
        slug: "half-price-points",
        title: "全站點數半價優惠活動",
        description: "開啟後所有工作消耗點數一律 5 折結算，激勵創作！",
        type: "discount",
        discountPercent: 50,
        bannerMessage: "🔥【狂歡特惠】全站點數限時半價（50% OFF），創作省更多！",
        isActive: false,
      },
      {
        slug: "welcome-celebration",
        title: "新春大放送 / 節慶公告橫幅",
        description: "在全站首頁與頂部展示活動橫幅與最新營運好康。",
        type: "banner",
        bannerMessage: "✨ 歡迎使用 FLUXKIT，註冊立即送 50 點，點數永久累積不歸零！",
        isActive: true,
      },
    ]).onConflictDoNothing();
  }

  // 預設流通代碼（僅存入資料庫作為管理員流通種子，前端不會公開展示洩漏，只有管理員流通此代碼的使用者才能手動輸入兌換）
  const initialCirculationCodes = [
    { code: "VIP888", credits: 100, description: "管理員官方流通 VIP 特惠碼" },
    { code: "FLUXKIT2026", credits: 50, description: "官方宣傳專屬兌換碼" },
    // 節慶特惠代碼（點數與 src/lib/festival.ts 各節慶 promoCredits 一致）：
    // 管理員在「活動管理 → 兌換代碼管理」把其中一個設為「橫幅限時代碼」
    // 後，首頁公告橫幅會直接顯示該代碼供大家輸入兌換。
    { code: "XMAS2026", credits: 150, description: "聖誕節慶特惠代碼" },
    { code: "LNY888", credits: 168, description: "新春迎福特惠代碼" },
    { code: "SPOOKY", credits: 120, description: "萬聖節慶特惠代碼" },
  ];
  for (const c of initialCirculationCodes) {
    await db
      .insert(redeemCodes)
      .values({
        code: c.code,
        credits: c.credits,
        description: c.description,
        isActive: true,
        maxUses: 0,
      })
      .onConflictDoNothing();
  }
  if (!hadPlans) {
    for (const t of TOOLS) {
      await db.insert(processingTools).values({ id: t.id, name: t.name, category: t.category, description: t.description, creditCost: t.creditCost, isEnabled: true, isMaintenance: t.comingSoon ?? false, maxFileSizeMb: 25 }).onConflictDoNothing();
    }
    await db.insert(systemSettings).values([
      { key: "site_name", value: "FLUXKIT" },
      { key: "maintenance_mode", value: false },
      { key: "registration_enabled", value: true },
      { key: "file_retention_days", value: 7 },
      // 12 項新功能預設（2026-12-06；與 src/lib/feature-settings.ts 同步，程式讀不到 key 時也會用同樣的預設值）。
      { key: "feature_quick_search", value: { enabled: true } },
      { key: "feature_mobile_points_chip", value: { enabled: true } },
      { key: "feature_jobs_list", value: { enabled: true, retentionDays: 30 } },
      { key: "feature_onboarding", value: { enabled: true, bonusPoints: 0, steps: ["upload", "checkin", "ai_tool"] } },
      { key: "feature_pinned_tools", value: { enabled: true, maxPins: 8 } },
      { key: "feature_social_presets", value: { enabled: true, presets: [
        { id: "ig_post", name: "IG 貼文", width: 1080, height: 1080, active: true },
        { id: "ig_story", name: "IG 限時動態", width: 1080, height: 1920, active: true },
        { id: "yt_cover", name: "YouTube 封面", width: 1280, height: 720, active: true },
        { id: "yt_shorts", name: "YouTube Shorts", width: 1080, height: 1920, active: true },
      ] } },
      // 字幕翻譯：模型已驗證（2026-12-06 查 NVIDIA live /v1/models 有 nvidia/nemotron-3.5-bolt-e4b；nemotron-ocr-v1、meta/llama-3.1-8b-instruct 不在清單上，絕對不要用）。
      { key: "feature_subtitle_translation", value: { enabled: true, model: "nvidia/nemotron-3.5-bolt-e4b" } },
      { key: "feature_quests", value: { enabled: true, quests: [
        { id: "quest_tools_3", title: "多才多藝", description: "本週使用 3 種不同工具", condition: { type: "distinct_tools", count: 3 }, rewardPoints: 20, active: true },
        { id: "quest_checkin_3", title: "天天報到", description: "本週簽到 3 天", condition: { type: "checkin_days", count: 3 }, rewardPoints: 20, active: true },
        { id: "quest_jobs_5", title: "效率達人", description: "本週完成 5 個任務", condition: { type: "jobs_completed", count: 5 }, rewardPoints: 30, active: true },
      ] } },
      { key: "feature_job_notifications", value: { enabled: true } },
      { key: "feature_brand_kit", value: { enabled: true } },
      { key: "feature_annual_billing", value: { enabled: true, monthsCharged: 10, priceIds: { professional: "", ultimate: "" } } },
      { key: "feature_credit_packs", value: { enabled: true, packs: [
        { id: "pack_100", points: 100, priceTwd: 49, stripePriceId: "", active: true },
        { id: "pack_500", points: 500, priceTwd: 199, stripePriceId: "", active: true },
        { id: "pack_1000", points: 1000, priceTwd: 349, stripePriceId: "", active: true },
      ] } },
      // 照片套版（2026-12-07；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_photo_templates", value: { enabled: true, pricePoints: 12, templates: [
        { id: "minimal", name: "極簡留白", active: true },
        { id: "travel", name: "旅途記事", active: true },
        { id: "food", name: "美食食記", active: true },
        { id: "daily", name: "日常手寫", active: true },
        { id: "film", name: "底片時光", active: true },
      ] } },
      // 壓縮工具三件套（2026-12-13；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_audio_compress", value: { enabled: true, pricePoints: 10 } },
      { key: "feature_gif_compress", value: { enabled: true, pricePoints: 10 } },
      { key: "feature_doc_media_compress", value: { enabled: true, pricePoints: 12 } },
      // 新功能標籤（2026-12-14：持續 2 週；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_new_tool_label", value: { enabled: true, windowDays: 14 } },
      // 圖片工具批次 1（2026-12-15；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_id_photo", value: { enabled: true, pricePoints: 15 } },
      { key: "feature_qr_code", value: { enabled: true, pricePoints: 5 } },
      { key: "feature_palette", value: { enabled: true, pricePoints: 5 } },
      { key: "feature_image_text", value: { enabled: true, pricePoints: 8 } },
      { key: "feature_video_crop", value: { enabled: true, pricePoints: 20 } },
      { key: "feature_video_reverse", value: { enabled: true, pricePoints: 20 } },
      { key: "feature_subtitle_burn", value: { enabled: true, pricePoints: 25 } },
      { key: "feature_video_thumbnail", value: { enabled: true, pricePoints: 10 } },
      { key: "feature_audio_transcript", value: { enabled: true, pricePoints: 30 } },
      { key: "feature_audio_denoise", value: { enabled: true, pricePoints: 15 } },
      { key: "feature_voice_change", value: { enabled: true, pricePoints: 10 } },
      { key: "feature_audio_waveform", value: { enabled: true, pricePoints: 8 } },
      { key: "feature_pdf_page_num", value: { enabled: true, pricePoints: 8 } },
      { key: "feature_markdown", value: { enabled: true, pricePoints: 8 } },
      // AI 文案產生：模型與字幕翻譯共用已驗證的文字模型（同上，絕不填未驗證模型）。
      { key: "feature_ai_copywrite", value: { enabled: true, model: "nvidia/nemotron-3.5-bolt-e4b" } },
      // 影片工具批次 6（2026-12-15；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_video_chromakey", value: { enabled: true, pricePoints: 25 } },
      { key: "feature_video_stabilize", value: { enabled: true, pricePoints: 25 } },
      { key: "feature_video_frames", value: { enabled: true, pricePoints: 15 } },
      // 隱私工具批次 7（2026-12-15；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_face_blur", value: { enabled: true, pricePoints: 15 } },
      { key: "feature_similar_photos", value: { enabled: true, pricePoints: 10 } },
      { key: "feature_exif_strip", value: { enabled: true, pricePoints: 5 } },
      // PDF 工具批次 8（2026-12-15；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_pdf_table", value: { enabled: true, pricePoints: 15 } },
      { key: "feature_pdf_searchable", value: { enabled: true, pricePoints: 20 } },
      // 批次 9（2026-12-15；與 src/lib/feature-settings.ts 同步）。
      { key: "feature_subtitle_file_translate", value: { enabled: true, model: "nvidia/nemotron-3.5-bolt-e4b" } },
      { key: "feature_audio_loudnorm", value: { enabled: true, pricePoints: 10 } },
      // 文字 AI 用量計價（2026-12-15；與 src/lib/feature-settings.ts 同步，讀不到 key 時程式也會用同樣預設）。
      { key: "feature_ai_token_pricing", value: { ratePer1000Tokens: 10, minPoints: 10, capPoints: 150 } },
    ]).onConflictDoNothing();
    await db.insert(announcements).values({ title: "歡迎使用 FLUXKIT", content: "所有檔案處理均在您的瀏覽器中完成，不會上傳至第三方伺服器。註冊即贈 50 點免費點數。", isPublished: true }).onConflictDoNothing();
  }
}

/** Initialise shared seed data once per server process. */
export function ensureSeed(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedDatabase().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

export async function getSetting(key: string, fallback: unknown) {
  const rows = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
  return rows[0] ? (rows[0].value as unknown) : fallback;
}

export async function getActiveCampaignState() {
  const all = await db.select().from(campaigns).where(eq(campaigns.isActive, true));
  const isFreeTrial = all.some((c) => c.type === "free_trial");
  const discountCampaign = all.find((c) => c.type === "discount" && c.discountPercent > 0);
  const bannerCampaign = all.find((c) => c.bannerMessage || c.title);

  // 取得目前設定的節慶主題
  const festivalTheme = (await getSetting("festival_theme", "default")) as FestivalThemeKey;
  const festivalConfig = FESTIVAL_THEMES[festivalTheme] || FESTIVAL_THEMES.default;

  return {
    isFreeTrial,
    discountPercent: discountCampaign ? discountCampaign.discountPercent : 0,
    title: bannerCampaign?.title || festivalConfig.name,
    bannerMessage: bannerCampaign?.bannerMessage || festivalConfig.bannerMessage,
    festivalTheme,
    festivalConfig,
  };
}
