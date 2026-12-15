// 44 項新功能的管理員設定（2026-12-06 首批 12 項，之後陸續增加）：全部存在 systemSettings，每個功能一個 key。
// 本檔案是純資料（key、型別、預設值），不 import 任何伺服器端模組，所以客戶端元件也可以 import。
// 讀取 DB 的 getter 在 src/lib/feature-settings-server.ts（伺服器端專用）。
// 後台編輯頁：/admin/features。SQL 預設值見 scripts/sql/new-features-12.sql。
export const FEATURE_QUICK_SEARCH = "feature_quick_search";
export const FEATURE_MOBILE_POINTS_CHIP = "feature_mobile_points_chip";
export const FEATURE_JOBS_LIST = "feature_jobs_list";
export const FEATURE_ONBOARDING = "feature_onboarding";
export const FEATURE_PINNED_TOOLS = "feature_pinned_tools";
export const FEATURE_SOCIAL_PRESETS = "feature_social_presets";
export const FEATURE_SUBTITLE_TRANSLATION = "feature_subtitle_translation";
export const FEATURE_QUESTS = "feature_quests";
export const FEATURE_JOB_NOTIFICATIONS = "feature_job_notifications";
export const FEATURE_BRAND_KIT = "feature_brand_kit";
export const FEATURE_ANNUAL_BILLING = "feature_annual_billing";
export const FEATURE_CREDIT_PACKS = "feature_credit_packs";
export const FEATURE_PHOTO_TEMPLATES = "feature_photo_templates";
export const FEATURE_PHOTO_COLLAGE = "feature_photo_collage";
export const FEATURE_AUDIO_COMPRESS = "feature_audio_compress";
export const FEATURE_GIF_COMPRESS = "feature_gif_compress";
export const FEATURE_DOC_MEDIA_COMPRESS = "feature_doc_media_compress";
export const FEATURE_NEW_TOOL_LABEL = "feature_new_tool_label";
export const FEATURE_ID_PHOTO = "feature_id_photo";
export const FEATURE_QR_CODE = "feature_qr_code";
export const FEATURE_PALETTE = "feature_palette";
export const FEATURE_IMAGE_TEXT = "feature_image_text";
export const FEATURE_VIDEO_CROP = "feature_video_crop";
export const FEATURE_VIDEO_REVERSE = "feature_video_reverse";
export const FEATURE_SUBTITLE_BURN = "feature_subtitle_burn";
export const FEATURE_VIDEO_THUMBNAIL = "feature_video_thumbnail";
export const FEATURE_AUDIO_TRANSCRIPT = "feature_audio_transcript";
export const FEATURE_AUDIO_DENOISE = "feature_audio_denoise";
export const FEATURE_VOICE_CHANGE = "feature_voice_change";
export const FEATURE_AUDIO_WAVEFORM = "feature_audio_waveform";
export const FEATURE_PDF_PAGE_NUM = "feature_pdf_page_num";
export const FEATURE_MARKDOWN = "feature_markdown";
export const FEATURE_AI_COPYWRITE = "feature_ai_copywrite";
export const FEATURE_VIDEO_CHROMAKEY = "feature_video_chromakey";
export const FEATURE_VIDEO_STABILIZE = "feature_video_stabilize";
export const FEATURE_VIDEO_FRAMES = "feature_video_frames";
export const FEATURE_FACE_BLUR = "feature_face_blur";
export const FEATURE_SIMILAR_PHOTOS = "feature_similar_photos";
export const FEATURE_EXIF_STRIP = "feature_exif_strip";
export const FEATURE_PDF_TABLE = "feature_pdf_table";
export const FEATURE_PDF_SEARCHABLE = "feature_pdf_searchable";
export const FEATURE_SUBTITLE_FILE_TRANSLATE = "feature_subtitle_file_translate";
export const FEATURE_AUDIO_LOUDNORM = "feature_audio_loudnorm";
export const FEATURE_AI_TOKEN_PRICING = "feature_ai_token_pricing";

