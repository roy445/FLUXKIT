// 背景工作執行器：工作在 layout 層的 provider 裡跑，換頁也不會中斷。
//
// 為什麼需要：以前工作邏輯住在工具頁元件裡，一離開頁面元件就卸載，
// 進行中的工作跟著消失。現在執行權交給 provider（掛在 layout，
// 客戶端換頁時不會卸載），工作區只負責訂閱顯示。
//
// 誠實限制：整頁重新整理（reload）仍會結束工作——FFmpeg.wasm、
// Whisper 模型、檔案物件都活在這個頁面裡，重新整理就沒了。
// 只有「站內換頁」是背景執行。
"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, CheckCircle2, XCircle, X, ArrowUpRight, Minus } from "lucide-react";
import type { OutFile } from "@/lib/engine";
import { createMonotonicProgress } from "@/lib/progress";

export type JobStatus = "running" | "completed" | "failed";

export interface RunningJob {
  key: string;
  toolId: string;
  toolName: string;
  /** 開始工作的頁面路徑，點小工具就回到這裡。 */
  returnUrl: string;
  inputNames: string[];
  status: JobStatus;
  /** 單調遞增的顯示進度（0–100），同一輪絕不倒退。 */
  progress: number;
  msg: string;
  results: OutFile[];
  /** 引擎額外回傳的資料（例如字幕辨識的 segments）。 */
  data?: unknown;
  error?: string;
  startedAt: number;
}

export interface JobResult {
  outs: OutFile[];
  data?: unknown;
}

export interface StartJobOptions {
  toolId: string;
  toolName: string;
  returnUrl: string;
  inputNames: string[];
  /** 執行工作本體；用 report 回報進度（單調保證由 provider 處理）。 */
  execute: (report: (pct: number, msg: string) => void) => Promise<JobResult>;
}

interface JobRunnerValue {
  job: RunningJob | null;
  /**
   * 進行中工作的唯讀快照（目前同一時間只跑一個工作，所以最多一筆；
   * JobsList 用它在總覽頁顯示「進行中」的工作，不直接改 provider 狀態）。
   */
  jobs: RunningJob[];
  /**
   * 開始一個背景工作。同一時間只跑一個工作——FFmpeg 只有一份
   * progress 監聽器，平行跑會互相蓋掉進度。
   * 已有工作進行中時回傳 null，呼叫端要顯示「已有任務進行中」。
   * 回傳的 promise 在工作結束（成功或失敗）時 settled，工作區
   * 可以在上面掛伺服器任務結算（/api/jobs PATCH、扣點）；元件
   * 卸載後 continuation 照樣會跑。
   */
  startJob: (opts: StartJobOptions) => Promise<JobResult> | null;
  /** 清掉已完成／失敗的工作（進行中不能清）。 */
  dismissJob: () => void;
}

const JobRunnerContext = createContext<JobRunnerValue | null>(null);

export function useJobRunner(): JobRunnerValue {
  const ctx = useContext(JobRunnerContext);
  if (!ctx) throw new Error("useJobRunner 必須在 JobRunnerProvider 內使用");
  return ctx;
}

