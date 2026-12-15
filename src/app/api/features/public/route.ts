import { NextResponse } from "next/server";
import { ensureSeed } from "@/lib/seed";
import {
  getSubtitleTranslationSettings,
  getAnnualBillingSettings,
  getCreditPacksSettings,
  getPhotoTemplatesSettings,
  getPhotoCollageSettings,
  getNewToolLabelSettings,
  getIdPhotoSettings,
  getQrCodeSettings,
  getPaletteSettings,
  getImageTextSettings,
  getVideoCropSettings,
  getVideoReverseSettings,
  getSubtitleBurnSettings,
  getVideoThumbnailSettings,
  getAudioTranscriptSettings,
  getAudioDenoiseSettings,
  getVoiceChangeSettings,
  getAudioWaveformSettings,
  getPdfPageNumSettings,
  getMarkdownSettings,
  getAiCopywriteSettings,
  getVideoChromakeySettings,
  getVideoStabilizeSettings,
  getVideoFramesSettings,
  getFaceBlurSettings,
  getSimilarPhotosSettings,
  getExifStripSettings,
  getPdfTableSettings,
  getPdfSearchableSettings,
  getSubtitleFileTranslateSettings,
  getAudioLoudnormSettings,
  getAiTokenPricingSettings,
} from "@/lib/feature-settings-server";
import { activeCreditPacks } from "@/lib/billing";
import { getAiConfig } from "@/lib/ai/config";