export const FEATURE_SETTING_KEYS = [
  FEATURE_QUICK_SEARCH,
  FEATURE_MOBILE_POINTS_CHIP,
  FEATURE_JOBS_LIST,
  FEATURE_ONBOARDING,
  FEATURE_PINNED_TOOLS,
  FEATURE_SOCIAL_PRESETS,
  FEATURE_SUBTITLE_TRANSLATION,
  FEATURE_QUESTS,
  FEATURE_JOB_NOTIFICATIONS,
  FEATURE_BRAND_KIT,
  FEATURE_ANNUAL_BILLING,
  FEATURE_CREDIT_PACKS,
  FEATURE_PHOTO_TEMPLATES,
  FEATURE_PHOTO_COLLAGE,
  FEATURE_AUDIO_COMPRESS,
  FEATURE_GIF_COMPRESS,
  FEATURE_DOC_MEDIA_COMPRESS,
  FEATURE_NEW_TOOL_LABEL,
  FEATURE_ID_PHOTO,
  FEATURE_QR_CODE,
  FEATURE_PALETTE,
  FEATURE_IMAGE_TEXT,
  FEATURE_VIDEO_CROP,
  FEATURE_VIDEO_REVERSE,
  FEATURE_SUBTITLE_BURN,
  FEATURE_VIDEO_THUMBNAIL,
  FEATURE_AUDIO_TRANSCRIPT,
  FEATURE_AUDIO_DENOISE,
  FEATURE_VOICE_CHANGE,
  FEATURE_AUDIO_WAVEFORM,
  FEATURE_PDF_PAGE_NUM,
  FEATURE_MARKDOWN,
  FEATURE_AI_COPYWRITE,
  FEATURE_VIDEO_CHROMAKEY,
  FEATURE_VIDEO_STABILIZE,
  FEATURE_VIDEO_FRAMES,
  FEATURE_FACE_BLUR,
  FEATURE_SIMILAR_PHOTOS,
  FEATURE_EXIF_STRIP,
  FEATURE_PDF_TABLE,
  FEATURE_PDF_SEARCHABLE,
  FEATURE_SUBTITLE_FILE_TRANSLATE,
  FEATURE_AUDIO_LOUDNORM,
  FEATURE_AI_TOKEN_PRICING,
] as const;

export interface SocialPreset {
  id: string;
  name: string;
  width: number;
  height: number;
  active: boolean;
}

export interface QuestDefinition {
  id: string;
  title: string;
  description: string;
  condition: { type: "distinct_tools" | "checkin_days" | "jobs_completed"; count: number };
  rewardPoints: number;
  active: boolean;
}

export interface CreditPack {
  id: string;
  points: number;
  priceTwd: number;
  stripePriceId: string;
  active: boolean;
}

/** 照片套版（2026-12-07）：每個套版一個開關 + 全區開關 + 每次匯出點數。 */
export interface PhotoTemplateSetting {
  id: string;
  name: string;
  active: boolean;
}

