// 影片工具批次 2（2026-12-15）引擎：畫面裁切、倒放、字幕燒錄。
// 全部 FFmpeg.wasm 瀏覽器端處理，不使用 AI；失敗丟白話錯誤，
// 工作區 render-before-charge，失敗不扣點。
import type { OutFile, ProgressFn } from "./image";
import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
import { burnSubtitles } from "./subtitles";
import type { SubtitleSegment, SubtitlePosition, SubtitleSizeKey } from "@/lib/subtitles";
import {
  assertReverseAllowed,
  clampCropRect,
  planReverseChunks,
  reverseChunkSeconds,
  type CropRect,
} from "@/lib/video-tools";

function baseName(name: string) {
  return name.replace(/\.[^.]+$/, "");
}

function inputName(file: File) {
  return "input" + (file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : ".mp4");
}

/** 影片畫面裁切：依工作區框出的矩形（來源像素）裁切，輸出 MP4。 */
export async function cropVideo(
  file: File,
  rect: CropRect,
  srcW: number,
  srcH: number,
  onProgress: ProgressFn,
): Promise<OutFile> {
  const r = clampCropRect(rect, srcW, srcH);
  const ff = await getFFmpeg(onProgress);
  const input = inputName(file);
  const outName = "cropped.mp4";
  try {
    onProgress(5, "準備中…");
    await ff.writeFile(input, await fetchFile(file));
    onProgress(15, "裁切中…");
    const exit = await ff.exec([
      "-i", input,
      "-vf", `crop=${r.w}:${r.h}:${r.x}:${r.y}`,
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-c:a", "aac", "-b:a", "128k",
      outName,
    ]);
    if (exit !== 0) throw new Error("裁切失敗，請確認這支影片可以正常播放，或換一支 MP4、MOV、WebM 影片再試。沒有扣點。");
    const data = await ff.readFile(outName);
    onProgress(100, "完成");
    return { name: `${baseName(file.name)}_cropped_${r.w}x${r.h}.mp4`, blob: new Blob([data as BlobPart], { type: "video/mp4" }) };
  } finally {
    await ff.deleteFile(input).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}

export interface ReverseMeta {
  duration: number;
  width: number;
  height: number;
}

/**
 * 影片倒放：分段倒放再依段序反轉接回（等於全片倒放），記憶體只跟
 * 單段長度有關，不會整片影格塞爆瀏覽器。音訊整軌 areverse。
 * 沒有音軌的影片先試含音訊、失敗自動改純畫面重跑。
 */
export async function reverseVideo(
  file: File,
  meta: ReverseMeta,
  onProgress: ProgressFn,
): Promise<OutFile> {
  assertReverseAllowed(meta.duration);
  const chunkSec = reverseChunkSeconds(meta.width, meta.height);
  const chunks = planReverseChunks(meta.duration, chunkSec);
  const ff = await getFFmpeg(onProgress);
  const input = inputName(file);
  const outName = "reversed.mp4";

  const videoParts = chunks.map(
    (c, i) =>
      `[0:v]trim=start=${c.start.toFixed(3)}:end=${c.end.toFixed(3)},setpts=PTS-STARTPTS,reverse,setpts=PTS-STARTPTS[v${i}]`,
  );
  const concatInputs = chunks.map((_, i) => `[v${chunks.length - 1 - i}]`).join("");
  const videoGraph = `${videoParts.join(";")};${concatInputs}concat=n=${chunks.length}:v=1:a=0,format=yuv420p[vout]`;

  try {
    onProgress(5, "準備中…");
    await ff.writeFile(input, await fetchFile(file));
    onProgress(15, "倒放處理中…");
    let exit = await ff.exec([
      "-i", input,
      "-filter_complex", `${videoGraph};[0:a]areverse[aout]`,
      "-map", "[vout]", "-map", "[aout]",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-c:a", "aac", "-b:a", "128k",
      outName,
    ]);
    if (exit !== 0) {
      // 可能是沒有音軌：改純畫面再跑一次（有音軌但其他原因失敗時也會走到這裡，
      // 第二次仍失敗才報錯，絕不輸出沒倒放的原片假裝成功）。
      onProgress(50, "倒放處理中…");
      exit = await ff.exec([
        "-i", input,
        "-filter_complex", videoGraph,
        "-map", "[vout]",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-an",
        outName,
      ]);
    }
    if (exit !== 0) throw new Error("倒放失敗，請確認這支影片可以正常播放，或換一支 MP4、MOV、WebM 影片再試。沒有扣點。");
    const data = await ff.readFile(outName);
    onProgress(100, "完成");
    return { name: `${baseName(file.name)}_reversed.mp4`, blob: new Blob([data as BlobPart], { type: "video/mp4" }) };
  } finally {
    await ff.deleteFile(input).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}

export interface SubtitleBurnStyle {
  size: SubtitleSizeKey;
  position: SubtitlePosition;
  colour: string;
}

/**
 * 字幕燒錄：把使用者自己的 SRT/VTT（已解析成 segments）燒進畫面，
 * 沿用 vid-subtitles 已驗證的 ASS + 中文字體路徑。燒錄若失敗會退回
 * 軟字幕軌，burnInUsed 如實回報，工作區必須明講、不假裝燒錄成功。
 */
export async function burnSubtitleFile(
  file: File,
  segments: SubtitleSegment[],
  style: SubtitleBurnStyle,
  onProgress: ProgressFn,
): Promise<{ out: OutFile; burnInUsed: boolean }> {
  if (!segments.length) throw new Error("沒有字幕可燒錄，請先上傳有效的 .srt 或 .vtt 字幕檔，沒有扣點");
  const result = await burnSubtitles(
    file,
    segments,
    {
      subtitleSize: style.size,
      subtitlePosition: style.position,
      subtitleColour: style.colour,
      burnIn: true,
      language: "zho",
    },
    onProgress,
  );
  return { out: result.outs[0], burnInUsed: result.burnInUsed };
}
