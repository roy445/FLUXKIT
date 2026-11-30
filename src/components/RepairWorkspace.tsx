"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, Eye, Brush, Sparkles } from "lucide-react";
import { inpaintImage } from "@/lib/engine/repair";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { getTool } from "@/lib/tools";
import { calculateAiToolCost } from "@/lib/pricing";
import { runAiTool, fileToBase64, base64ToBlob } from "@/lib/ai-client";

const REPAIR_TOOL = getTool("img-repair")!;

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; }

export function RepairWorkspace() {
  const [file, setFile] = useState<File | null>(null);
  const [brush, setBrush] = useState(30);
  const [feather, setFeather] = useState(2);
  const [smooth, setSmooth] = useState(3);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ blob: Blob; url: string } | null>(null);
  const [compare, setCompare] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const historyRef = useRef<string[]>([]);
  const paintingRef = useRef(false);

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
  const cost = isFreeTrial ? 0 : (isPro ? baseCost : baseCost * 5);
  // AI 模式（NVIDIA FLUX.1 Kontext 生成式修復）：本地模式永遠保留
  const [aiMode, setAiMode] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const aiCost = isFreeTrial ? 0 : calculateAiToolCost(REPAIR_TOOL, REPAIR_TOOL.ai?.cost ?? 50, isPro, { isFreeTrial, discountPercent: 0 }).totalCost;
  const displayCost = aiMode ? aiCost : cost;

  function loadFile(f: File) {
    // L-15: 訪客也受 25MB 上限（舊版只有登入使用者檢查，訪客可傳任意大小）
    const maxMb = me?.maxFileSizeMb ?? 25;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    setFile(f); setResult(null); setError("");
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      const c = canvasRef.current!, m = maskRef.current!;
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      m.width = img.naturalWidth; m.height = img.naturalHeight;
      const ctx = c.getContext("2d")!; ctx.drawImage(img, 0, 0);
      const mctx = m.getContext("2d")!; mctx.clearRect(0, 0, m.width, m.height);
      historyRef.current = [];
    };
    img.src = url;
  }

  function pushHistory() {
    const m = maskRef.current!;
    historyRef.current.push(m.toDataURL());
    if (historyRef.current.length > 20) historyRef.current.shift();
  }

  function paint(e: React.MouseEvent | React.TouchEvent) {
    if (!paintingRef.current) return;
    const m = maskRef.current!; const rect = m.getBoundingClientRect();
    const clientX = "touches" in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : (e as React.MouseEvent).clientY;
    const x = ((clientX - rect.left) / rect.width) * m.width;
    const y = ((clientY - rect.top) / rect.height) * m.height;
    const ctx = m.getContext("2d")!;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath(); ctx.arc(x, y, brush / 2, 0, Math.PI * 2); ctx.fill();
  }

  function undo() {
    const prev = historyRef.current.pop();
    if (!prev) return;
    const img = new Image();
    img.onload = () => {
      const m = maskRef.current!;
      m.getContext("2d")!.clearRect(0, 0, m.width, m.height);
      m.getContext("2d")!.drawImage(img, 0, 0);
    };
    img.src = prev;
  }

  function resetMask() {
    pushHistory();
    const m = maskRef.current!;
    m.getContext("2d")!.clearRect(0, 0, m.width, m.height);
  }

  async function runAi() {
    if (!file) { setError("請先上傳圖片"); return; }
    if (!me) { setError("AI 模式需登入：請先登入帳號（本地模式不需登入）"); return; }
    if (me.balance < aiCost) {
      setError(`點數不足：AI 模式需要 ${aiCost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    setRunning(true); setError(""); setProgress(10);
    setMsg("AI 雲端修復中（NVIDIA FLUX.1）…");
    try {
      // AI 修復：把遮罩以白色疊合到原圖上，連同提示詞送給生成式模型重繪遮罩區域
      const src = canvasRef.current!;
      const masked = document.createElement("canvas");
      masked.width = src.width; masked.height = src.height;
      const ctx = masked.getContext("2d")!;
      ctx.drawImage(src, 0, 0);
      ctx.drawImage(maskRef.current!, 0, 0);
      const maskedBlob = await new Promise<Blob>((res, rej) => masked.toBlob((b) => (b ? res(b) : rej(new Error("遮罩合成失敗"))), "image/png"));
      const { base64, mime } = await fileToBase64(maskedBlob);
      setProgress(30);
      const prompt = aiPrompt.trim() || "Fill the white masked area naturally with the surrounding content, photorealistic, seamless, keep the rest of the image unchanged.";
      const data = await runAiTool({ toolId: "img-repair", imageBase64: base64, imageMime: mime, prompt });
      if (!data.base64) throw new Error("AI 未回傳結果");
      const blob = base64ToBlob(data.base64, data.mime ?? "image/png");
      setResult({ blob, url: URL.createObjectURL(blob) });
      setMe((m) => (m ? { ...m, balance: m.balance - (data.creditsCharged ?? aiCost) } : m));
      setProgress(100); setMsg("AI 修復完成");
    } catch (e) {
      const message = e instanceof Error ? e.message : "AI 修復失敗";
      setError(message);
    } finally { setRunning(false); }
  }

  async function run() {
    if (aiMode) { await runAi(); return; }
    if (!file) { setError("請先上傳圖片"); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    setRunning(true); setError(""); setProgress(0);
    let jid: string | null = null;
    try {
      if (me) {
        const res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ toolId: "img-repair", inputNames: [file.name], inputSize: file.size, params: { feather, smooth } })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
        jid = data.job.id;
      }
      const maskBlob = await new Promise<Blob>((res, rej) => maskRef.current!.toBlob((b) => (b ? res(b) : rej(new Error("遮罩編碼失敗"))), "image/png"));
      const maskFile = new File([maskBlob], "mask.png", { type: "image/png" });
      const out = await inpaintImage(file, maskFile, { feather, smooth }, (pct, m) => { setProgress(pct); setMsg(m); });
      setResult({ blob: out.blob, url: URL.createObjectURL(out.blob) });
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: [out.name], outputSize: out.blob.size })
        });
        setMe((m) => (m ? { ...m, balance: m.balance - cost } : m));
      }
      setProgress(100); setMsg("修復完成");
    } catch (e) {
      const message = e instanceof Error ? e.message : "修復失敗";
      setError(message);
      if (jid) {
        await fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "failed", errorMessage: message })
        }).catch(() => {});
      }
    } finally { setRunning(false); }
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-black text-[#0F172A]">畫布選取塗抹區域</h3>
            <span className="badge-pro rounded-full px-2.5 py-0.5 text-[10px] font-black">PRO 旗艦</span>
          </div>
          <p className="mt-1 text-xs text-[#475569] font-medium">使用畫筆塗抹白色覆蓋想消除的區域（如水印、雜污瑕疵），系統將自適應鄰近紋理擴散填補。</p>

          {!file ? (
            <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
              <UploadCloud className="h-12 w-12 text-[#0284C7]" />
              <span className="mt-3 text-sm font-black text-[#0F172A]">上傳欲修復的圖片</span>
              <span className="text-xs text-[#64748B] mt-0.5">支援 JPG / PNG / WebP</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
            </label>
          ) : (
            <div className="relative mt-4 select-none overflow-hidden rounded-2xl bg-slate-900 border border-slate-700 shadow-inner">
              <canvas ref={canvasRef} className="block w-full" style={{ display: compare ? "none" : "block" }} />
              {result && compare && <img src={result.url} alt="修復結果" className="block w-full" />}
              <canvas
                ref={maskRef}
                className="absolute inset-0 h-full w-full cursor-crosshair opacity-70"
                onMouseDown={() => { paintingRef.current = true; pushHistory(); }}
                onMouseUp={() => { paintingRef.current = false; }}
                onMouseLeave={() => { paintingRef.current = false; }}
                onMouseMove={paint}
                onTouchStart={() => { paintingRef.current = true; pushHistory(); }}
                onTouchEnd={() => { paintingRef.current = false; }}
                onTouchMove={paint}
              />
            </div>
          )}
          {file && <p className="mt-2.5 text-xs font-bold text-[#475569]">{file.name} · {formatBytes(file.size)}</p>}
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
              <span>請稍候</span>
            </div>
          </div>
        )}

        {error && (
          <div className="flex gap-2.5 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm font-bold text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">{error}</div>
          </div>
        )}

        {result && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              修復完成（{formatBytes(result.blob.size)}）
            </div>
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, file!.name.replace(/\.[^.]+$/, "") + "_repaired.png")}
                className="flex items-center gap-1.5 rounded-xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs"
              >
                <Download className="h-4 w-4" /> 下載修復成果
              </button>
              <button
                onClick={() => setCompare(!compare)}
                className="flex items-center gap-1.5 rounded-xl border-2 border-[#CBD5E1] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <Eye className="h-4 w-4" /> {compare ? "查看原圖遮罩" : "預覽修復後成品"}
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
              className={`flex-1 rounded-xl py-2 text-xs font-black transition ${!aiMode ? "bg-[#0284C7] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
            >
              本地模式（免費）
            </button>
            <button
              onClick={() => setAiMode(true)}
              className={`flex-1 rounded-xl py-2 text-xs font-black transition ${aiMode ? "bg-[#7C3AED] text-white shadow-xs" : "text-[#475569] hover:text-[#0F172A]"}`}
            >
              AI 模式（NVIDIA）
            </button>
          </div>
          {aiMode ? (
            <div className="space-y-2 text-xs font-semibold leading-relaxed text-[#0F172A]">
              <p className="flex items-start gap-1.5">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#7C3AED]" />
                <span>{REPAIR_TOOL.ai?.note}</span>
              </p>
              <p className="text-[#475569]">AI 模式需登入，圖片會傳送至 NVIDIA 雲端運算，僅用於本次處理；失敗會自動退回點數。</p>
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
                  className="w-full rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#0F172A] outline-none focus:border-[#7C3AED]"
                />
              </div>
            </div>
          ) : (
            <p className="text-xs font-semibold leading-relaxed text-[#475569]">
              本地模式以鄰近像素擴散填補，在瀏覽器端免費運算，檔案不上傳。想用真正的 AI 生成式修復（NVIDIA FLUX.1），請切換到 AI 模式。
            </p>
          )}
        </div>

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <Brush className="h-4 w-4 text-[#0284C7]" />
            修復參數調節
          </h3>

          <div>
            <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
              <span>畫筆半徑</span>
              <span className="text-[#0284C7]">{brush}px</span>
            </div>
            <input
              type="range"
              min={5}
              max={120}
              value={brush}
              onChange={(e) => setBrush(Number(e.target.value))}
              className="w-full accent-[#0284C7]"
            />
          </div>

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

          <div className="flex gap-2 pt-1">
            <button
              onClick={undo}
              className="flex-1 rounded-xl border-2 border-[#E2E8F0] bg-white py-2 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              復原上一筆
            </button>
            <button
              onClick={resetMask}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white py-2 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清空遮罩
            </button>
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
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>目前餘額</span>
              <span className="font-black text-[#0F172A]">{me ? `${me.balance} 點` : "未登入"}</span>
            </div>
          </div>

          <button
            onClick={run}
            disabled={running || !file}
            className="btn-shine w-full rounded-2xl bg-[#0284C7] py-3.5 text-sm font-black text-white disabled:opacity-40 hover:bg-[#0369A1] transition shadow-md shadow-[#0284C7]/20"
          >
            {running ? "修復運算中…" : !me ? (aiMode ? "AI 模式需先登入" : "開始修復（免費體驗）") : aiMode ? `開始 AI 修復（消耗 ${displayCost} 點）` : displayCost === 0 ? "開始修復（免費）" : `開始修復（消耗 ${displayCost} 點）`}
          </button>
        </div>
      </aside>
    </div>
  );
}