export const DEFAULT_QUICK_SEARCH = { enabled: true };
export const DEFAULT_MOBILE_POINTS_CHIP = { enabled: true };
export const DEFAULT_JOBS_LIST = { enabled: true, retentionDays: 30 };
export const DEFAULT_ONBOARDING = {
  enabled: true,
  // 50 點註冊禮早就有了，這裡的 bonus 是「完成導覽」的額外獎勵，預設 0 = 不送。
  bonusPoints: 0,
  steps: ["upload", "checkin", "ai_tool"],
};
export const DEFAULT_PINNED_TOOLS = { enabled: true, maxPins: 8 };
export const DEFAULT_SOCIAL_PRESETS: { enabled: boolean; presets: SocialPreset[] } = {
  enabled: true,
  presets: [
    { id: "ig_post", name: "IG 貼文", width: 1080, height: 1080, active: true },
    { id: "ig_story", name: "IG 限時動態", width: 1080, height: 1920, active: true },
    { id: "yt_cover", name: "YouTube 封面", width: 1280, height: 720, active: true },
    { id: "yt_shorts", name: "YouTube Shorts", width: 1080, height: 1920, active: true },
  ],
};
export const DEFAULT_SUBTITLE_TRANSLATION = {
  // Verified 2026-12-06 against NVIDIA's live /v1/models list (no key needed),
  // docs, and in-repo precedent (nvidia.ts already uses it as connection-test model).
  // nemotron-ocr-v1 and meta/llama-3.1-8b-instruct are ABSENT from the live list — never use them.
  enabled: true,
  model: "nvidia/nemotron-3.5-bolt-e4b",
};
export const DEFAULT_QUESTS: { enabled: boolean; quests: QuestDefinition[] } = {
  enabled: true,
  quests: [
    { id: "quest_tools_3", title: "多才多藝", description: "本週使用 3 種不同工具", condition: { type: "distinct_tools", count: 3 }, rewardPoints: 20, active: true },
    { id: "quest_checkin_3", title: "天天報到", description: "本週簽到 3 天", condition: { type: "checkin_days", count: 3 }, rewardPoints: 20, active: true },
    { id: "quest_jobs_5", title: "效率達人", description: "本週完成 5 個任務", condition: { type: "jobs_completed", count: 5 }, rewardPoints: 30, active: true },
  ],
};
export const DEFAULT_JOB_NOTIFICATIONS = { enabled: true };
export const DEFAULT_BRAND_KIT = { enabled: true };
export const DEFAULT_ANNUAL_BILLING = {
  enabled: true,
  // 年繳 = 月費 × monthsCharged（預設 10，等於送 2 個月）。
  monthsCharged: 10,
  priceIds: { professional: "", ultimate: "" },
};
export const DEFAULT_CREDIT_PACKS: { enabled: boolean; packs: CreditPack[] } = {
  enabled: true,
  packs: [
    { id: "pack_100", points: 100, priceTwd: 49, stripePriceId: "", active: true },
    { id: "pack_500", points: 500, priceTwd: 199, stripePriceId: "", active: true },
    { id: "pack_1000", points: 1000, priceTwd: 349, stripePriceId: "", active: true },
  ],
};
// 點數 12 = 與圖片拼貼（12 點）、圖片特效（12 點）同級：同為單張圖 Canvas 合成。
export const DEFAULT_PHOTO_TEMPLATES: { enabled: boolean; pricePoints: number; templates: PhotoTemplateSetting[] } = {
  enabled: true,
  pricePoints: 12,
  templates: [
    { id: "minimal", name: "極簡留白", active: true },
    { id: "travel", name: "旅途記事", active: true },
    { id: "food", name: "美食食記", active: true },
    { id: "daily", name: "日常手寫", active: true },
    { id: "film", name: "底片時光", active: true },
  ],
};

/** 照片拼貼 / 月報（2026-12-09，2026-12-09 擴充至 22 個模板）：首張照片 basePricePoints，每多一張照片加 perPhotoPoints。 */
export const DEFAULT_PHOTO_COLLAGE: { enabled: boolean; basePricePoints: number; perPhotoPoints: number; templates: PhotoTemplateSetting[] } = {
  enabled: true,
  basePricePoints: 12,
  perPhotoPoints: 2,
  templates: [
    { id: "recap-16", name: "月報 16 宮格", active: true },
    { id: "recap-12", name: "月報 12 宮格", active: true },
    { id: "recap-9", name: "月報 9 宮格", active: true },
    { id: "recap-20", name: "月報 20 宮格", active: true },
    { id: "recap-6", name: "月報 6 宮格", active: true },
    { id: "recap-4", name: "月報 4 宮格", active: true },
    { id: "recap-8", name: "月報 8 宮格", active: true },
    { id: "grid-4", name: "四格拼貼", active: true },
    { id: "grid-6", name: "六格拼貼", active: true },
    { id: "grid-9", name: "九宮格", active: true },
    { id: "grid-12", name: "十二格拼貼", active: true },
    { id: "grid-16", name: "十六格拼貼", active: true },
    { id: "grid-8", name: "八格拼貼", active: true },
    { id: "grid-10", name: "十格拼貼", active: true },
    { id: "duo-2", name: "雙拼", active: true },
    { id: "hero-3", name: "主角 3 張", active: true },
    { id: "hero-5", name: "主角 5 張", active: true },
    { id: "hero-7", name: "主角 7 張", active: true },
    { id: "film-6", name: "底片六格", active: true },
    { id: "film-8", name: "底片八格", active: true },
    { id: "polaroid-4", name: "拍立得四格", active: true },
    { id: "polaroid-6", name: "拍立得六格", active: true },
  ],
};

/** 音檔壓縮（2026-12-13）：每檔點數，與檔案壓縮（10 點）同級。 */
export const DEFAULT_AUDIO_COMPRESS: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 10,
};

/** GIF 動圖壓縮（2026-12-13）：每檔點數，與音檔壓縮同級。 */
export const DEFAULT_GIF_COMPRESS: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 10,
};

