// 伺服器端專用：讀取新功能的管理員設定（DB systemSettings，缺 key 時用程式預設值補齊）。
// 本檔案 import seed → db → pg，絕對不要被客戶端元件 import（會把 pg 打進瀏覽器 bundle，build 失敗）。
// 客戶端只需要 key/預設值時 import "@/lib/feature-settings"。
import { getSetting } from "@/lib/seed";
import { sanitizeTokenPricing } from "@/lib/token-pricing";
import {
  DEFAULT_ANNUAL_BILLING,
  DEFAULT_BRAND_KIT,
  DEFAULT_CREDIT_PACKS,
  DEFAULT_JOBS_LIST,
  DEFAULT_JOB_NOTIFICATIONS,
  DEFAULT_MOBILE_POINTS_CHIP,
  DEFAULT_ONBOARDING,
  DEFAULT_PHOTO_TEMPLATES,
  DEFAULT_PHOTO_COLLAGE,
  DEFAULT_AUDIO_COMPRESS,
  DEFAULT_GIF_COMPRESS,
  DEFAULT_DOC_MEDIA_COMPRESS,
  DEFAULT_NEW_TOOL_LABEL,
  DEFAULT_ID_PHOTO,
  DEFAULT_QR_CODE,
  DEFAULT_PALETTE,
  DEFAULT_IMAGE_TEXT,
  DEFAULT_VIDEO_CROP,
  DEFAULT_VIDEO_REVERSE,
  DEFAULT_SUBTITLE_BURN,
  DEFAULT_VIDEO_THUMBNAIL,
  DEFAULT_AUDIO_TRANSCRIPT,
  DEFAULT_AUDIO_DENOISE,
  DEFAULT_VOICE_CHANGE,
  DEFAULT_AUDIO_WAVEFORM,
  DEFAULT_PDF_PAGE_NUM,
  DEFAULT_MARKDOWN,
  DEFAULT_AI_COPYWRITE,
  DEFAULT_VIDEO_CHROMAKEY,
  DEFAULT_VIDEO_STABILIZE,
  DEFAULT_VIDEO_FRAMES,
  DEFAULT_FACE_BLUR,
  DEFAULT_SIMILAR_PHOTOS,
  DEFAULT_EXIF_STRIP,
  DEFAULT_PDF_TABLE,
  DEFAULT_PDF_SEARCHABLE,
  DEFAULT_SUBTITLE_FILE_TRANSLATE,
  DEFAULT_AUDIO_LOUDNORM,
  DEFAULT_AI_TOKEN_PRICING,
  mergeCollageTemplates,
  DEFAULT_PINNED_TOOLS,
  DEFAULT_QUESTS,
  DEFAULT_QUICK_SEARCH,
  DEFAULT_SOCIAL_PRESETS,
  DEFAULT_SUBTITLE_TRANSLATION,
  FEATURE_ANNUAL_BILLING,
  FEATURE_BRAND_KIT,
  FEATURE_CREDIT_PACKS,
  FEATURE_JOBS_LIST,
  FEATURE_JOB_NOTIFICATIONS,
  FEATURE_MOBILE_POINTS_CHIP,
  FEATURE_ONBOARDING,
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
  FEATURE_PINNED_TOOLS,
  FEATURE_QUESTS,
  FEATURE_QUICK_SEARCH,
  FEATURE_SOCIAL_PRESETS,
  FEATURE_SUBTITLE_TRANSLATION,
} from "@/lib/feature-settings";

/** 讀一個功能設定；DB 缺 key 時用程式預設值補齊（物件型設定會逐鍵合併）。 */
export async function getFeatureSetting<T>(key: string, fallback: T): Promise<T> {
  const raw = await getSetting(key, fallback);
  if (
    raw !== null && typeof raw === "object" && !Array.isArray(raw) &&
    fallback !== null && typeof fallback === "object" && !Array.isArray(fallback)
  ) {
    return { ...(fallback as Record<string, unknown>), ...(raw as Record<string, unknown>) } as T;
  }
  return (raw ?? fallback) as T;
}

