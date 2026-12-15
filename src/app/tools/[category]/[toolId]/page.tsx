import Link from "next/link";
import { notFound } from "next/navigation";
import { getTool, toolsByCategory, CATEGORY_LABEL, type ToolCategory } from "@/lib/tools";
import { isEarlyAccessActive } from "@/lib/membership";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { RepairWorkspace } from "@/components/RepairWorkspace";
import { SubtitleWorkspace } from "@/components/SubtitleWorkspace";
import { WatermarkWorkspace } from "@/components/WatermarkWorkspace";
import { WatermarkRemoveWorkspace } from "@/components/WatermarkRemoveWorkspace";
import { VideoWatermarkWorkspace } from "@/components/VideoWatermarkWorkspace";
import { VideoWatermarkRemoveWorkspace } from "@/components/VideoWatermarkRemoveWorkspace";
import { PhotoTemplateWorkspace } from "@/components/PhotoTemplateWorkspace";
import { PhotoCollageWorkspace } from "@/components/PhotoCollageWorkspace";
import { OutpaintWorkspace } from "@/components/OutpaintWorkspace";
import { ObjectRemoveWorkspace } from "@/components/ObjectRemoveWorkspace";
import { ColorizeWorkspace } from "@/components/ColorizeWorkspace";
import { StyleWorkspace } from "@/components/StyleWorkspace";
import { IdPhotoWorkspace } from "@/components/IdPhotoWorkspace";
import { QrWorkspace } from "@/components/QrWorkspace";
import { PaletteWorkspace } from "@/components/PaletteWorkspace";
import { TextOnImageWorkspace } from "@/components/TextOnImageWorkspace";
import { VideoCropWorkspace } from "@/components/VideoCropWorkspace";
import { VideoReverseWorkspace } from "@/components/VideoReverseWorkspace";
import { SubtitleBurnWorkspace } from "@/components/SubtitleBurnWorkspace";
import { VideoThumbnailWorkspace } from "@/components/VideoThumbnailWorkspace";
import { TranscriptWorkspace } from "@/components/TranscriptWorkspace";
import { DenoiseWorkspace } from "@/components/DenoiseWorkspace";
import { VoiceWorkspace } from "@/components/VoiceWorkspace";
import { WaveformWorkspace } from "@/components/WaveformWorkspace";
import { PdfPageNumWorkspace } from "@/components/PdfPageNumWorkspace";
import { MarkdownWorkspace } from "@/components/MarkdownWorkspace";
import { AiCopywriteWorkspace } from "@/components/AiCopywriteWorkspace";
import { ChromaKeyWorkspace } from "@/components/ChromaKeyWorkspace";
import { StabilizeWorkspace } from "@/components/StabilizeWorkspace";
import { FramesWorkspace } from "@/components/FramesWorkspace";
import { FaceBlurWorkspace } from "@/components/FaceBlurWorkspace";
import { SimilarPhotosWorkspace } from "@/components/SimilarPhotosWorkspace";
import { ExifStripWorkspace } from "@/components/ExifStripWorkspace";
import { PdfTableWorkspace } from "@/components/PdfTableWorkspace";
import { PdfSearchableWorkspace } from "@/components/PdfSearchableWorkspace";
import { SubtitleTranslateWorkspace } from "@/components/SubtitleTranslateWorkspace";
import { LoudnormWorkspace } from "@/components/LoudnormWorkspace";
import { ToolLoginGate } from "@/components/ToolLoginGate";
import { ChevronRight, Sparkles, ArrowLeft } from "lucide-react";

const VALID_CATS = ["image", "video", "pdf", "audio", "document", "converter", "file"];

