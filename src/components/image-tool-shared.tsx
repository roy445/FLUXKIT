// 圖片工具批次 1（2026-12-15）五個客製化工作區的共用底層：
// 價格顯示（公開設定 API + 程式預設備援）、會員定價、
// 「先在本機渲染成功、才建立伺服器任務扣點」的收費流程、
// 以及上傳框／錯誤框等小元件。每個工具的介面與流程各自客製，
// 這裡只放真的共用的部分。
"use client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { UploadCloud, AlertTriangle, Loader2, Download, CheckCircle2 } from "lucide-react";
import { useJobRunner, type JobResult } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";
import { downloadBlob } from "@/lib/download";
import type { OutFile } from "@/lib/engine";

export interface Me {
  balance: number;
  canProMode: boolean;
  maxFileSizeMb: number;
  planSlug: string;
  isBirthdayToday?: boolean;
  birthdayUsesLeft?: number;
}

export interface ToolPricing {
  me: Me | null;
  setMe: React.Dispatch<React.SetStateAction<Me | null>>;
  /** 管理員設定的單價（公開 API 讀不到時用程式預設） */
  price: number;
  /** 套用免費試用與會員定價後、實際會扣的點數（伺服器端為準） */
  cost: number;
  memberNote: string | null;
  /** 管理員關閉此功能 */
  disabled: boolean;
  isFreeTrial: boolean;
}

/**
 * 讀取登入狀態、活動與公開功能設定，算出顯示價格。
 * publicKey 是 /api/features/public 回傳的欄位名（例如 "idPhoto"）。
 */
export function useToolPricing(publicKey: string, defaultPrice: number): ToolPricing {
  const [me, setMe] = useState<Me | null>(null);
  const [isFreeTrial, setIsFreeTrial] = useState(false);
  const [setting, setSetting] = useState<{ enabled: boolean; pricePoints?: number } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMe(d.user))
      .catch(() => {});
    fetch("/api/campaigns")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.state?.isFreeTrial && setIsFreeTrial(true))
      .catch(() => {});
    fetch("/api/features/public")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.[publicKey] && setSetting(d[publicKey]))
      .catch(() => {});
  }, [publicKey]);

  const price = setting?.pricePoints ?? defaultPrice;
  const rawCost = isFreeTrial ? 0 : price;
  const memberPricing = useMemo(
    () =>
      applyMemberPricing({
        planSlug: me?.planSlug ?? "free",
        baseCost: rawCost,
        birthdayToday: me?.isBirthdayToday ?? false,
        birthdayUsesLeft: me?.birthdayUsesLeft ?? 0,
      }),
    [me, rawCost],
  );
  return {
    me,
    setMe,
    price,
    cost: memberPricing.finalCost,
    memberNote: memberPricing.note,
    disabled: setting !== null && !setting.enabled,
    isFreeTrial,
  };
}

export interface ChargedRunArgs {
  toolId: string;
  toolName: string;
  inputNames: string[];
  inputSize: number;
  params: Record<string, unknown>;
  /** 先在本機把結果做完；丟出錯誤 = 還沒扣點、直接顯示錯誤 */
  render: (report: (pct: number, msg: string) => void) => Promise<JobResult>;
  onDone: (result: JobResult) => void;
  onError: (message: string) => void;
}

/**
 * 收費流程（與照片拼貼同一套）：render 先在本機完成 → POST /api/jobs
 * 建立任務並扣點 → 成功才把結果交給工作區顯示 → PATCH completed。
 * render 或 POST 失敗時不扣點（POST 已建立但後續失敗時 PATCH failed 退款）。
 */
