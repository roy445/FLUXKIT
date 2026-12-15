"use client";
import { useState } from "react";
import { TOOLS, CATEGORY_LABEL, type ToolCategory } from "@/lib/tools";
import { ToolWorkspace } from "./ToolWorkspace";
import { RepairWorkspace } from "./RepairWorkspace";
import { SubtitleWorkspace } from "./SubtitleWorkspace";
import { WatermarkWorkspace } from "./WatermarkWorkspace";
import { WatermarkRemoveWorkspace } from "./WatermarkRemoveWorkspace";
import { VideoWatermarkWorkspace } from "./VideoWatermarkWorkspace";
import { VideoWatermarkRemoveWorkspace } from "./VideoWatermarkRemoveWorkspace";
import { OutpaintWorkspace } from "./OutpaintWorkspace";
import { IdPhotoWorkspace } from "./IdPhotoWorkspace";
import { QrWorkspace } from "./QrWorkspace";
import { PaletteWorkspace } from "./PaletteWorkspace";
import { TextOnImageWorkspace } from "./TextOnImageWorkspace";
import { VideoCropWorkspace } from "./VideoCropWorkspace";
import { VideoReverseWorkspace } from "./VideoReverseWorkspace";
import { SubtitleBurnWorkspace } from "./SubtitleBurnWorkspace";
import { VideoThumbnailWorkspace } from "./VideoThumbnailWorkspace";
import { TranscriptWorkspace } from "./TranscriptWorkspace";
import { DenoiseWorkspace } from "./DenoiseWorkspace";
import { VoiceWorkspace } from "./VoiceWorkspace";
import { WaveformWorkspace } from "./WaveformWorkspace";
import { PdfPageNumWorkspace } from "./PdfPageNumWorkspace";
import { MarkdownWorkspace } from "./MarkdownWorkspace";
import { AiCopywriteWorkspace } from "./AiCopywriteWorkspace";
import { ObjectRemoveWorkspace } from "./ObjectRemoveWorkspace";
import { ColorizeWorkspace } from "./ColorizeWorkspace";
import { StyleWorkspace } from "./StyleWorkspace";
import { ChromaKeyWorkspace } from "./ChromaKeyWorkspace";
import { StabilizeWorkspace } from "./StabilizeWorkspace";
import { FramesWorkspace } from "./FramesWorkspace";
import { FaceBlurWorkspace } from "./FaceBlurWorkspace";
import { SimilarPhotosWorkspace } from "./SimilarPhotosWorkspace";
import { ExifStripWorkspace } from "./ExifStripWorkspace";
import { PdfTableWorkspace } from "./PdfTableWorkspace";
import { PdfSearchableWorkspace } from "./PdfSearchableWorkspace";
import { SubtitleTranslateWorkspace } from "./SubtitleTranslateWorkspace";
import { LoudnormWorkspace } from "./LoudnormWorkspace";
import { ToolLoginGate } from "./ToolLoginGate";
import { Sparkles } from "lucide-react";

