// 12 項新功能的管理員設定（2026-12-06）：全部存在 systemSettings，每個功能一個 key。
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
  pricePoints: 10,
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

/** 照片拼貼 / Retro 月報（2026-12-09）：首張照片 basePricePoints，每多一張照片加 perPhotoPoints。 */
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
    { id: "grid-4", name: "復古四格", active: true },
    { id: "grid-6", name: "復古六格", active: true },
    { id: "grid-9", name: "復古九宮格", active: true },
    { id: "grid-12", name: "復古十二格", active: true },
    { id: "grid-16", name: "復古十六格", active: true },
    { id: "film-6", name: "底片六格", active: true },
    { id: "polaroid-4", name: "拍立得四格", active: true },
  ],
};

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
};
