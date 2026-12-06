"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { useJobRunner } from "@/components/JobRunner";

interface RecentJob {
  id: string;
  toolId: string;
  toolName: string;
  category: string;
  status: string;
  progress: number;
  creditsCharged: number;
  createdAt: string;
}

const STATUS_LABEL: Record<string, string> = {
  queued: "排隊中",
  processing: "處理中",
  completed: "已完成",
  failed: "失敗",
  cancelled: "已取消",
};

function formatTaipei(iso: string) {
  return new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
}

function StatusIcon({ status, className }: { status: string; className?: string }) {
  if (status === "completed") return <CheckCircle2 className={className ?? "h-4 w-4 text-emerald-500"} />;
  if (status === "failed") return <XCircle className={className ?? "h-4 w-4 text-red-500"} />;
  return <Loader2 className={className ?? "h-4 w-4 animate-spin text-[#0284C7]"} />;
}

/**
 * 進行中的工作 + 最近工作（總覽頁）。
 * - 進行中：來自 JobRunner 的唯讀快照（換頁也不中斷的那個工作），即時進度。
 * - 最近工作：processing_jobs 表，管理員設定的保留天數內（預設 30 天）。
 * - 管理員關閉 feature_jobs_list 時整個區塊不顯示。
 * - 點任一列回到該工具頁面（/tools/{category}/{toolId}）。
 */
export default function JobsList() {
  const { jobs: liveJobs } = useJobRunner();
  const [recent, setRecent] = useState<RecentJob[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [retentionDays, setRetentionDays] = useState(30);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch("/api/jobs")
      .then((r) => r.json())
      .then((d) => {
        if (d.jobsList) {
          setEnabled(d.jobsList.enabled !== false);
          setRetentionDays(Number(d.jobsList.retentionDays) || 30);
        }
        setRecent(Array.isArray(d.jobs) ? d.jobs : []);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  if (loaded && !enabled) return null;

  const cutoff = Date.now() - retentionDays * 24 * 3600 * 1000;
  const shown = recent
    .filter((j) => new Date(j.createdAt).getTime() >= cutoff)
    .slice(0, 10);
  const running = liveJobs.filter((j) => j.status === "running");

  return (
    <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
      <h3 className="font-bold">我的工作</h3>
      <div className="mt-3 space-y-2">
        {running.map((j) => (
          <Link
            key={j.key}
            href={j.returnUrl}
            className="block rounded-lg bg-[#EFF6FF] px-3 py-2 text-sm transition hover:bg-[#DBEAFE]"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 font-bold">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0284C7]" />
                <span className="truncate">{j.toolName}</span>
              </span>
              <span className="shrink-0 font-black text-[#0284C7]">{j.progress}%</span>
            </span>
            <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[#DBEAFE]">
              <span
                className="block h-full rounded-full bg-gradient-to-r from-[#0284C7] to-[#00D2FF]"
                style={{ width: `${Math.max(5, j.progress)}%` }}
              />
            </span>
            <span className="mt-1 block truncate text-xs text-[#64748B]">{j.msg || "處理中…"}</span>
          </Link>
        ))}
        {shown.map((j) => (
          <Link
            key={j.id}
            href={`/tools/${j.category}/${j.toolId}`}
            className="flex items-center justify-between gap-2 rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm transition hover:bg-[#FFECB3]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <StatusIcon status={j.status} />
              <span className="truncate font-bold">{j.toolName}</span>
              <span className="hidden shrink-0 text-xs text-[#64748B] sm:inline">
                {formatTaipei(j.createdAt)}
              </span>
            </span>
            <span
              className={
                j.status === "completed"
                  ? "shrink-0 text-emerald-500"
                  : j.status === "failed"
                    ? "shrink-0 text-red-500"
                    : "shrink-0 text-amber-500"
              }
            >
              {STATUS_LABEL[j.status] ?? j.status}
              {j.status === "processing" && j.progress > 0 ? ` ${j.progress}%` : ""}
            </span>
          </Link>
        ))}
        {running.length === 0 && shown.length === 0 && (
          <p className="flex items-center gap-2 text-sm text-[#64748B]">
            <Clock className="h-4 w-4" />
            尚無任務，去<Link href="/tools" className="font-bold text-[#F59E0B] underline">工具中心</Link>開始處理吧。
          </p>
        )}
      </div>
      {shown.length > 0 && (
        <Link href="/dashboard/history" className="mt-3 inline-block text-sm font-bold text-[#F59E0B] underline">
          查看全部歷史紀錄
        </Link>
      )}
    </div>
  );
}