export function useChargedRunner(pricing: ToolPricing) {
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();

  const run = useCallback(
    (args: ChargedRunArgs): boolean => {
      if (!pricing.me) {
        args.onError("請先登入帳號再使用這個工具");
        return false;
      }
      if (pricing.disabled) {
        args.onError("這個功能目前暫停開放，請稍後再試");
        return false;
      }
      if (pricing.me.balance < pricing.cost) {
        args.onError(`點數不足：需要 ${pricing.cost} 點，目前餘額 ${pricing.me.balance} 點`);
        return false;
      }
      if (runnerJob?.status === "running") {
        args.onError("已有任務進行中，請等它完成再開始新的工作");
        return false;
      }
      let jid: string | null = null;
      let charged = pricing.cost;
      const promise = startJob({
        toolId: args.toolId,
        toolName: args.toolName,
        returnUrl: window.location.pathname,
        inputNames: args.inputNames,
        execute: async (report) => {
          const result = await args.render(report);
          report(90, "建立任務…");
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              toolId: args.toolId,
              inputNames: args.inputNames,
              inputSize: args.inputSize,
              params: args.params,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗，沒有扣點");
          jid = data.job.id;
          charged = data.creditsCharged ?? pricing.cost;
          report(100, "完成");
          return result;
        },
      });
      if (!promise) {
        args.onError("已有任務進行中，請等它完成再開始新的工作");
        return false;
      }
      promise
        .then((result) => {
          if (jid) {
            fetch("/api/jobs", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                jobId: jid,
                status: "completed",
                outputNames: result.outs.map((o) => o.name),
                outputSize: result.outs.reduce((a, o) => a + o.blob.size, 0),
              }),
            }).catch(() => {});
            pricing.setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
          }
          args.onDone(result);
        })
        .catch(async (e) => {
          const message = e instanceof Error ? e.message : "處理失敗，沒有扣點";
          if (jid) {
            await fetch("/api/jobs", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message }),
            }).catch(() => {});
          }
          args.onError(message);
        });
      return true;
    },
    [pricing, runnerJob, startJob],
  );

  return { runnerJob, dismissJob, run };
}

/** 載入圖片檔案成 HTMLImageElement（含尺寸），失敗丟白話錯誤。 */
export function loadImageFile(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`「${file.name}」無法讀取，請換一張 JPG、PNG 或 WebP 圖片`));
    };
    img.src = url;
  });
}

export function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("圖片編碼失敗，請換一張較小的圖片再試"))),
      mime,
      quality,
    ),
  );
}

export function UploadBox({
  label,
  hint,
  accept = "image/*",
  onFile,
}: {
  label: string;
  hint: string;
  accept?: string;
  onFile: (f: File) => void;
}) {
  return (
    <label className="flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-10 text-center transition hover:border-[#0284C7]">
      <UploadCloud className="h-12 w-12 text-[#0284C7]" />
      <span className="mt-3 text-sm font-black text-[#0F172A]">{label}</span>
      <span className="mt-0.5 text-xs text-[#64748B]">{hint}</span>
      <input
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </label>
  );
}

export function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="flex gap-2.5 rounded-2xl border-2 border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">
      <AlertTriangle className="h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1">{message}</div>
    </div>
  );
}

export function DisabledBox({ toolName }: { toolName: string }) {
  return (
    <div className="flex gap-2.5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800">
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
      <div className="flex-1">{toolName}功能目前暫停開放（管理員設定），請稍後再試。</div>
    </div>
  );
}

export function PriceLine({ pricing, unit }: { pricing: ToolPricing; unit: string }) {
  return (
    <p className="text-xs font-medium text-[#475569]">
      {pricing.isFreeTrial
        ? "全站免費試用中，本次 0 點。"
        : `每次${unit} ${pricing.cost} 點，成功才扣點。`}
      {pricing.memberNote ? ` ${pricing.memberNote}` : ""}
      {pricing.me ? ` 目前餘額 ${pricing.me.balance} 點。` : ""}
    </p>
  );
}

export function RunButton({
  running,
  disabled,
  onClick,
  children,
}: {
  running: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={running || disabled}
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#0284C7] px-5 py-3 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 transition hover:bg-[#0369A1] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {running ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

export function ResultPanel({
  title,
  out,
  note,
}: {
  title: string;
  out: OutFile;
  note?: string;
}) {
  const url = useMemo(() => URL.createObjectURL(out.blob), [out.blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
      <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
        <CheckCircle2 className="h-5 w-5" />
        {title}
      </div>
      {note ? <p className="mt-1 text-xs font-medium text-[#475569]">{note}</p> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={title}
        data-testid="result-image"
        className="mx-auto mt-4 max-h-[480px] w-auto max-w-full rounded-2xl border border-[#E2E8F0] bg-white"
      />
      <button
        type="button"
        onClick={() => downloadBlob(out.blob, out.name)}
        className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
      >
        <Download className="h-4 w-4" />
        下載 {out.name}
      </button>
    </div>
  );
}

export const inputCls =
  "w-full rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0284C7]";
export const labelCls = "block text-xs font-black text-[#0F172A]";

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={`min-h-11 rounded-full px-4 py-2 text-sm font-bold transition ${
            o.value === value
              ? "bg-[#0284C7] text-white shadow-md shadow-[#0284C7]/20"
              : "border-2 border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0284C7]"
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