/** 文件圖片壓縮（2026-12-13）：每檔點數，內嵌圖片逐張解碼重壓，略高於純轉碼工具。 */
export const DEFAULT_DOC_MEDIA_COMPRESS: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 12,
};

/**
 * 新功能標籤（2026-12-14 Wei 規則「新功能標籤持續2週」）：工具上線後
 * windowDays 天（含）內顯示「新功能」標籤、之後自動消失（判斷見
 * src/lib/new-tool.ts）。enabled 關閉時全部工具都不顯示標籤。
 */
export const DEFAULT_NEW_TOOL_LABEL: { enabled: boolean; windowDays: number } = {
  enabled: true,
  windowDays: 14,
};

/** 證件照製作（2026-12-15）：每次匯出點數（單張與 4×6 排版各算一次）。 */
export const DEFAULT_ID_PHOTO: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 15,
};

/** QR Code 產生 / 辨識（2026-12-15）：每次成功產生或成功辨識的點數（辨識不到不扣點）。 */
export const DEFAULT_QR_CODE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 5,
};

/** 圖片取色（2026-12-15）：每次取色點數（下載已取好的色票圖不另外收費）。 */
export const DEFAULT_PALETTE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 5,
};

/** 圖片加字（2026-12-15）：每次匯出點數。 */
export const DEFAULT_IMAGE_TEXT: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 8,
};

/** 影片畫面裁切（2026-12-15）：每支影片點數，FFmpeg 重編碼，與影片壓縮同級略低。 */
export const DEFAULT_VIDEO_CROP: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 20,
};

/** 影片倒放（2026-12-15）：每支影片點數，分段倒放重編碼。 */
export const DEFAULT_VIDEO_REVERSE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 20,
};

/** 字幕燒錄（2026-12-15）：每支影片點數，ASS 燒錄重編碼，與自動字幕（30）同級略低（不含辨識）。 */
export const DEFAULT_SUBTITLE_BURN: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 25,
};

/** 影片封面製作（2026-12-15）：每次匯出點數，瀏覽器擷取影格 + Canvas 合成。 */
export const DEFAULT_VIDEO_THUMBNAIL: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 10,
};

/** 音檔轉逐字稿（2026-12-15）：每段音檔點數，瀏覽器端 AI 辨識，與自動字幕同價。 */
export const DEFAULT_AUDIO_TRANSCRIPT: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 30,
};

/** 音訊降噪（2026-12-15）：每段音檔點數，傳統頻譜演算法（非 AI）重編碼。 */
export const DEFAULT_AUDIO_DENOISE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 15,
};

/** 變聲（2026-12-15）：每段音檔點數，音高位移重編碼。 */
export const DEFAULT_VOICE_CHANGE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 10,
};

/** 波形圖產生（2026-12-15）：每次匯出點數，瀏覽器解碼 + Canvas 繪製。 */
export const DEFAULT_AUDIO_WAVEFORM: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 8,
};

/** PDF 加頁碼（2026-12-15）：每份 PDF 點數，瀏覽器端 pdf-lib 加頁碼（非 AI）。 */
export const DEFAULT_PDF_PAGE_NUM: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 8,
};

/** Markdown 轉換（2026-12-15）：每次下載轉換結果點數，瀏覽器端轉換（非 AI），預覽免費。 */
export const DEFAULT_MARKDOWN: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 8,
};

/**
 * AI 文案產生（2026-12-15）：伺服器端 AI 文字生成，點數依實際用量計算
 * （費率見 DEFAULT_AI_TOKEN_PRICING，後台第 44 區調整）。
 * 模型與字幕翻譯共用已驗證的文字模型（2026-12-06 查 live /v1/models 確認在列）；
 * 模型留空時功能自動停用，絕不放行未驗證的模型。
 */
export const DEFAULT_AI_COPYWRITE: { enabled: boolean; model: string } = {
  enabled: true,
  model: "nvidia/nemotron-3.5-bolt-e4b",
};

/** 影片綠幕去背（2026-12-15）：每支影片點數，傳統演算法去背（非 AI）重編碼，與字幕燒錄同級。 */
export const DEFAULT_VIDEO_CHROMAKEY: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 25,
};

/** 影片畫面穩定（2026-12-15）：每支影片點數，傳統演算法穩定（非 AI）重編碼。 */
export const DEFAULT_VIDEO_STABILIZE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 25,
};