// 公開設定（給定價頁與字幕工具讀取）：只含前端需要的公開欄位。
// 絕不回傳 Stripe Price ID（結帳由伺服器端解析）與翻譯模型 ID（僅管理員後台可見）。
export async function GET() {
  await ensureSeed();
  const [sub, annual, packs, photoTemplates, photoCollage, newToolLabel, idPhoto, qrCode, palette, imageText, videoCrop, videoReverse, subtitleBurn, videoThumbnail, audioTranscript, audioDenoise, voiceChange, audioWaveform, pdfPageNum, markdown, aiCopywrite, videoChromakey, videoStabilize, videoFrames, faceBlur, similarPhotos, exifStrip, pdfTable, pdfSearchable, subtitleFileTranslate, audioLoudnorm, aiTokenPricing, aiOutpaint, aiObjectRemove, aiColorize, aiStyle] = await Promise.all([
    getSubtitleTranslationSettings(),
    getAnnualBillingSettings(),
    getCreditPacksSettings(),
    getPhotoTemplatesSettings(),
    getPhotoCollageSettings(),
    getNewToolLabelSettings(),
    getIdPhotoSettings(),
    getQrCodeSettings(),
    getPaletteSettings(),
    getImageTextSettings(),
    getVideoCropSettings(),
    getVideoReverseSettings(),
    getSubtitleBurnSettings(),
    getVideoThumbnailSettings(),
    getAudioTranscriptSettings(),
    getAudioDenoiseSettings(),
    getVoiceChangeSettings(),
    getAudioWaveformSettings(),
    getPdfPageNumSettings(),
    getMarkdownSettings(),
    getAiCopywriteSettings(),
    getVideoChromakeySettings(),
    getVideoStabilizeSettings(),
    getVideoFramesSettings(),
    getFaceBlurSettings(),
    getSimilarPhotosSettings(),
    getExifStripSettings(),
    getPdfTableSettings(),
    getPdfSearchableSettings(),
    getSubtitleFileTranslateSettings(),
    getAudioLoudnormSettings(),
    getAiTokenPricingSettings(),
    getAiConfig("img-outpaint"),
    getAiConfig("img-object-remove"),
    getAiConfig("img-colorize"),
    getAiConfig("img-style"),
  ]);
  return NextResponse.json({
    subtitleTranslation: { enabled: sub.enabled },
    annualBilling: { enabled: annual.enabled, monthsCharged: annual.monthsCharged },
    creditPacks: {
      enabled: packs.enabled,
      packs: activeCreditPacks(packs.packs).map((p) => ({
        id: p.id,
        points: p.points,
        priceTwd: p.priceTwd,
      })),
    },
    photoTemplates: {
      enabled: photoTemplates.enabled,
      pricePoints: photoTemplates.pricePoints,
      templates: photoTemplates.templates
        .filter((t) => t.active)
        .map((t) => ({ id: t.id, name: t.name })),
    },
    photoCollage: {
      enabled: photoCollage.enabled,
      basePricePoints: photoCollage.basePricePoints,
      perPhotoPoints: photoCollage.perPhotoPoints,
      templates: photoCollage.templates
        .filter((t) => t.active)
        .map((t) => ({ id: t.id, name: t.name })),
    },
    // 新功能標籤：會員首頁「新功能」區與標籤天數（預設上線後 14 天）。
    newToolLabel: { enabled: newToolLabel.enabled, windowDays: newToolLabel.windowDays },
    // 圖片工具批次 1（2026-12-15）：工作區顯示價格用，伺服器端 /api/jobs 強制計價。
    idPhoto: { enabled: idPhoto.enabled, pricePoints: idPhoto.pricePoints },
    qrCode: { enabled: qrCode.enabled, pricePoints: qrCode.pricePoints },
    palette: { enabled: palette.enabled, pricePoints: palette.pricePoints },
    imageText: { enabled: imageText.enabled, pricePoints: imageText.pricePoints },
    // 影片工具批次 2（2026-12-15）：工作區顯示價格用，伺服器端 /api/jobs 強制計價。
    videoCrop: { enabled: videoCrop.enabled, pricePoints: videoCrop.pricePoints },
    videoReverse: { enabled: videoReverse.enabled, pricePoints: videoReverse.pricePoints },
    subtitleBurn: { enabled: subtitleBurn.enabled, pricePoints: subtitleBurn.pricePoints },
    videoThumbnail: { enabled: videoThumbnail.enabled, pricePoints: videoThumbnail.pricePoints },
    // 音訊工具批次 3（2026-12-15）：工作區顯示價格用，伺服器端 /api/jobs 強制計價。
    audioTranscript: { enabled: audioTranscript.enabled, pricePoints: audioTranscript.pricePoints },
    audioDenoise: { enabled: audioDenoise.enabled, pricePoints: audioDenoise.pricePoints },
    voiceChange: { enabled: voiceChange.enabled, pricePoints: voiceChange.pricePoints },
    audioWaveform: { enabled: audioWaveform.enabled, pricePoints: audioWaveform.pricePoints },
    // 文件工具批次 4（2026-12-15）：工作區顯示價格用，伺服器端強制計價。
    // AI 文案的模型 ID 不公開（僅管理員後台可見），這裡只給開關；點數依實際用量計算。
    pdfPageNum: { enabled: pdfPageNum.enabled, pricePoints: pdfPageNum.pricePoints },
    markdown: { enabled: markdown.enabled, pricePoints: markdown.pricePoints },
    aiCopywrite: { enabled: aiCopywrite.enabled },
    // 影片工具批次 6（2026-12-15）：工作區顯示價格用，伺服器端 /api/jobs 強制計價。
    videoChromakey: { enabled: videoChromakey.enabled, pricePoints: videoChromakey.pricePoints },
    videoStabilize: { enabled: videoStabilize.enabled, pricePoints: videoStabilize.pricePoints },
    videoFrames: { enabled: videoFrames.enabled, pricePoints: videoFrames.pricePoints },
    // 隱私工具批次 7（2026-12-15）：工作區顯示價格用，伺服器端 /api/jobs 強制計價。
    faceBlur: { enabled: faceBlur.enabled, pricePoints: faceBlur.pricePoints },
    similarPhotos: { enabled: similarPhotos.enabled, pricePoints: similarPhotos.pricePoints },
    exifStrip: { enabled: exifStrip.enabled, pricePoints: exifStrip.pricePoints },
    // PDF 工具批次 8（2026-12-15）：工作區顯示價格用，伺服器端 /api/jobs 強制計價。
    pdfTable: { enabled: pdfTable.enabled, pricePoints: pdfTable.pricePoints },
    pdfSearchable: { enabled: pdfSearchable.enabled, pricePoints: pdfSearchable.pricePoints },
    // 批次 9（2026-12-15）：工作區顯示價格用；字幕檔翻譯由專屬路由強制計價，
    // 響度正規化由 /api/jobs 強制計價。模型 ID 不公開。
    subtitleFileTranslate: { enabled: subtitleFileTranslate.enabled },
    audioLoudnorm: { enabled: audioLoudnorm.enabled, pricePoints: audioLoudnorm.pricePoints },
    // AI 擴圖價格的單一真相來源是 /admin/ai-usage 的 AI 設定（ai_model_config），
    // 這裡只把目前價格公開給工作區顯示，不另設 feature-settings 價格。
    aiOutpaint: { enabled: aiOutpaint.enabled, pricePoints: aiOutpaint.creditCost },
    // AI 圖片批次 5（2026-12-15）：同上，價格單一真相來源是 /admin/ai-usage。
    aiObjectRemove: { enabled: aiObjectRemove.enabled, pricePoints: aiObjectRemove.creditCost },
    aiColorize: { enabled: aiColorize.enabled, pricePoints: aiColorize.creditCost },
    aiStyle: { enabled: aiStyle.enabled, pricePoints: aiStyle.creditCost },
    // 文字 AI 依實際用量計價：公開資訊只有最低點數（列表顯示「X 點起」），
    // 費率只在後台設定；執行前預估點數由 /api/ai/estimate 伺服器端計算。
    aiTokenPricing: { minPoints: aiTokenPricing.minPoints },
  });
}
