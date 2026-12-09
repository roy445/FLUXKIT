// 圖片去浮水印工作區：上傳 → 選取範圍（專用步驟，四種選取工具）→
// 確認處理 → 完成。引擎用擴散填補（removeImageWatermark），只對小範圍、
// 背景單純的浮水印效果好——確認前會先顯示誠實難度說明；遮罩為空或
// 超過 50% 時直接拒絕處理，絕不收點數卻交出沒有處理的結果。
// 注意：只能用在自己擁有處理權限的素材上。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, Eraser } from "lucide-react";
import { BeforeAfter } from "./BeforeAfter";
import { SelectionStep, StepIndicator } from "./SelectionStep";
import { removeImageWatermark, watermarkRemovalAdvice } from "@/lib/engine/watermark";
import { maskCanvasToFile } from "@/lib/engine/region";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { getTool } from "@/lib/tools";
import { useJobRunner } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";

const REMOVE_TOOL = getTool("img-watermark-remove")!;

type Advice = { level: "good" | "fair" | "poor"; text: string };

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; planSlug: string; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }

type Step = 1 | 2 | 3 | 4;

export function WatermarkRemoveWorkspace() {
  const [step, setStep] = useState<Step>(1);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  // 工作狀態住在背景執行器（JobRunner，掛在 layout）：去浮水印在背景跑，
  // 站內換頁不中斷；回到本頁就從這裡接回顯示。去浮水印結果 blob 存在
  // 工作的 results 裡；進度由它保證只升不降。
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "img-watermark-remove" ? runnerJob : null;
  const running = myJob?.status === "running";
  const progress = myJob?.progress ?? 0;
  const msg = myJob?.msg ?? "";
  const displayError = error || (myJob?.status === "failed" ? myJob.error ?? "" : "");
  const resultBlob = myJob?.status === "completed" ? myJob.results[0]?.blob ?? null : null;
  const resultUrl = useMemo(() => (resultBlob ? URL.createObjectURL(resultBlob) : null), [resultBlob]);
  const result = resultBlob && resultUrl ? { blob: resultBlob, url: resultUrl } : null;
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [advice, setAdvice] = useState<Advice | null>(null);
  // 回到本頁時，從已完成／進行中的工作還原步驟與難度說明。
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!myJob) return;
    if (myJob.status === "running") { setStep((s) => (s === 1 ? 3 : s)); return; }
    if (myJob.status === "completed" && restoredKeyRef.current !== myJob.key) {
      restoredKeyRef.current = myJob.key;
      const d = myJob.data as { advice?: Advice } | undefined;
      if (d?.advice) setAdvice(d.advice);
      setStep(4);
    }
  }, [myJob]);
  const [me, setMe] = useState<Me | null>(null);
  const [isFreeTrial, setIsFreeTrial] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMe(d.user))
      .catch(() => {});
    fetch("/api/campaigns")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.state?.isFreeTrial && setIsFreeTrial(true))
      .catch(() => {});
  }, []);

  const isPro = me?.canProMode ?? false;
  const baseCost = 35;
  const rawCost = isFreeTrial ? 0 : (isPro ? baseCost : baseCost * 5);
  // 會員定價（與伺服器共用同一份計算）：會員日折扣／生日當天上限 10 點，取較低價、不疊加。
  const memberPricing = useMemo(() => applyMemberPricing({ planSlug: me?.planSlug ?? "free", baseCost: rawCost, birthdayToday: me?.isBirthdayToday ?? false, birthdayUsesLeft: me?.birthdayUsesLeft ?? 0 }), [me, rawCost]);
  const cost = memberPricing.finalCost;
  const memberNote = memberPricing.note;

  function loadFile(f: File) {
    const maxMb = me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    setFile(f); dismissJob(); setError(""); setAdvice(null);
    setOriginalUrl(URL.createObjectURL(f));
    setStep(2);
  }

  function resetAll() {
    setFile(null); dismissJob(); setError(""); setAdvice(null); setOriginalUrl(null);
    setStep(1);
  }

  async function handleConfirm(maskCanvas: HTMLCanvasElement) {
    if (!file) return;
    // 誠實難度說明：依遮罩佔比先講清楚再處理
    const ctx = maskCanvas.getContext("2d")!;
    const d = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! > 128) n++;
    const fraction = n / (maskCanvas.width * maskCanvas.height);
    const adv = watermarkRemovalAdvice(fraction);
    setAdvice(adv);
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setStep(3);
    setError("");
    let jid: string | null = null;
    let charged = cost;
    const promise = startJob({
      toolId: "img-watermark-remove",
      toolName: REMOVE_TOOL.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: "img-watermark-remove", inputNames: [file.name], inputSize: file.size, params: { feather: 2, smooth: 3 } })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        const maskFile = await maskCanvasToFile(maskCanvas);
        const out = await removeImageWatermark(file, maskFile, { feather: 2, smooth: 3 }, report);
        report(100, "去浮水印完成");
        return { outs: [out], data: { advice: adv } };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    // 伺服器任務結算掛在 promise 上：換頁後 continuation 照樣會跑。
    promise.then(({ outs }) => {
      if (jid) {
        fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: outs.map((o) => o.name), outputSize: outs.reduce((a, o) => a + o.blob.size, 0) })
        });
        setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
      }
      setStep(4);
    }).catch(async (e) => {
      const message = e instanceof Error ? e.message : "去浮水印失敗";
      setError(message);
      setStep(2);
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message })
        }).catch(() => {});
      }
    });
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          {step === 1 ? (
            <>
              <StepIndicator current={1} />
              <div className="mt-4 flex items-center justify-between">
                <h3 className="text-base font-black text-[#0F172A]">步驟 1：上傳圖片</h3>
                <span className="badge-pro rounded-full px-2.5 py-0.5 text-[10px] font-black">PRO 旗艦</span>
              </div>
              <p className="mt-1 text-xs text-[#475569] font-medium">
                圈出浮水印後以鄰近像素擴散填補移除。只對小範圍、背景單純的浮水印效果好；大範圍或複雜紋理可能留下痕跡。請只用在自己擁有處理權限的素材上。
              </p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
                <UploadCloud className="h-12 w-12 text-[#0284C7]" />
                <span className="mt-3 text-sm font-black text-[#0F172A]">上傳有浮水印的圖片</span>
                <span className="text-xs text-[#64748B] mt-0.5">支援 JPG / PNG / WebP</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
              </label>
            </>
          ) : file && step === 2 ? (
            <SelectionStep
              file={file}
              onConfirm={handleConfirm}
              onBack={resetAll}
              confirmLabel={cost === 0 ? "確認選取，開始去浮水印" : `確認選取，開始去浮水印（${cost} 點）`}
              disabled={running}
              hint="把浮水印完整圈起來，留一點邊距效果更好。適合小範圍、背景單純的浮水印；大範圍或壓在複雜紋理上的浮水印，移除後可能留下可見痕跡。"
            />
          ) : file && step === 3 ? (
            <>
              <StepIndicator current={3} />
              <p className="mt-4 text-sm font-black text-[#0F172A]">步驟 3：確認處理中…</p>
              <p className="mt-1 text-xs font-medium text-[#475569]">已確認選取範圍，正在移除浮水印，稍候即可在下方看到結果。</p>
            </>
          ) : null}
          {file && step !== 1 && <p className="mt-2.5 text-xs font-bold text-[#475569]">{file.name} · {formatBytes(file.size)}</p>}
        </div>

        {advice && step >= 3 && (
          <div className={`rounded-2xl border-2 p-4 text-xs font-bold leading-relaxed ${advice.level === "good" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : advice.level === "fair" ? "border-amber-300 bg-amber-50 text-amber-800" : "border-red-300 bg-red-50 text-red-800"}`}>
            {advice.text}
          </div>
        )}

        {running && (
          <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-6 shadow-md">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-sm font-black text-[#0F172A]">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0284C7] text-white">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </span>
                <span>{msg || "去浮水印運算中…"}</span>
              </div>
              <span className="rounded-full bg-[#0284C7] px-3 py-0.5 text-xs font-black text-white shadow-xs">{progress}%</span>
            </div>
            <div className="relative h-4 overflow-hidden rounded-full bg-[#E2E8F0] shadow-inner p-0.5">
              <div className="relative h-full rounded-full bg-gradient-to-r from-[#0284C7] via-[#00D2FF] to-[#0284C7] transition-all duration-300 ease-out" style={{ width: `${Math.max(5, progress)}%` }} />
            </div>

            <div className="mt-3 flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#00D2FF] animate-ping" />
                逐像素自適應色彩擴散填補
              </span>
              <span>可以離開此頁面，工作會在背景繼續，右下角可隨時點回來看</span>
            </div>
          </div>
        )}

        {displayError && (
          <div className="flex gap-2.5 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm font-bold text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">{displayError}</div>
          </div>
        )}

        {result && step === 4 && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <StepIndicator current={4} />
            <div className="mt-3 flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              去浮水印完成（{formatBytes(result.blob.size)}）
            </div>
            {originalUrl && REMOVE_TOOL.compareBeforeAfter === true && (
              <div className="mt-3.5">
                <BeforeAfter beforeUrl={originalUrl} afterUrl={result.url} beforeLabel="原圖" afterLabel="去浮水印後" />
              </div>
            )}
            <p className="mt-3 text-xs font-medium text-[#475569]">請用滑桿比對：移除區域是以周圍像素估算重建的，背景單純時最乾淨；若仍有痕跡，請縮小選取範圍再試一次。</p>
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, (myJob?.inputNames[0] ?? file?.name ?? "image").replace(/\.[^.]+$/, "") + "_nowm.png")}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs"
              >
                <Download className="h-4 w-4" /> 下載去浮水印成果
              </button>
              {file && (
                <button
                  onClick={() => { dismissJob(); setError(""); setAdvice(null); setStep(2); }}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-5 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <RotateCcw className="h-4 w-4" /> 調整選取重試
                </button>
              )}
              <button
                onClick={resetAll}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-5 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                再處理一張
              </button>
            </div>
          </div>
        )}
      </div>

      <aside className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <Eraser className="h-4 w-4 text-[#0284C7]" />
            去浮水印說明
          </h3>
          <ul className="list-disc space-y-1.5 pl-5 text-xs font-medium leading-relaxed text-[#475569]">
            <li>適合：角落小標誌、單行半透明文字、背景單純的小範圍浮水印。</li>
            <li>困難：大面積、斜向平鋪、壓在人臉或複雜紋理上的浮水印。</li>
            <li>移除是重建估算，不是還原被蓋住的原始像素；效果與選取範圍大小直接相關。</li>
            <li>請只用在自己擁有處理權限的素材上。</li>
          </ul>
          <div className="border-t border-[#F1F5F9] pt-3 text-xs space-y-1.5">
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>任務點數</span>
              <span className="font-black text-[#0284C7]">{me ? `${cost} 點` : "免費體驗"}</span>
            </div>
            {memberNote && (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs font-bold text-amber-800 border border-amber-200">{memberNote}</p>
            )}
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>目前餘額</span>
              <span className="font-black text-[#0F172A]">{me ? `${me.balance} 點` : "未登入"}</span>
            </div>
          </div>
          <p className="text-[11px] font-medium leading-relaxed text-[#64748B]">
            選取完成後，在選取步驟按「確認選取」即開始處理；處理失敗或遮罩無效時不會扣點。
          </p>
        </div>
      </aside>
    </div>
  );
}