/** 影片抽幀打包（2026-12-15）：每次抽幀點數（成功抽出才扣，一次最多 300 張）。 */
export const DEFAULT_VIDEO_FRAMES: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 15,
};

/** 人臉自動馬賽克（2026-12-15）：每張照片點數。AI 偵測在瀏覽器端執行，照片不上傳。 */
export const DEFAULT_FACE_BLUR: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 15,
};

/** 相似照片查找（2026-12-15）：每次比對點數（一次最多 100 張，視覺雜湊分群，非 AI）。 */
export const DEFAULT_SIMILAR_PHOTOS: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 10,
};

/** 照片去 EXIF（2026-12-15）：每次去除點數（一次最多 50 張，驗證零中繼資料才扣點）。 */
export const DEFAULT_EXIF_STRIP: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 5,
};

/** PDF 表格擷取（2026-12-15）：每次擷取點數（預覽免費，下載才扣；非 AI）。 */
export const DEFAULT_PDF_TABLE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 15,
};

/** 掃描 PDF 變可搜尋（2026-12-15）：每份文件點數（一次最多 20 頁，瀏覽器端 AI 辨識）。 */
export const DEFAULT_PDF_SEARCHABLE: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 20,
};

/**
 * 字幕檔翻譯（2026-12-15）：伺服器端 AI 翻譯（一次最多 1000 條），點數依
 * 實際用量計算（費率見 DEFAULT_AI_TOKEN_PRICING，後台第 44 區調整）。
 * 模型與字幕翻譯／AI 文案共用已驗證的文字模型（2026-12-06
 * 查 live /v1/models 確認在列）；模型留空時功能自動停用。
 */
export const DEFAULT_SUBTITLE_FILE_TRANSLATE: { enabled: boolean; model: string } = {
  enabled: true,
  model: "nvidia/nemotron-3.5-bolt-e4b",
};

/** 響度正規化（2026-12-15）：每段音檔／影片點數，傳統演算法（非 AI）。 */
export const DEFAULT_AUDIO_LOUDNORM: { enabled: boolean; pricePoints: number } = {
  enabled: true,
  pricePoints: 10,
};

/**
 * 文字 AI 用量計價（2026-12-15 Wei 指示「依照消耗的 token 越多越貴」）：
 * AI 文案產生、字幕翻譯、字幕檔翻譯、AI OCR 依實際用量收費——
 * 點數 = clamp(ceil(總 token / 1000 * ratePer1000Tokens), minPoints, capPoints)。
 * 費率只在後台調整，使用者介面只顯示點數（預估／實際），不顯示費率。
 * 公式與估算備援見 src/lib/token-pricing.ts。
 */
export const DEFAULT_AI_TOKEN_PRICING: {
  ratePer1000Tokens: number;
  minPoints: number;
  capPoints: number;
} = {
  ratePer1000Tokens: 10,
  minPoints: 10,
  capPoints: 150,
};

/**
 * 合併資料庫裡的拼貼模板開關與程式預設：以程式的模板清單為準（id 與
 * 名稱來自程式碼，改名後管理員畫面不會殘留舊名），資料庫只決定 active；
 * 程式新增的模板預設開啟、程式刪掉的模板不再出現。DB 尚未存過此 key 時
 * 直接回傳程式預設（與 getFeatureSetting 的逐鍵合併互補：那裡是整批
 * 取代 templates 陣列，舊的 12 個模板清單會蓋掉新的 22 個）。
 */
export function mergeCollageTemplates(
  dbTemplates: unknown,
): PhotoTemplateSetting[] {
  const defaults = DEFAULT_PHOTO_COLLAGE.templates;
  if (!Array.isArray(dbTemplates)) return defaults.map((t) => ({ ...t }));
  const byId = new Map<string, { active?: unknown }>();
  for (const t of dbTemplates) {
    if (t && typeof t === "object" && typeof (t as { id?: unknown }).id === "string") {
      byId.set((t as { id: string }).id, t as { active?: unknown });
    }
  }
  return defaults.map((t) => {
    const saved = byId.get(t.id);
    return { ...t, active: saved && typeof saved.active === "boolean" ? saved.active : true };
  });
}