export const getQuickSearchSettings = () => getFeatureSetting(FEATURE_QUICK_SEARCH, DEFAULT_QUICK_SEARCH);
export const getMobilePointsChipSettings = () => getFeatureSetting(FEATURE_MOBILE_POINTS_CHIP, DEFAULT_MOBILE_POINTS_CHIP);
export const getJobsListSettings = () => getFeatureSetting(FEATURE_JOBS_LIST, DEFAULT_JOBS_LIST);
export const getOnboardingSettings = () => getFeatureSetting(FEATURE_ONBOARDING, DEFAULT_ONBOARDING);
export const getPinnedToolsSettings = () => getFeatureSetting(FEATURE_PINNED_TOOLS, DEFAULT_PINNED_TOOLS);
export const getSocialPresetsSettings = () => getFeatureSetting(FEATURE_SOCIAL_PRESETS, DEFAULT_SOCIAL_PRESETS);
export const getSubtitleTranslationSettings = () => getFeatureSetting(FEATURE_SUBTITLE_TRANSLATION, DEFAULT_SUBTITLE_TRANSLATION);
export const getQuestsSettings = () => getFeatureSetting(FEATURE_QUESTS, DEFAULT_QUESTS);
export const getJobNotificationsSettings = () => getFeatureSetting(FEATURE_JOB_NOTIFICATIONS, DEFAULT_JOB_NOTIFICATIONS);
export const getBrandKitSettings = () => getFeatureSetting(FEATURE_BRAND_KIT, DEFAULT_BRAND_KIT);
export const getAnnualBillingSettings = () => getFeatureSetting(FEATURE_ANNUAL_BILLING, DEFAULT_ANNUAL_BILLING);
export const getCreditPacksSettings = () => getFeatureSetting(FEATURE_CREDIT_PACKS, DEFAULT_CREDIT_PACKS);
export const getPhotoTemplatesSettings = () => getFeatureSetting(FEATURE_PHOTO_TEMPLATES, DEFAULT_PHOTO_TEMPLATES);
export const getAudioCompressSettings = () => getFeatureSetting(FEATURE_AUDIO_COMPRESS, DEFAULT_AUDIO_COMPRESS);
export const getGifCompressSettings = () => getFeatureSetting(FEATURE_GIF_COMPRESS, DEFAULT_GIF_COMPRESS);
export const getDocMediaCompressSettings = () => getFeatureSetting(FEATURE_DOC_MEDIA_COMPRESS, DEFAULT_DOC_MEDIA_COMPRESS);
export const getNewToolLabelSettings = () => getFeatureSetting(FEATURE_NEW_TOOL_LABEL, DEFAULT_NEW_TOOL_LABEL);
export const getIdPhotoSettings = () => getFeatureSetting(FEATURE_ID_PHOTO, DEFAULT_ID_PHOTO);
export const getQrCodeSettings = () => getFeatureSetting(FEATURE_QR_CODE, DEFAULT_QR_CODE);
export const getPaletteSettings = () => getFeatureSetting(FEATURE_PALETTE, DEFAULT_PALETTE);
export const getImageTextSettings = () => getFeatureSetting(FEATURE_IMAGE_TEXT, DEFAULT_IMAGE_TEXT);
export const getVideoCropSettings = () => getFeatureSetting(FEATURE_VIDEO_CROP, DEFAULT_VIDEO_CROP);
export const getVideoReverseSettings = () => getFeatureSetting(FEATURE_VIDEO_REVERSE, DEFAULT_VIDEO_REVERSE);
export const getSubtitleBurnSettings = () => getFeatureSetting(FEATURE_SUBTITLE_BURN, DEFAULT_SUBTITLE_BURN);
export const getVideoThumbnailSettings = () => getFeatureSetting(FEATURE_VIDEO_THUMBNAIL, DEFAULT_VIDEO_THUMBNAIL);
export const getAudioTranscriptSettings = () => getFeatureSetting(FEATURE_AUDIO_TRANSCRIPT, DEFAULT_AUDIO_TRANSCRIPT);
export const getAudioDenoiseSettings = () => getFeatureSetting(FEATURE_AUDIO_DENOISE, DEFAULT_AUDIO_DENOISE);
export const getVoiceChangeSettings = () => getFeatureSetting(FEATURE_VOICE_CHANGE, DEFAULT_VOICE_CHANGE);
export const getAudioWaveformSettings = () => getFeatureSetting(FEATURE_AUDIO_WAVEFORM, DEFAULT_AUDIO_WAVEFORM);
export const getPdfPageNumSettings = () => getFeatureSetting(FEATURE_PDF_PAGE_NUM, DEFAULT_PDF_PAGE_NUM);
export const getMarkdownSettings = () => getFeatureSetting(FEATURE_MARKDOWN, DEFAULT_MARKDOWN);
export const getAiCopywriteSettings = () => getFeatureSetting(FEATURE_AI_COPYWRITE, DEFAULT_AI_COPYWRITE);
export const getVideoChromakeySettings = () => getFeatureSetting(FEATURE_VIDEO_CHROMAKEY, DEFAULT_VIDEO_CHROMAKEY);
export const getVideoStabilizeSettings = () => getFeatureSetting(FEATURE_VIDEO_STABILIZE, DEFAULT_VIDEO_STABILIZE);
export const getVideoFramesSettings = () => getFeatureSetting(FEATURE_VIDEO_FRAMES, DEFAULT_VIDEO_FRAMES);
export const getFaceBlurSettings = () => getFeatureSetting(FEATURE_FACE_BLUR, DEFAULT_FACE_BLUR);
export const getSimilarPhotosSettings = () => getFeatureSetting(FEATURE_SIMILAR_PHOTOS, DEFAULT_SIMILAR_PHOTOS);
export const getExifStripSettings = () => getFeatureSetting(FEATURE_EXIF_STRIP, DEFAULT_EXIF_STRIP);
export const getPdfTableSettings = () => getFeatureSetting(FEATURE_PDF_TABLE, DEFAULT_PDF_TABLE);
export const getPdfSearchableSettings = () => getFeatureSetting(FEATURE_PDF_SEARCHABLE, DEFAULT_PDF_SEARCHABLE);
export const getSubtitleFileTranslateSettings = () => getFeatureSetting(FEATURE_SUBTITLE_FILE_TRANSLATE, DEFAULT_SUBTITLE_FILE_TRANSLATE);
export const getAudioLoudnormSettings = () => getFeatureSetting(FEATURE_AUDIO_LOUDNORM, DEFAULT_AUDIO_LOUDNORM);
/** 文字 AI 用量計價費率（後台 /admin/features 第 44 區；讀不到時用程式預設，整理成安全值）。 */
export async function getAiTokenPricingSettings() {
  const raw = await getFeatureSetting(FEATURE_AI_TOKEN_PRICING, DEFAULT_AI_TOKEN_PRICING);
  return sanitizeTokenPricing(raw);
}
/**
 * 拼貼設定：DB 只決定開關與價錢，模板清單以程式為準合併（見
 * mergeCollageTemplates），避免舊的 12 個模板清單蓋掉新的 22 個，
 * 也避免管理員畫面殘留已改名的模板舊名。
 */
export async function getPhotoCollageSettings() {
  const s = await getFeatureSetting(FEATURE_PHOTO_COLLAGE, DEFAULT_PHOTO_COLLAGE);
  return { ...s, templates: mergeCollageTemplates(s.templates) };
}