export function CategoryStudio({ category }: { category: ToolCategory }) {
  const list = TOOLS.filter((t) => t.category === category);
  const [selected, setSelected] = useState(list[0]?.id ?? "");
  const tool = list.find((t) => t.id === selected) ?? list[0];

  return (
    <div>
      <div className="mb-6 flex flex-wrap gap-2">
        {list.map((t) => (
          <button
            key={t.id}
            onClick={() => setSelected(t.id)}
            className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold transition ${
              t.id === selected
                ? "bg-[#0284C7] text-white shadow-md shadow-[#0284C7]/20"
                : "border-2 border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0284C7] hover:text-[#0284C7]"
            }`}
          >
            <span>{t.name}</span>
            {t.isAi && (
              <span className="rounded-full bg-violet-100 px-1.5 py-0.2 text-[9px] font-black text-violet-700">
                AI
              </span>
            )}
            {t.requiresPro && (
              <span className="badge-pro rounded-full px-1.5 py-0.2 text-[9px] font-black">
                PRO
              </span>
            )}
            {t.comingSoon && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[9px] font-black text-amber-700">
                即將推出
              </span>
            )}
          </button>
        ))}
      </div>

      {tool && (
        <div>
          <div className="mb-6 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xl font-black text-[#0F172A]">
                <Sparkles className="h-5 w-5 text-[#0284C7]" />
                {tool.name}
              </h2>
              {tool.isAi && (
                <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-black tracking-wider text-violet-700">
                  AI
                </span>
              )}
              {tool.requiresPro && (
                <span className="badge-pro rounded-full px-3 py-1 text-xs font-black tracking-wider">
                  PRO 旗艦功能
                </span>
              )}
              {tool.comingSoon && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-black tracking-wider text-amber-700">
                  即將推出
                </span>
              )}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#334155] font-medium">
              {tool.description}
            </p>
          </div>

          {/* 登入門檻：分類頁內嵌的工作室也要登入才能使用；工具列表本身保持公開 */}
          <ToolLoginGate toolName={tool.name}>
            {/* 客製化工作區：每個工具用真正適合它的介面，不要一套模板套全部。
                浮水印四個工具在通用模板裡會缺選取/定位流程（去浮水印沒有地方圈範圍、
                影片浮水印的位置與大小設定會被忽略），所以一律走專屬工作區。 */}
            {/* 圖片批次 1 五個工具（擴圖／證件照／QR／取色／加字）、影片批次 2
                四個工具（裁切／倒放／字幕燒錄／封面）、音訊批次 3 四個工具
                （逐字稿／降噪／變聲／波形圖）與文件批次 4 三個工具
                （PDF 加頁碼／Markdown 轉換／AI 文案）與 AI 圖片批次 5
                三個工具（物件移除／老照片上色／風格轉換）、影片批次 6
                三個工具（綠幕去背／畫面穩定／抽幀打包）、隱私批次 7
                三個工具（人臉馬賽克／相似照片／去 EXIF）與 PDF 批次 8
                兩個工具（表格擷取／掃描變可搜尋）與批次 9 兩個工具
                （字幕檔翻譯／響度正規化）沒有通用引擎實作，
                必須直連客製化工作區，否則在分類頁會落到通用模板壞掉。 */}
            {tool.id === "img-repair" ? (
              <RepairWorkspace key={tool.id} />
            ) : tool.id === "vid-subtitles" ? (
              <SubtitleWorkspace key={tool.id} />
            ) : tool.id === "img-watermark" ? (
              <WatermarkWorkspace key={tool.id} />
            ) : tool.id === "img-watermark-remove" ? (
              <WatermarkRemoveWorkspace key={tool.id} />
            ) : tool.id === "vid-watermark" ? (
              <VideoWatermarkWorkspace key={tool.id} />
            ) : tool.id === "vid-watermark-remove" ? (
              <VideoWatermarkRemoveWorkspace key={tool.id} />
            ) : tool.id === "img-outpaint" ? (
              <OutpaintWorkspace key={tool.id} />
            ) : tool.id === "img-id-photo" ? (
              <IdPhotoWorkspace key={tool.id} />
            ) : tool.id === "img-qr" ? (
              <QrWorkspace key={tool.id} />
            ) : tool.id === "img-palette" ? (
              <PaletteWorkspace key={tool.id} />
            ) : tool.id === "img-text" ? (
              <TextOnImageWorkspace key={tool.id} />
            ) : tool.id === "vid-crop" ? (
              <VideoCropWorkspace key={tool.id} />
            ) : tool.id === "vid-reverse" ? (
              <VideoReverseWorkspace key={tool.id} />
            ) : tool.id === "vid-subtitle-burn" ? (
              <SubtitleBurnWorkspace key={tool.id} />
            ) : tool.id === "vid-thumbnail" ? (
              <VideoThumbnailWorkspace key={tool.id} />
            ) : tool.id === "aud-transcript" ? (
              <TranscriptWorkspace key={tool.id} />
            ) : tool.id === "aud-denoise" ? (
              <DenoiseWorkspace key={tool.id} />
            ) : tool.id === "aud-voice" ? (
              <VoiceWorkspace key={tool.id} />
            ) : tool.id === "aud-waveform" ? (
              <WaveformWorkspace key={tool.id} />
            ) : tool.id === "pdf-pagenum" ? (
              <PdfPageNumWorkspace key={tool.id} />
            ) : tool.id === "doc-markdown" ? (
              <MarkdownWorkspace key={tool.id} />
            ) : tool.id === "doc-ai-copy" ? (
              <AiCopywriteWorkspace key={tool.id} />
            ) : tool.id === "img-object-remove" ? (
              <ObjectRemoveWorkspace key={tool.id} />
            ) : tool.id === "img-colorize" ? (
              <ColorizeWorkspace key={tool.id} />
            ) : tool.id === "img-style" ? (
              <StyleWorkspace key={tool.id} />
            ) : tool.id === "vid-chromakey" ? (
              <ChromaKeyWorkspace key={tool.id} />
            ) : tool.id === "vid-stabilize" ? (
              <StabilizeWorkspace key={tool.id} />
            ) : tool.id === "vid-frames" ? (
              <FramesWorkspace key={tool.id} />
            ) : tool.id === "img-face-blur" ? (
              <FaceBlurWorkspace key={tool.id} />
            ) : tool.id === "img-similar" ? (
              <SimilarPhotosWorkspace key={tool.id} />
            ) : tool.id === "img-exif-strip" ? (
              <ExifStripWorkspace key={tool.id} />
            ) : tool.id === "pdf-table" ? (
              <PdfTableWorkspace key={tool.id} />
            ) : tool.id === "pdf-searchable" ? (
              <PdfSearchableWorkspace key={tool.id} />
            ) : tool.id === "vid-subtitle-translate" ? (
              <SubtitleTranslateWorkspace key={tool.id} />
            ) : tool.id === "aud-loudnorm" ? (
              <LoudnormWorkspace key={tool.id} />
            ) : (
              <ToolWorkspace key={tool.id} toolId={tool.id} />
            )}
          </ToolLoginGate>
        </div>
      )}
    </div>
  );
}