export const FEATURE_DEFAULTS: Record<string, unknown> = {
  [FEATURE_QUICK_SEARCH]: DEFAULT_QUICK_SEARCH,
  [FEATURE_MOBILE_POINTS_CHIP]: DEFAULT_MOBILE_POINTS_CHIP,
  [FEATURE_JOBS_LIST]: DEFAULT_JOBS_LIST,
  [FEATURE_ONBOARDING]: DEFAULT_ONBOARDING,
  [FEATURE_PINNED_TOOLS]: DEFAULT_PINNED_TOOLS,
  [FEATURE_SOCIAL_PRESETS]: DEFAULT_SOCIAL_PRESETS,
  [FEATURE_SUBTITLE_TRANSLATION]: DEFAULT_SUBTITLE_TRANSLATION,
  [FEATURE_QUESTS]: DEFAULT_QUESTS,
  [FEATURE_JOB_NOTIFICATIONS]: DEFAULT_JOB_NOTIFICATIONS,
  [FEATURE_BRAND_KIT]: DEFAULT_BRAND_KIT,
  [FEATURE_ANNUAL_BILLING]: DEFAULT_ANNUAL_BILLING,
  [FEATURE_CREDIT_PACKS]: DEFAULT_CREDIT_PACKS,
  [FEATURE_PHOTO_TEMPLATES]: DEFAULT_PHOTO_TEMPLATES,
  [FEATURE_PHOTO_COLLAGE]: DEFAULT_PHOTO_COLLAGE,
  [FEATURE_AUDIO_COMPRESS]: DEFAULT_AUDIO_COMPRESS,
  [FEATURE_GIF_COMPRESS]: DEFAULT_GIF_COMPRESS,
  [FEATURE_DOC_MEDIA_COMPRESS]: DEFAULT_DOC_MEDIA_COMPRESS,
  [FEATURE_NEW_TOOL_LABEL]: DEFAULT_NEW_TOOL_LABEL,
  [FEATURE_ID_PHOTO]: DEFAULT_ID_PHOTO,
  [FEATURE_QR_CODE]: DEFAULT_QR_CODE,
  [FEATURE_PALETTE]: DEFAULT_PALETTE,
  [FEATURE_IMAGE_TEXT]: DEFAULT_IMAGE_TEXT,
  [FEATURE_VIDEO_CROP]: DEFAULT_VIDEO_CROP,
  [FEATURE_VIDEO_REVERSE]: DEFAULT_VIDEO_REVERSE,
  [FEATURE_SUBTITLE_BURN]: DEFAULT_SUBTITLE_BURN,
  [FEATURE_VIDEO_THUMBNAIL]: DEFAULT_VIDEO_THUMBNAIL,
  [FEATURE_AUDIO_TRANSCRIPT]: DEFAULT_AUDIO_TRANSCRIPT,
  [FEATURE_AUDIO_DENOISE]: DEFAULT_AUDIO_DENOISE,
  [FEATURE_VOICE_CHANGE]: DEFAULT_VOICE_CHANGE,
  [FEATURE_AUDIO_WAVEFORM]: DEFAULT_AUDIO_WAVEFORM,
  [FEATURE_PDF_PAGE_NUM]: DEFAULT_PDF_PAGE_NUM,
  [FEATURE_MARKDOWN]: DEFAULT_MARKDOWN,
  [FEATURE_AI_COPYWRITE]: DEFAULT_AI_COPYWRITE,
  [FEATURE_VIDEO_CHROMAKEY]: DEFAULT_VIDEO_CHROMAKEY,
  [FEATURE_VIDEO_STABILIZE]: DEFAULT_VIDEO_STABILIZE,
  [FEATURE_VIDEO_FRAMES]: DEFAULT_VIDEO_FRAMES,
  [FEATURE_FACE_BLUR]: DEFAULT_FACE_BLUR,
  [FEATURE_SIMILAR_PHOTOS]: DEFAULT_SIMILAR_PHOTOS,
  [FEATURE_EXIF_STRIP]: DEFAULT_EXIF_STRIP,
  [FEATURE_PDF_TABLE]: DEFAULT_PDF_TABLE,
  [FEATURE_PDF_SEARCHABLE]: DEFAULT_PDF_SEARCHABLE,
  [FEATURE_SUBTITLE_FILE_TRANSLATE]: DEFAULT_SUBTITLE_FILE_TRANSLATE,
  [FEATURE_AUDIO_LOUDNORM]: DEFAULT_AUDIO_LOUDNORM,
  [FEATURE_AI_TOKEN_PRICING]: DEFAULT_AI_TOKEN_PRICING,
};
