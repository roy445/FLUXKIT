// 字幕檔解析（SRT / WebVTT → SubtitleSegment[]）：字幕燒錄工具用。
// 純函式、DOM-free，可在 Node 下單元測試。解析失敗一律丟白話錯誤，
// 工作區在扣點前就擋下——格式不對的字幕檔不會被扣點。
import type { SubtitleSegment } from "./subtitles";

export type SubtitleFileFormat = "srt" | "vtt";

export interface ParsedSubtitleFile {
  format: SubtitleFileFormat;
  segments: SubtitleSegment[];
}

const SRT_TIME = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/;
const VTT_TIME = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\.(\d{1,3})$/;

function parseSrtTime(raw: string): number | null {
  const m = SRT_TIME.exec(raw.trim());
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000;
}

function parseVttTime(raw: string): number | null {
  const m = VTT_TIME.exec(raw.trim());
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000;
}

/** 去掉字幕文字裡的格式標籤（<i>、<font color=...>、{\an8} 等），燒錄只呈現純文字。 */
export function stripSubtitleTags(text: string): string {
  return text
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function parseBlocks(text: string, format: SubtitleFileFormat): SubtitleSegment[] {
  const parseTime = format === "srt" ? parseSrtTime : parseVttTime;
  const segments: SubtitleSegment[] = [];
  // 以空行切區塊；每塊找含 "-->" 的時間軸行，其後所有行都是字幕文字。
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).map((l) => l.trimEnd());
    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx < 0) continue;
    const [startRaw, endPart] = lines[timeIdx].split("-->");
    // VTT 時間軸行後面可能接 cue 設定（align:start position:0% 等），只取第一個 token。
    const endRaw = (endPart ?? "").trim().split(/\s+/)[0] ?? "";
    const start = parseTime(startRaw ?? "");
    const end = parseTime(endRaw);
    if (start === null || end === null || end <= start) continue;
    const body = stripSubtitleTags(lines.slice(timeIdx + 1).join("\n"));
    if (!body) continue;
    segments.push({ start, end, text: body });
  }
  return segments.sort((a, b) => a.start - b.start);
}

/**
 * 解析使用者上傳的字幕檔。依內容判斷格式（WEBVTT 開頭 = VTT，否則 SRT），
 * 副檔名只作輔助。解析不出任何一條字幕時丟白話錯誤（不扣點）。
 */
export function parseSubtitleFile(text: string, fileName = ""): ParsedSubtitleFile {
  const clean = text.replace(/^﻿/, "");
  if (!clean.trim()) {
    throw new Error("這個字幕檔是空的，請換一個有內容的 .srt 或 .vtt 字幕檔，沒有扣點");
  }
  const looksVtt = /^\s*WEBVTT/.test(clean) || fileName.toLowerCase().endsWith(".vtt");
  const format: SubtitleFileFormat = looksVtt ? "vtt" : "srt";
  let segments = parseBlocks(clean, format);
  // 副檔名騙人時（.srt 其實是 VTT 或反過來）再用另一種格式試一次。
  if (segments.length === 0) {
    const other: SubtitleFileFormat = format === "srt" ? "vtt" : "srt";
    const retry = parseBlocks(clean, other);
    if (retry.length > 0) return { format: other, segments: retry };
  }
  if (segments.length === 0) {
    throw new Error(
      "讀不懂這個字幕檔：請確認它是標準的 .srt 或 .vtt 字幕檔（每條字幕要有時間軸，例如 00:00:01,000 --> 00:00:03,000），沒有扣點",
    );
  }
  return { format, segments };
}
