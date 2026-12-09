// 圖片修復工作區：上傳 → 選取範圍（專用步驟，四種選取工具）→ 確認處理 → 完成。
// 選取步驟用共用 SelectionStep（畫筆 / 框框 / 套繩 / 圓圈），確認後才開始修復；
// 修復引擎維持既有 inpaintImage（擴散填補），本地模式免費、AI 模式走生成式重繪。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, Sparkles } from "lucide-react";
import { BeforeAfter } from "./BeforeAfter";
import { SelectionStep, StepIndicator } from "./SelectionStep";
import { inpaintImage } from "@/lib/engine/repair";
import { maskCanvasToFile } from "@/lib/engine/region";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { getTool } from "@/lib/tools";
import { calculateAiToolCost } from "@/lib/pricing";
import { runAiTool, fileToBase64, base64ToBlob } from "@/lib/ai-client";
import { useJobRunner } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";

const REPAIR_TOOL = getTool("img-repair")!;

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; planSlug: string; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }

type Step = 1 | 2 | 3 | 4;

export function RepairWorkspace() {
  const [step, setStep] = useState<Step>(1);
  const [file, setFile] = useState<File | null>(null);
  const [feather, setFeather] = useState(2);
  const [smooth, setSmooth] = useState(3);
  const [error, setError] = useState("");
  // 工作狀態住在背景執行器（JobRunner，掛在 layout）：修復在背景跑，
  // 站內換頁不中斷；回到本頁就從這裡接回顯示。修復結果 blob 存在
  // 工作的 results 裡；進度由它保證只升不降。
  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "img-repair" ? runnerJob : null;
  const running = myJob?.status === "running";
  const progress = myJob?.progress ?? 0;
  const msg = myJob?.msg ?? "";
  const displayError = error || (myJob?.status === "failed" ? myJob.error ?? "" : "");
  const resultBlob = myJob?.status === "completed" ? myJob.results[0]?.blob ?? null : null;
  const resultUrl = useMemo(() => (resultBlob ? URL.createObjectURL(resultBlob) : null), [resultBlob]);
  const result = resultBlob && resultUrl ? { blob: resultBlob, url: resultUrl } : null;
  // 回到本頁時，從已完成／進行中的工作還原步驟。
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!myJob) return;
    if (myJob.status === "running") { setStep((s) => (s === 1 ? 3 : s)); return; }
    if (myJob.status === "completed" && restoredKeyRef.current !== myJob.key) {
      restoredKeyRef.current = myJob.key;
      setStep(4);
    }
  }, [myJob]);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMe(d.user))
      .catch(() => {});
  }, []);

  const [isFreeTrial, setIsFreeTrial] = useState(false);

  useEffect(() => {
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
  // AI 模式（生成式修復）：本地模式永遠保留
  const [aiMode, setAiMode] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const rawAiCost = isFreeTrial ? 0 : calculateAiToolCost(REPAIR_TOOL, REPAIR_TOOL.ai?.cost ?? 50, isPro, { isFreeTrial, discountPercent: 0 }).totalCost;
  const aiMemberPricing = useMemo(() => applyMemberPricing({ planSlug: me?.planSlug ?? "free", baseCost: rawAiCost, birthdayToday: me?.isBirthdayToday ?? false, birthdayUsesLeft: me?.birthdayUsesLeft ?? 0 }), [me, rawAiCost]);
  const aiCost = aiMemberPricing.finalCost;
  const memberNote = aiMode ? aiMemberPricing.note : memberPricing.note;
  const displayCost = aiMode ? aiCost : cost;

  function loadFile(f: File) {
    // L-15: 訪客也受 50MB 上限（免費方案上限；舊版只有登入使用者檢查，訪客可傳任意大小）
    const maxMb = me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    setFile(f); dismissJob(); setError("");
    maskCanvasRef.current = null;
    const url = URL.createObjectURL(f);
    setOriginalUrl(url);
    setStep(2);
  }

  function resetAll() {
    setFile(null); dismissJob(); setError(""); setOriginalUrl(null);
    maskCanvasRef.current = null;
    setStep(1);
  }

  async function runAi() {
    if (!file) { setError("請先上傳圖片"); return; }
    const maskCanvas = maskCanvasRef.current;
    if (!maskCanvas) { setError("請先選取要修復的範圍"); return; }
    if (!me) { setError("AI 模式需登入：請先登入帳號（本地模式不需登入）"); return; }
    if (me.balance < aiCost) {
      setError(`點數不足：AI 模式需要 ${aiCost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    let charged = aiCost;
    const promise = startJob({
      toolId: "img-repair",
      toolName: REPAIR_TOOL.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        report(10, "AI 雲端修復中…");
        // AI 修復：把遮罩以白色疊合到原圖上，連同提示詞送給生成式模型重繪遮罩區域
        const img = new Image();
        const imgUrl = URL.createObjectURL(file);
        await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = imgUrl; });
        URL.revokeObjectURL(imgUrl);
        const masked = document.createElement("canvas");
        masked.width = img.naturalWidth; masked.height = img.naturalHeight;
        const ctx = masked.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        ctx.drawImage(maskCanvas, 0, 0);
        const maskedBlob = await new Promise<Blob>((res, rej) => masked.toBlob((b) => (b ? res(b) : rej(new Error("遮罩合成失敗"))), "image/png"));
        const { base64, mime } = await fileToBase64(maskedBlob);
        report(30, "AI 雲端修復中…");
        const prompt = aiPrompt.trim() || "Fill the white masked area naturally with the surrounding content, photorealistic, seamless, keep the rest of the image unchanged.";
        const data = await runAiTool({ toolId: "img-repair", imageBase64: base64, imageMime: mime, prompt });
        if (!data.base64) throw new Error("AI 未回傳結果");
        const blob = base64ToBlob(data.base64, data.mime ?? "image/png");
        charged = data.creditsCharged ?? aiCost;
        report(100, "AI 修復完成");
        return { outs: [{ name: "repaired.png", blob }] };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    promise.then(() => {
      setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
      setStep(4);
    }).catch(() => {
      setStep(2);
    });
  }

  async function runLocal() {
    if (!file) { setError("請先上傳圖片"); return; }
    const maskCanvas = maskCanvasRef.current;
    if (!maskCanvas) { setError("請先選取要修復的範圍"); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    let jid: string | null = null;
    let charged = cost;
    const promise = startJob({
      toolId: "img-repair",
      toolName: REPAIR_TOOL.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: "img-repair", inputNames: [file.name], inputSize: file.size, params: { feather, smooth } })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        const maskFile = await maskCanvasToFile(maskCanvas);
        const out = await inpaintImage(file, maskFile, { feather, smooth }, report);
        report(100, "修復完成");
        return { outs: [out] };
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
      const message = e instanceof Error ? e.message : "修復失敗";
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

  // SelectionStep 確認 = 步驟 3，立即開始處理
  function handleConfirm(maskCanvas: HTMLCanvasElement) {
    maskCanvasRef.current = maskCanvas;
    setStep(3);
    if (aiMode) void runAi();
    else void runLocal();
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
              <p className="mt-1 text-xs text-[#475569] font-medium">使用畫筆、框框、套繩或圓圈圈出想消除的區域（如水印、刮痕與雜物瑕疵），系統將自適應鄰近紋理擴散填補。</p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
                <UploadCloud className="h-12 w-12 text-[#0284C7]" />
                <span className="mt-3 text-sm font-black text-[#0F172A]">上傳欲修復的圖片</span>
                <span className="text-xs text-[#64748B] mt-0.5">支援 JPG / PNG / WebP</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
              </label>
            </>
          ) : file && step === 2 ? (
            <SelectionStep
              file={file}
              onConfirm={handleConfirm}
              onBack={resetAll}
              confirmLabel={running ? "修復運算中…" : aiMode ? `確認選取，開始 AI 修復（${displayCost} 點）` : displayCost === 0 ? "確認選取，開始修復" : `確認選取，開始修復（${displayCost} 點）`}
              disabled={running}
              hint="把想消除的區域完整圈起來，留一點邊距效果更好；選太大會把周圍有用的細節一起重建。"
            />
          ) : file && step === 3 ? (
            <>
              <StepIndicator current={3} />
              <p className="mt-4 text-sm font-black text-[#0F172A]">步驟 3：確認處理中…</p>
              <p className="mt-1 text-xs font-medium text-[#475569]">已確認選取範圍，正在修復，稍候即可在下方看到結果。</p>
            </>
          ) : null}
          {file && step !== 1 && <p className="mt-2.5 text-xs font-bold text-[#475569]">{file.name} · {formatBytes(file.size)}</p>}
        </div>

        {running && (
          <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-6 shadow-md transition-all">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-sm font-black text-[#0F172A]">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0284C7] text-white">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </span>
                <span>{msg || "擴散式影像修復運算中…"}</span>
              </div>
              <span className="rounded-full bg-[#0284C7] px-3 py-0.5 text-xs font-black text-white shadow-xs">
                {progress}%
              </span>
            </div>

            <div className="relative h-4 overflow-hidden rounded-full bg-[#E2E8F0] shadow-inner p-0.5">
              <div
                className="relative h-full rounded-full bg-gradient-to-r from-[#0284C7] via-[#00D2FF] to-[#0284C7] transition-all duration-300 ease-out shadow-sm"
                style={{ width: `${Math.max(5, progress)}%` }}
              >
                <div
                  className="absolute inset-0 opacity-40 bg-[linear-gradient(45deg,rgba(255,255,255,0.4)_25%,transparent_25%,transparent_50%,rgba(255,255,255,0.4)_50%,rgba(255,255,255,0.4)_75%,transparent_75%,transparent)] bg-[length:1rem_1rem] animate-marquee"
                />
              </div>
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
              修復完成（{formatBytes(result.blob.size)}）
            </div>
            {originalUrl && REPAIR_TOOL.compareBeforeAfter === true && (
              <div className="mt-3.5">
                <BeforeAfter beforeUrl={originalUrl} afterUrl={result.url} beforeLabel="原圖" afterLabel="修復後" />
              </div>
            )}
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, (myJob?.inputNames[0] ?? file?.name ?? "repaired").replace(/\.[^.]+$/, "") + "_repaired.png")}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs"
              >
                <Download className="h-4 w-4" /> 下載修復成果
              </button>
              {file && (
                <button
                  onClick={() => { dismissJob(); setError(""); setStep(2); }}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-5 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <RotateCcw className="h-4 w-4" /> 調整選取重修
                </button>
              )}
              <button
                onClick={resetAll}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] bg-white px-5 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                再修一張
              </button>
            </div>
          </div>
        )}
      </div>

      <aside className="space-y-5">
        <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-5 shadow-sm">
          <div className="mb-3 flex rounded-2xl bg-white p-1 border border-[#E2E8F0]">
            <button
              onClick={() => setAiMode(false)}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${!aiMode ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
            >
              本地模式（免費）
            </button>
            <button
              onClick={() => setAiMode(true)}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-xl py-2.5 text-xs font-black transition ${aiMode ? "bg-[#7C3AED] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
            >
              AI 模式
            </button>
          </div>
          {aiMode ? (
            <div className="space-y-2 text-xs font-semibold leading-relaxed text-[#0F172A]">
              <p className="flex items-start gap-1.5">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#7C3AED]" />
                <span>{REPAIR_TOOL.ai?.note}</span>
              </p>
              <p className="text-[#475569]">AI 模式需登入，圖片會傳送至 AI 雲端運算，僅用於本次處理；失敗會自動退回點數。</p>
              {!me && (
                <p className="rounded-xl bg-white p-2.5 text-[#0284C7] border border-[#E2E8F0]">
                  請先 <Link href="/login" className="underline font-black">登入帳號</Link> 才能使用 AI 模式。
                </p>
              )}
              <div>
                <label className="mb-1 block text-xs font-black text-[#0F172A]">AI 提示詞（選填，留空用預設）</label>
                <input
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="例如：fill with clean wall texture"
                  className="w-full rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2.5 min-h-11 text-xs font-bold text-[#0F172A] outline-none focus:border-[#7C3AED]"
                />
              </div>
            </div>
          ) : (
            <p className="text-xs font-semibold leading-relaxed text-[#475569]">
              本地模式以鄰近像素擴散填補，在瀏覽器端免費運算，檔案不上傳。想用真正的 AI 生成式修復，請切換到 AI 模式。
            </p>
          )}
        </div>

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="text-base font-black text-[#0F172A]">
            修復參數調節
          </h3>

          <div>
            <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
              <span>遮罩邊緣羽化</span>
              <span className="text-[#0284C7]">{feather}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              value={feather}
              onChange={(e) => setFeather(Number(e.target.value))}
              className="w-full accent-[#0284C7]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
              <span>平滑迭代次數</span>
              <span className="text-[#0284C7]">{smooth}次</span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              value={smooth}
              onChange={(e) => setSmooth(Number(e.target.value))}
              className="w-full accent-[#0284C7]"
            />
          </div>

          {me && !isPro && !isFreeTrial && (
            <div className="rounded-2xl border-2 border-purple-200 bg-purple-50 p-3.5 text-xs text-purple-950 font-medium">
              <div className="flex items-center gap-1.5 font-black text-purple-900">
                <Sparkles className="h-3.5 w-3.5 text-purple-600" />
                PRO 旗艦修復功能
              </div>
              <p className="mt-1">
                本次使用：<b>{cost} 點</b>（升級 PRO 會員享受特惠只要 <b>{baseCost} 點</b>）。
              </p>
              <Link href="/pricing" className="mt-1.5 inline-block font-black text-purple-700 underline">
                升級 PRO 會員享特惠 ➔
              </Link>
            </div>
          )}

          <div className="border-t border-[#F1F5F9] pt-3 text-xs space-y-1.5">
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>任務點數</span>
              <span className="font-black text-[#0284C7]">{me ? `${displayCost} 點` : "免費體驗"}</span>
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
            選取完成後，在選取步驟按「確認選取」即開始修復。修復是鄰近像素的估算填補，小範圍、背景單純時效果最好。
          </p>
        </div>
      </aside>
    </div>
  );
}
