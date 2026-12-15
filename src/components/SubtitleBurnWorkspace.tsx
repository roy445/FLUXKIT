// 字幕燒錄工作區（專用）：上傳影片 + 自己的 .srt / .vtt 字幕檔 →
// 先在本機解析字幕（格式不對直接擋下、不扣點）→ 選大小/位置/顏色 →
// 燒錄進畫面成功才扣點。支援中文，全部瀏覽器端處理，不使用 AI。
"use client";
import { useEffect, useState } from "react";
import { Captions, FileText } from "lucide-react";
import { getTool } from "@/lib/tools";
import { parseSubtitleFile } from "@/lib/subtitle-file";
import type { SubtitleSegment, SubtitlePosition, SubtitleSizeKey } from "@/lib/subtitles";
import { burnSubtitleFile } from "@/lib/engine/video-tools";
import {
  useToolPricing,
  useChargedRunner,
  UploadBox,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  labelCls,
} from "./image-tool-shared";
import { loadVideoMeta, formatDuration, VideoMetaLine, VideoResultPanel, type VideoMeta } from "./video-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("vid-subtitle-burn")!;

const COLOURS = [
  { value: "#FFFFFF", label: "白色" },
  { value: "#FFD400", label: "黃色" },
  { value: "#00E5FF", label: "青色" },
  { value: "#FF6EC7", label: "粉色" },
];

export function SubtitleBurnWorkspace() {
  const pricing = useToolPricing("subtitleBurn", 25);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "vid-subtitle-burn" && runnerJob.status === "running";

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [subName, setSubName] = useState("");
  const [segments, setSegments] = useState<SubtitleSegment[]>([]);
  const [size, setSize] = useState<SubtitleSizeKey>("medium");
  const [position, setPosition] = useState<SubtitlePosition>("bottom");
  const [colour, setColour] = useState("#FFFFFF");
  const [error, setError] = useState("");
  const [out, setOut] = useState<OutFile | null>(null);
  const [burnNote, setBurnNote] = useState("");

  useEffect(() => () => { if (meta) URL.revokeObjectURL(meta.url); }, [meta]);

  async function onVideo(f: File) {
    setError("");
    setOut(null);
    try {
      const m = await loadVideoMeta(f);
      setFile(f);
      setMeta(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "影片讀取失敗");
    }
  }

  async function onSubtitle(f: File) {
    setError("");
    setOut(null);
    try {
      const text = await f.text();
      const parsed = parseSubtitleFile(text, f.name);
      setSubName(f.name);
      setSegments(parsed.segments);
    } catch (e) {
      setSubName("");
      setSegments([]);
      setError(e instanceof Error ? e.message : "字幕檔讀取失敗，沒有扣點");
    }
  }

  function onRun() {
    if (!file || !meta || segments.length === 0) return;
    setError("");
    setOut(null);
    setBurnNote("");
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: [file.name, subName],
      inputSize: file.size,
      params: { cueCount: segments.length, subtitleSize: size, subtitlePosition: position, subtitleColour: colour },
      render: async (report) => {
        const { out: result, burnInUsed } = await burnSubtitleFile(file, segments, { size, position, colour }, report);
        return { outs: [result], data: burnInUsed ? "burned" : "soft" };
      },
      onDone: (result) => {
        setOut(result.outs[0]);
        setBurnNote(
          result.data === "burned"
            ? "字幕已燒進畫面，任何播放器都看得到。"
            : "燒錄沒有成功，這次改成可開關的軟字幕軌（播放器要開啟字幕才看得到），不是燒進畫面的版本。",
        );
      },
      onError: setError,
    });
  }

  const lastCueEnd = segments.length ? segments[segments.length - 1].end : 0;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <Captions className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">字幕燒錄</h2>
          <p className="text-sm text-[#475569]">
            把你自己的 .srt 或 .vtt 字幕燒進影片畫面，支援中文。全部在你的瀏覽器處理，不使用 AI。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="字幕燒錄" /> : null}
      <ErrorBox message={error} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <span className={labelCls}>1. 影片</span>
          <div className="mt-2">
            {file && meta ? (
              <div className="rounded-3xl border-2 border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <VideoMetaLine file={file} meta={meta} />
                <button type="button" onClick={() => { setFile(null); setMeta(null); setOut(null); }} className="mt-2 min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
                  換一支影片
                </button>
              </div>
            ) : (
              <UploadBox label="上傳影片" hint="MP4、MOV、WebM" accept="video/*" onFile={onVideo} />
            )}
          </div>
        </div>
        <div>
          <span className={labelCls}>2. 字幕檔</span>
          <div className="mt-2">
            {segments.length > 0 ? (
              <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-4">
                <p className="flex items-center gap-2 text-sm font-black text-emerald-700">
                  <FileText className="h-5 w-5" /> {subName}
                </p>
                <p className="mt-1 text-xs font-medium text-[#475569]">
                  共 {segments.length} 條字幕，最後一條到 {formatDuration(lastCueEnd)}。
                </p>
                <ul className="mt-2 space-y-1 text-xs text-[#334155]">
                  {segments.slice(0, 3).map((s, i) => (
                    <li key={i} className="truncate">・{s.text.replace(/\n/g, " ")}</li>
                  ))}
                </ul>
                <button type="button" onClick={() => { setSubName(""); setSegments([]); setOut(null); }} className="mt-2 min-h-11 rounded-full border-2 border-[#E2E8F0] bg-white px-4 text-sm font-bold text-[#334155] hover:border-[#0284C7]">
                  換一個字幕檔
                </button>
              </div>
            ) : (
              <UploadBox label="上傳字幕檔" hint=".srt 或 .vtt，格式不對不會扣點" accept=".srt,.vtt,text/plain" onFile={onSubtitle} />
            )}
          </div>
        </div>
      </div>

      {meta ? (
        <video src={meta.url} controls playsInline className="mx-auto block max-h-[360px] w-auto max-w-full rounded-3xl border-2 border-[#E2E8F0] bg-black" />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <span className={labelCls}>字幕大小</span>
          <div className="mt-2">
            <ChipGroup
              options={[{ value: "small", label: "小" }, { value: "medium", label: "中" }, { value: "large", label: "大" }]}
              value={size}
              onChange={(v) => setSize(v as SubtitleSizeKey)}
            />
          </div>
        </div>
        <div>
          <span className={labelCls}>字幕位置</span>
          <div className="mt-2">
            <ChipGroup
              options={[{ value: "bottom", label: "底部" }, { value: "top", label: "頂部" }]}
              value={position}
              onChange={(v) => setPosition(v as SubtitlePosition)}
            />
          </div>
        </div>
        <div>
          <span className={labelCls}>字幕顏色</span>
          <div className="mt-2">
            <ChipGroup options={COLOURS} value={colour} onChange={setColour} />
          </div>
        </div>
      </div>

      <PriceLine pricing={pricing} unit="支影片" />
      <RunButton running={running} disabled={!file || segments.length === 0} onClick={onRun}>
        {running ? "燒錄中…" : `開始燒錄（${pricing.cost} 點）`}
      </RunButton>

      {out ? <VideoResultPanel title="字幕燒錄完成" out={out} note={burnNote} /> : null}
    </div>
  );
}