export function JobRunnerProvider({ children }: { children: ReactNode }) {
  const [job, setJob] = useState<RunningJob | null>(null);
  const jobRef = useRef<RunningJob | null>(null);
  jobRef.current = job;

  const dismissJob = useCallback(() => {
    setJob((j) => (j && j.status !== "running" ? null : j));
  }, []);

  const startJob = useCallback((opts: StartJobOptions): Promise<JobResult> | null => {
    if (jobRef.current?.status === "running") return null;
    const key = `${opts.toolId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const base: RunningJob = {
      key,
      toolId: opts.toolId,
      toolName: opts.toolName,
      returnUrl: opts.returnUrl,
      inputNames: opts.inputNames,
      status: "running",
      progress: 0,
      msg: "",
      results: [],
      startedAt: Date.now(),
    };
    setJob(base);
    // 單調回報器：引擎回報倒退（多檔 FFmpeg、合併 fallback）時，
    // 顯示值停在歷來最高點，只更新訊息。
    const reporter = createMonotonicProgress((pct, msg) => {
      setJob((j) => (j && j.key === key ? { ...j, progress: pct, msg } : j));
    });
    const done = opts.execute((pct, msg) => reporter.report(pct, msg));
    return done.then(
      (result) => {
        reporter.complete();
        setJob((j) =>
          j && j.key === key
            ? { ...j, status: "completed", progress: 100, results: result.outs, data: result.data }
            : j,
        );
        return result;
      },
      (err: unknown) => {
        const message = err instanceof Error ? err.message : "處理失敗";
        setJob((j) => (j && j.key === key ? { ...j, status: "failed", error: message } : j));
        throw err;
      },
    );
  }, []);

  const value: JobRunnerValue = { job, jobs: job ? [job] : [], startJob, dismissJob };
  return (
    <JobRunnerContext.Provider value={value}>
      {children}
      <JobMiniWidget />
    </JobRunnerContext.Provider>
  );
}

/**
 * 右下角迷你工作指示器：工作進行中才出現。
 * - 進行中：工具名＋百分比＋目前訊息，點一下回到工作頁面。
 * - 完成／失敗：顯示結果，點一下回去看，X 可關掉。
 * - 已經在工作頁面上時不顯示（使用者已經在看工作了）。
 * - 可以收起來，收起後剩一個小圓按鈕，再點開。
 */
function JobMiniWidget() {
  const { job, dismissJob } = useJobRunner();
  const pathname = usePathname();
  const router = useRouter();
  const [minimized, setMinimized] = useState(false);

  // 新工作開始時，收起狀態歸零。
  useEffect(() => {
    setMinimized(false);
  }, [job?.key]);

  if (!job) return null;
  // 已經在工作頁面：不需要迷你指示器。
  if (pathname === job.returnUrl) return null;

  const goBack = () => router.push(job.returnUrl);

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        aria-label={job.status === "running" ? `工作進行中 ${job.progress}%，點一下展開` : "工作已完成，點一下展開"}
        className="fixed z-[90] flex h-12 w-12 items-center justify-center rounded-full bg-[#0284C7] text-sm font-black text-white shadow-xl transition hover:bg-[#0369A1]"
        style={{
          right: "calc(1rem + env(safe-area-inset-right))",
          bottom: "calc(1rem + env(safe-area-inset-bottom))",
        }}
      >
        {job.status === "running" ? (
          <span className="flex items-center gap-1">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="text-[11px]">{job.progress}%</span>
          </span>
        ) : job.status === "completed" ? (
          <CheckCircle2 className="h-5 w-5" />
        ) : (
          <XCircle className="h-5 w-5" />
        )}
      </button>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="job-mini-widget"
      aria-label={
        job.status === "running"
          ? `${job.toolName} 進行中 ${job.progress}%，點一下回到工作頁面`
          : job.status === "completed"
            ? `${job.toolName} 已完成，點一下查看結果`
            : `${job.toolName} 處理失敗，點一下查看`
      }
      onClick={goBack}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goBack(); }
      }}
      className="fixed z-[90] w-[calc(100vw-2rem)] max-w-[320px] cursor-pointer rounded-2xl border-2 border-[#BAE6FD] bg-white p-3.5 shadow-xl"
      style={{
        right: "calc(1rem + env(safe-area-inset-right))",
        bottom: "calc(1rem + env(safe-area-inset-bottom))",
      }}
    >
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-xs font-black text-[#0F172A]">
            {job.status === "running" ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0284C7]" />
            ) : job.status === "completed" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-red-500" />
            )}
            <span className="truncate">{job.toolName}</span>
            {job.status === "running" && (
              <span className="shrink-0 rounded-full bg-[#0284C7] px-2 py-0.5 text-[11px] font-black text-white">
                {job.progress}%
              </span>
            )}
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
          </span>
          <span className="mt-1 block truncate text-[11px] font-bold text-[#475569]">
            {job.status === "running"
              ? job.msg || "處理中…"
              : job.status === "completed"
                ? `處理完成，共 ${job.results.length} 個檔案，點一下查看結果`
                : `處理失敗：${job.error ?? "未知錯誤"}，點一下查看`}
          </span>
          {job.status === "running" && (
            <span className="mt-2 block h-2 overflow-hidden rounded-full bg-[#E2E8F0]">
              <span
                className="block h-full rounded-full bg-gradient-to-r from-[#0284C7] to-[#00D2FF] transition-all duration-300"
                style={{ width: `${Math.max(5, job.progress)}%` }}
              />
            </span>
          )}
        </div>
        <span className="flex shrink-0 flex-col gap-1">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setMinimized(true); }}
            aria-label="收起工作指示器"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9]"
          >
            <Minus className="h-4 w-4" />
          </button>
          {job.status !== "running" && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); dismissJob(); }}
              aria-label="關掉工作指示器"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