export default async function ToolPage({ params }: { params: Promise<{ category: string; toolId: string }> }) {
  const { category, toolId } = await params;
  if (!VALID_CATS.includes(category)) notFound();
  const tool = getTool(toolId);
  if (!tool || tool.category !== category) notFound();
  const related = toolsByCategory(category as ToolCategory).filter((t) => t.id !== toolId).slice(0, 4);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 sm:py-12">
      <nav className="mb-6 flex flex-wrap items-center gap-1.5 text-sm text-[#475569]">
        <Link href="/" className="hover:text-[#0284C7] font-semibold">首頁</Link>
        <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" />
        <Link href="/tools" className="hover:text-[#0284C7] font-semibold">所有工具</Link>
        <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" />
        <Link href={`/tools/${category}`} className="hover:text-[#0284C7] font-semibold">{CATEGORY_LABEL[category as ToolCategory]}</Link>
        <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" />
        <span className="font-bold text-[#0F172A]">{tool.name}</span>
      </nav>

      <div className="mb-8 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E0F2FE] px-3.5 py-1 text-xs font-black text-[#0284C7]">
                <Sparkles className="h-3.5 w-3.5" />
                {CATEGORY_LABEL[category as ToolCategory]}
              </span>
              {tool.requiresPro && (
                <span className="badge-pro rounded-full px-3 py-1 text-xs font-black tracking-wider">
                  PRO 旗艦
                </span>
              )}
              {tool.isAi && (
                <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-black tracking-wider text-violet-700">
                  AI
                </span>
              )}
              {isEarlyAccessActive(tool.earlyAccessUntil) && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-black tracking-wider text-amber-700">
                  ULTIMATE 搶先體驗
                </span>
              )}
              {tool.comingSoon && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-black tracking-wider text-amber-700">
                  即將推出
                </span>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-black text-[#0F172A] sm:text-3xl">{tool.name}</h1>
            <p className="mt-2.5 text-base leading-relaxed text-[#334155] font-medium">{tool.description}</p>
          </div>
          <Link
            href={`/tools/${category}`}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border-2 border-[#E2E8F0] bg-white px-5 py-2.5 text-sm font-bold text-[#0F172A] transition hover:border-[#0284C7] hover:bg-[#F8FAFC]"
          >
            <ArrowLeft className="h-4 w-4" />
            返回分類
          </Link>
        </div>
      </div>

      {/* 登入門檻：全部工具都要登入才能使用（含直接開工具 URL）；瀏覽工具列表不受影響 */}
      <ToolLoginGate toolName={tool.name} earlyAccessUntil={tool.earlyAccessUntil}>
        {tool.id === "img-repair" ? <RepairWorkspace /> : tool.id === "vid-subtitles" ? <SubtitleWorkspace /> : tool.id === "img-watermark" ? <WatermarkWorkspace /> : tool.id === "img-watermark-remove" ? <WatermarkRemoveWorkspace /> : tool.id === "vid-watermark" ? <VideoWatermarkWorkspace /> : tool.id === "vid-watermark-remove" ? <VideoWatermarkRemoveWorkspace /> : tool.id === "img-template" ? <PhotoTemplateWorkspace /> : tool.id === "img-collage-monthly" ? <PhotoCollageWorkspace /> : tool.id === "img-outpaint" ? <OutpaintWorkspace /> : tool.id === "img-id-photo" ? <IdPhotoWorkspace /> : tool.id === "img-qr" ? <QrWorkspace /> : tool.id === "img-palette" ? <PaletteWorkspace /> : tool.id === "img-text" ? <TextOnImageWorkspace /> : tool.id === "vid-crop" ? <VideoCropWorkspace /> : tool.id === "vid-reverse" ? <VideoReverseWorkspace /> : tool.id === "vid-subtitle-burn" ? <SubtitleBurnWorkspace /> : tool.id === "vid-thumbnail" ? <VideoThumbnailWorkspace /> : tool.id === "aud-transcript" ? <TranscriptWorkspace /> : tool.id === "aud-denoise" ? <DenoiseWorkspace /> : tool.id === "aud-voice" ? <VoiceWorkspace /> : tool.id === "aud-waveform" ? <WaveformWorkspace /> : tool.id === "pdf-pagenum" ? <PdfPageNumWorkspace /> : tool.id === "doc-markdown" ? <MarkdownWorkspace /> : tool.id === "doc-ai-copy" ? <AiCopywriteWorkspace /> : tool.id === "img-object-remove" ? <ObjectRemoveWorkspace /> : tool.id === "img-colorize" ? <ColorizeWorkspace /> : tool.id === "img-style" ? <StyleWorkspace /> : tool.id === "vid-chromakey" ? <ChromaKeyWorkspace /> : tool.id === "vid-stabilize" ? <StabilizeWorkspace /> : tool.id === "vid-frames" ? <FramesWorkspace /> : tool.id === "img-face-blur" ? <FaceBlurWorkspace /> : tool.id === "img-similar" ? <SimilarPhotosWorkspace /> : tool.id === "img-exif-strip" ? <ExifStripWorkspace /> : tool.id === "pdf-table" ? <PdfTableWorkspace /> : tool.id === "pdf-searchable" ? <PdfSearchableWorkspace /> : tool.id === "vid-subtitle-translate" ? <SubtitleTranslateWorkspace /> : tool.id === "aud-loudnorm" ? <LoudnormWorkspace /> : <ToolWorkspace toolId={tool.id} />}
      </ToolLoginGate>

      {related.length > 0 && (
        <div className="mt-8">
          <h2 className="text-xl font-black text-[#0F172A]">更多相關工具</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((t) => (
              <Link
                key={t.id}
                href={`/tools/${t.category}/${t.id}`}
                className="card-hover rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm transition active:scale-[0.98]"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-[#0F172A]">{t.name}</h3>
                  <span className="flex shrink-0 items-center gap-1">
                    {t.isAi && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[9px] font-black text-violet-700">
                        AI
                      </span>
                    )}
                    {t.requiresPro && (
                      <span className="badge-pro rounded-full px-2 py-0.5 text-[9px] font-black">
                        PRO
                      </span>
                    )}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#334155] font-medium">
                  {t.description}
                </p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
