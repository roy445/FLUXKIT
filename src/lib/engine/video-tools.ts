// 影片工具批次 2（2026-12-15）引擎：畫面裁切、倒放、字幕燒錄。
// 全部 FFmpeg.wasm 瀏覽器端處理，不使用 AI；失敗丟白話錯誤，
// 工作區 render-before-charge，失敗不扣點。
import type { OutFile, ProgressFn } from "./image";
import { getFFmpeg, fetchFile } from "./ffmpeg-loader";
import { burnSubtitles } from "./subtitles";
import type { SubtitleSegment, SubtitlePosition, SubtitleSizeKey } from "@/lib/subtitles";
import JSZip from "jszip";
import {
  assertFramesAllowed,
  assertReverseAllowed,
  buildChromakeyFilter,
  buildDeshakeFilter,
  buildFrameSelectFilter,
  chromakeyColourSource,
  clampCropRect,
  evenDown,
  planFrames,
  planReverseChunks,
  reverseChunkSeconds,
  type ChromakeyOptions,
  type CropRect,
  type FrameMode,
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

// ================= 影片工具批次 6（2026-12-15） =================

export interface ChromakeyRunOptions extends Omit<ChromakeyOptions, "width" | "height"> {
  width: number;
  height: number;
  /** background.type === "image" 時的背景圖檔 */
  backgroundImage?: File;
}

/**
 * 影片綠幕去背：chromakey 濾鏡去掉指定顏色、換上純色或上傳圖片背景。
 * 傳統演算法（非 AI）：背景越均勻、光線越平效果越好，邊緣可能有色邊。
 * 音訊以 0:a? 保留（沒有音軌也不會失敗）。
 */
export async function chromakeyVideo(
  file: File,
  opts: ChromakeyRunOptions,
  onProgress: ProgressFn,
): Promise<OutFile> {
  const w = evenDown(opts.width);
  const h = evenDown(opts.height);
  const filter = buildChromakeyFilter({ ...opts, width: w, height: h });
  if (opts.background.type === "image" && !opts.backgroundImage) {
    throw new Error("還沒有選背景圖片，請先上傳一張背景圖再開始，沒有扣點。");
  }
  const ff = await getFFmpeg(onProgress);
  const input = inputName(file);
  const bgName = opts.backgroundImage
    ? "bg" + (opts.backgroundImage.name.includes(".") ? opts.backgroundImage.name.slice(opts.backgroundImage.name.lastIndexOf(".")) : ".png")
    : null;
  const outName = "chromakey.mp4";
  try {
    onProgress(5, "準備中…");
    await ff.writeFile(input, await fetchFile(file));
    const args: string[] = ["-i", input];
    if (opts.background.type === "image" && opts.backgroundImage && bgName) {
      await ff.writeFile(bgName, await fetchFile(opts.backgroundImage));
      args.push("-loop", "1", "-i", bgName);
    } else if (opts.background.type === "colour") {
      args.push("-f", "lavfi", "-i", chromakeyColourSource(opts.background.colour, w, h));
    }
    onProgress(15, "去背處理中…");
    const exit = await ff.exec([
      ...args,
      "-filter_complex", filter,
      "-map", "[vout]", "-map", "0:a?",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-c:a", "aac", "-b:a", "128k",
      outName,
    ]);
    if (exit !== 0) throw new Error("去背失敗，請確認這支影片可以正常播放，或換一支 MP4、MOV、WebM 影片再試。沒有扣點。");
    const data = await ff.readFile(outName);
    onProgress(100, "完成");
    return { name: `${baseName(file.name)}_chromakey.mp4`, blob: new Blob([data as BlobPart], { type: "video/mp4" }) };
  } finally {
    await ff.deleteFile(input).catch(() => {});
    if (bgName) await ff.deleteFile(bgName).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}

/**
 * 影片畫面穩定：deshake 濾鏡修正小幅晃動，之後裁掉一圈邊緣再放大回
 * 原尺寸藏住移動露出的邊。傳統演算法（非 AI）：大幅移動、快速搖鏡
 * 修不回來。音訊以 0:a? 保留。
 */
export async function stabilizeVideo(
  file: File,
  strength: string,
  width: number,
  height: number,
  onProgress: ProgressFn,
): Promise<OutFile> {
  const filter = buildDeshakeFilter(strength, width, height);
  const ff = await getFFmpeg(onProgress);
  const input = inputName(file);
  const outName = "stabilized.mp4";
  try {
    onProgress(5, "準備中…");
    await ff.writeFile(input, await fetchFile(file));
    onProgress(15, "穩定處理中…");
    const exit = await ff.exec([
      "-i", input,
      "-vf", filter,
      "-map", "0:v", "-map", "0:a?",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-c:a", "aac", "-b:a", "128k",
      outName,
    ]);
    if (exit !== 0) throw new Error("畫面穩定失敗，請確認這支影片可以正常播放，或換一支 MP4、MOV、WebM 影片再試。沒有扣點。");
    const data = await ff.readFile(outName);
    onProgress(100, "完成");
    return { name: `${baseName(file.name)}_stabilized.mp4`, blob: new Blob([data as BlobPart], { type: "video/mp4" }) };
  } finally {
    await ff.deleteFile(input).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}

export interface ExtractedFrames {
  zip: OutFile;
  /** 抽出的 JPG（工作區做縮圖預覽；與 ZIP 內容同一批檔案） */
  frames: { name: string; blob: Blob }[];
}

/**
 * 影片抽幀打包：依間隔或總數均勻抽 JPG，打包成 ZIP。
 * 超過 300 張上限在跑 FFmpeg 前就擋下（不建立任務、不扣點）；
 * 實際抽出 0 張也丟白話錯誤，絕不輸出空 ZIP 假裝成功。
 */
export async function extractFrames(
  file: File,
  duration: number,
  mode: FrameMode,
  value: number,
  onProgress: ProgressFn,
): Promise<ExtractedFrames> {
  const plan = planFrames(duration, mode, value);
  assertFramesAllowed(plan);
  const ff = await getFFmpeg(onProgress);
  const input = inputName(file);
  const written: string[] = [];
  try {
    onProgress(5, "準備中…");
    // 先清掉上次可能殘留的影格，避免 listDir 把舊檔案算進這次張數。
    try {
      const stale = await ff.listDir(".");
      for (const e of stale as { isDir: boolean; name: string }[]) {
        if (!e.isDir && /^frame_\d{4}\.jpg$/.test(e.name)) await ff.deleteFile(e.name).catch(() => {});
      }
    } catch { /* 沒有殘留就繼續 */ }
    await ff.writeFile(input, await fetchFile(file));
    onProgress(15, "抽幀中…");
    const exit = await ff.exec([
      "-i", input,
      "-vf", buildFrameSelectFilter(plan.intervalSeconds),
      "-vsync", "vfr",
      "-q:v", "3",
      "frame_%04d.jpg",
    ]);
    if (exit !== 0) throw new Error("抽幀失敗，請確認這支影片可以正常播放，或換一支 MP4、MOV、WebM 影片再試。沒有扣點。");
    const entries = await ff.listDir(".");
    const names = entries
      .filter((e: { isDir: boolean; name: string }) => !e.isDir && /^frame_\d{4}\.jpg$/.test(e.name))
      .map((e: { name: string }) => e.name)
      .sort();
    if (!names.length) throw new Error("沒有抽到任何畫面，請換一支影片或把間隔改小再試。沒有扣點。");
    if (names.length > plan.count + 1) {
      // 實際張數明顯超過計畫代表計畫失準；寧可報錯也不超上限硬出。
      throw new Error("抽幀張數異常，請把間隔拉大或張數改小再試。沒有扣點。");
    }
    onProgress(80, "打包 ZIP 中…");
    const zip = new JSZip();
    const frames: { name: string; blob: Blob }[] = [];
    for (const name of names) {
      const data = (await ff.readFile(name)) as Uint8Array;
      written.push(name);
      const blob = new Blob([data as BlobPart], { type: "image/jpeg" });
      frames.push({ name, blob });
      zip.file(name, data);
    }
    const zipBlob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    onProgress(100, "完成");
    return {
      zip: { name: `${baseName(file.name)}_frames_${frames.length}.zip`, blob: zipBlob },
      frames,
    };
  } finally {
    await ff.deleteFile(input).catch(() => {});
    for (const name of written) await ff.deleteFile(name).catch(() => {});
    // 失敗路徑可能留下已寫出的影格，一併清掉避免污染下一次任務的 listDir。
    try {
      const entries = await ff.listDir(".");
      for (const e of entries as { isDir: boolean; name: string }[]) {
        if (!e.isDir && /^frame_\d{4}\.jpg$/.test(e.name)) await ff.deleteFile(e.name).catch(() => {});
      }
    } catch { /* 清理失敗不影響結果 */ }
  }
}
