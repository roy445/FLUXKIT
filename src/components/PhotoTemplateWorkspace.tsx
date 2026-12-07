// 照片套版工作區（專用）：上傳照片 → 選套版／尺寸 → 編輯文字與照片位置 →
// 預覽確認 → 匯出 PNG/JPG（全尺寸 1080×1920 或 1080×1080）。
// 預覽與匯出共用同一支 drawPhotoTemplate，所見即所得；點數只在成功匯出時才扣。
// 全部瀏覽器端執行，照片不上傳伺服器；不使用 AI，沒有 AI 標示。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, LayoutTemplate, Type, Image as ImageIcon, Sparkles } from "lucide-react";
import { BeforeAfter } from "./BeforeAfter";
import { StepIndicator } from "./SelectionStep";
import {
  PHOTO_TEMPLATES,
  PHOTO_FILTERS,
  STICKERS,
  TEMPLATE_SIZES,
  getPhotoTemplate,
  getPhotoSlotRect,
  drawPhotoTemplate,
  type PhotoFilter,
  type PhotoTemplate,
  type StickerId,
  type TemplateSize,
  type TemplateTexts,
  type PhotoSlotState,
  type TextSlot,
} from "@/lib/photo-templates";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { getTool } from "@/lib/tools";
import { useJobRunner } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";

const TEMPLATE_TOOL = getTool("img-template")!;
const TEMPLATE_STEPS = ["上傳照片", "選套版與編輯", "匯出完成"];

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; planSlug: string; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }
interface PublicPhotoTemplates {
  enabled: boolean;
  pricePoints: number;
  templates: { id: string; name: string }[];
}

const SLOT_LABEL: Record<TextSlot, string> = {
  eyebrow: "眉標（地點／分類）",
  headline: "標題",
  caption: "內文",
  datestamp: "日期戳",
};

const SLOT_MAX: Record<TextSlot, number> = {
  eyebrow: 24,
  headline: 20,
  caption: 60,
  datestamp: 12,
};

function usedSlots(template: PhotoTemplate): TextSlot[] {
  const found: TextSlot[] = [];
  for (const layer of template.layers) {
    if (layer.type === "text" && "slot" in layer && !found.includes(layer.slot)) found.push(layer.slot);
  }
  return found;
}

export function PhotoTemplateWorkspace() {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const [templateId, setTemplateId] = useState("minimal");
  const [size, setSize] = useState<TemplateSize>("story");
  const [texts, setTexts] = useState<TemplateTexts>(PHOTO_TEMPLATES[0].defaults);
  const [photoSlot, setPhotoSlot] = useState<PhotoSlotState>({ zoom: 1, offsetX: 0, offsetY: 0, filter: "none" });
  const [stickers, setStickers] = useState<(StickerId | null | undefined)[]>([]);
  const [format, setFormat] = useState<"png" | "jpg">("png");
  const [quality, setQuality] = useState(90);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState<PublicPhotoTemplates | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [isFreeTrial, setIsFreeTrial] = useState(false);

  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "img-template" ? runnerJob : null;
  const running = myJob?.status === "running";
  const displayError = error || (myJob?.status === "failed" ? myJob.error ?? "" : "");
  const resultBlob = myJob?.status === "completed" ? myJob.results[0]?.blob ?? null : null;
  const resultUrl = useMemo(() => (resultBlob ? URL.createObjectURL(resultBlob) : null), [resultBlob]);
  const result = resultBlob && resultUrl ? { blob: resultBlob, url: resultUrl } : null;
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!myJob) return;
    if (myJob.status === "running") { setStep((s) => (s === 1 ? 2 : s)); return; }
    if (myJob.status === "completed" && restoredKeyRef.current !== myJob.key) {
      restoredKeyRef.current = myJob.key;
      setStep(3);
    }
  }, [myJob]);

  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; offsetX: number; offsetY: number } | null>(null);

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
      .then((d) => d?.photoTemplates && setSettings(d.photoTemplates))
      .catch(() => {});
  }, []);

  const template = getPhotoTemplate(templateId) ?? PHOTO_TEMPLATES[0];
  // 管理員關掉的套版不顯示；目前選的被關掉時自動換回第一個開啟的。
  const visibleTemplates = useMemo(() => {
    if (!settings) return PHOTO_TEMPLATES;
    const active = new Set(settings.templates.map((t) => t.id));
    const list = PHOTO_TEMPLATES.filter((t) => active.has(t.id));
    return list.length ? list : PHOTO_TEMPLATES;
  }, [settings]);
  useEffect(() => {
    if (settings && !visibleTemplates.some((t) => t.id === templateId)) {
      const first = visibleTemplates[0];
      setTemplateId(first.id);
      setTexts(first.defaults);
      setPhotoSlot((s) => ({ ...s, filter: first.defaultFilter }));
      setStickers([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, visibleTemplates]);

  const featureDisabled = settings !== null && !settings.enabled;
  const isPro = me?.canProMode ?? false;
  const baseCost = settings?.pricePoints ?? TEMPLATE_TOOL.creditCost;
  const rawCost = isFreeTrial ? 0 : (isPro ? baseCost : baseCost * 5);
  const memberPricing = useMemo(() => applyMemberPricing({ planSlug: me?.planSlug ?? "free", baseCost: rawCost, birthdayToday: me?.isBirthdayToday ?? false, birthdayUsesLeft: me?.birthdayUsesLeft ?? 0 }), [me, rawCost]);
  const cost = memberPricing.finalCost;
  const memberNote = memberPricing.note;
  const slots = useMemo(() => usedSlots(template), [template]);

  function loadFile(f: File) {
    const maxMb = me?.maxFileSizeMb ?? 50;
    if (f.size > maxMb * 1024 * 1024) {
      setError(`檔案超過 ${maxMb}MB 上限`);
      return;
    }
    setFile(f); dismissJob(); setError("");
    const url = URL.createObjectURL(f);
    setOriginalUrl(url);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
      setStep(2);
    };
    img.src = url;
  }

  function resetAll() {
    setFile(null); dismissJob(); setError(""); setOriginalUrl(null);
    imgRef.current = null;
    setStep(1);
  }

  function pickTemplate(t: PhotoTemplate) {
    setTemplateId(t.id);
    setTexts(t.defaults);
    setPhotoSlot((s) => ({ ...s, filter: t.defaultFilter, zoom: 1, offsetX: 0, offsetY: 0 }));
    setStickers([]);
  }

  function setText(slot: TextSlot, value: string) {
    setTexts((prev) => ({ ...prev, [slot]: value }));
  }

  // 即時預覽：同一支 drawPhotoTemplate，預覽即最終版（縮小尺寸）。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || step < 2) return;
    const dims = TEMPLATE_SIZES[size];
    const scale = size === "story" ? 360 / dims.width : 480 / dims.width;
    canvas.width = Math.round(dims.width * scale);
    canvas.height = Math.round(dims.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawPhotoTemplate(ctx, {
      template,
      size,
      photo: imgRef.current,
      texts,
      photoSlot,
      stickers,
      showSafeZone,
    });
  }, [step, template, size, texts, photoSlot, stickers, showSafeZone, imgSize]);

  function canvasPos(e: React.PointerEvent): { x: number; y: number } {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function onPointerDown(e: React.PointerEvent) {
    if (step !== 2 || !imgRef.current) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = canvasPos(e);
    const canvas = canvasRef.current!;
    const slot = getPhotoSlotRect(template, canvas.width, canvas.height);
    if (p.x >= slot.x && p.x <= slot.x + slot.w && p.y >= slot.y && p.y <= slot.y + slot.h) {
      dragRef.current = { startX: p.x, startY: p.y, offsetX: photoSlot.offsetX, offsetY: photoSlot.offsetY };
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag || !imgRef.current) return;
    const canvas = canvasRef.current!;
    const slot = getPhotoSlotRect(template, canvas.width, canvas.height);
    const p = canvasPos(e);
    // 往右拖照片 → 照片往右移 → offsetX 變小（coverPhotoRect 以 -offsetX 換算）。
    setPhotoSlot((s) => ({
      ...s,
      offsetX: Math.min(0.5, Math.max(-0.5, drag.offsetX - (p.x - drag.startX) / slot.w)),
      offsetY: Math.min(0.5, Math.max(-0.5, drag.offsetY - (p.y - drag.startY) / slot.h)),
    }));
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  async function generateFinal() {
    if (featureDisabled) { setError("照片套版功能目前暫停開放"); return; }
    if (!file || !imgRef.current) { setError("請先上傳圖片"); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    let jid: string | null = null;
    let charged = cost;
    const dims = TEMPLATE_SIZES[size];
    const ext = format === "png" ? "png" : "jpg";
    const outName = file.name.replace(/\.[^.]+$/, "") + `_template_${template.id}_${size}.${ext}`;
    const templateSnapshot = template;
    const textsSnapshot = { ...texts };
    const slotSnapshot = { ...photoSlot };
    const stickersSnapshot = [...stickers];
    const sizeSnapshot = size;
    const formatSnapshot = format;
    const qualitySnapshot = quality;
    const img = imgRef.current;
    const promise = startJob({
      toolId: "img-template",
      toolName: TEMPLATE_TOOL.name,
      returnUrl: window.location.pathname,
      inputNames: [file.name],
      execute: async (report) => {
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: "img-template", inputNames: [file.name], inputSize: file.size, params: { template: templateSnapshot.id, size: sizeSnapshot, format: formatSnapshot, filter: slotSnapshot.filter, zoom: slotSnapshot.zoom } })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        report(20, "套版渲染中…");
        // 匯出前等字體載入完成，否則標題會掉回系統字。
        if (typeof document !== "undefined" && document.fonts) {
          await document.fonts.ready;
        }
        const canvas = document.createElement("canvas");
        canvas.width = dims.width;
        canvas.height = dims.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("無法建立畫布");
        drawPhotoTemplate(ctx, {
          template: templateSnapshot,
          size: sizeSnapshot,
          photo: img,
          texts: textsSnapshot,
          photoSlot: slotSnapshot,
          stickers: stickersSnapshot,
          showSafeZone: false,
        });
        report(80, "編碼圖片…");
        const mime = formatSnapshot === "png" ? "image/png" : "image/jpeg";
        const blob = await new Promise<Blob>((res, rej) =>
          canvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), mime, qualitySnapshot / 100),
        );
        report(100, "套版已完成");
        return { outs: [{ name: outName, blob }] };
      },
    });
    if (!promise) { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    promise.then(({ outs }) => {
      if (jid) {
        fetch("/api/jobs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: jid, status: "completed", outputNames: [outName], outputSize: outs.reduce((a, o) => a + o.blob.size, 0) })
        });
        setMe((m) => (m ? { ...m, balance: m.balance - charged } : m));
      }
      setStep(3);
    }).catch(async (e) => {
      const message = e instanceof Error ? e.message : "生成失敗";
      setError(message);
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
          <StepIndicator current={step} steps={TEMPLATE_STEPS} />
          {featureDisabled && (
            <div className="mt-4 flex gap-2.5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
              <div className="flex-1">照片套版功能目前暫停開放（管理員設定），請稍後再試。</div>
            </div>
          )}
          {step === 1 ? (
            <>
              <div className="mt-4 flex items-center justify-between">
                <h3 className="text-base font-black text-[#0F172A]">步驟 1：上傳照片</h3>
                <span className="rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-[10px] font-black text-[#0284C7]">瀏覽器端處理</span>
              </div>
              <p className="mt-1 text-xs text-[#475569] font-medium">上傳自己的照片，套用 IG 生活風格模板，匯出 1080×1920 限時動態或 1080×1080 貼文。照片只在你的瀏覽器裡處理，不會上傳到伺服器。</p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
                <UploadCloud className="h-12 w-12 text-[#0284C7]" />
                <span className="mt-3 text-sm font-black text-[#0F172A]">上傳要套版的照片</span>
                <span className="text-xs text-[#64748B] mt-0.5">支援 JPG / PNG / WebP</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
              </label>
              <div className="mt-5">
                <h4 className="text-sm font-black text-[#0F172A]">5 種生活風格套版（兩種尺寸都適用）</h4>
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {PHOTO_TEMPLATES.map((t) => (
                    <div key={t.id} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                      <div className="text-sm font-black text-[#0F172A]">{t.name}</div>
                      <div className="mt-0.5 text-xs font-medium leading-relaxed text-[#475569]">{t.style}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <h3 className="mt-4 text-base font-black text-[#0F172A]">
                {step === 2 ? "步驟 2：選套版、改文字、調照片" : "步驟 3：完成"}
              </h3>
              <p className="mt-1 text-xs font-medium text-[#475569]">
                {step === 2
                  ? "點套版即時換裝；直接拖曳照片移動位置，滑桿調整縮放。下面看到的就是匯出後的樣子。"
                  : "套版已匯出，點數已扣除。"}
              </p>
              <div className="relative mt-4 flex justify-center overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-inner">
                <canvas
                  ref={canvasRef}
                  className="block max-h-[560px] w-auto max-w-full cursor-move rounded-lg"
                  style={{ touchAction: "none" }}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                />
              </div>
              {file && <p className="mt-2.5 text-xs font-bold text-[#475569]">{file.name} · {formatBytes(file.size)} · {imgSize.w}×{imgSize.h} → {TEMPLATE_SIZES[size].width}×{TEMPLATE_SIZES[size].height}</p>}
              {step === 2 && (
                <>
                  <div className="mt-4">
                    <span className="mb-1.5 block text-xs font-black text-[#0F172A]">套版</span>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {visibleTemplates.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => pickTemplate(t)}
                          className={`min-h-11 rounded-xl border-2 px-2 py-2 text-xs font-black transition ${templateId === t.id ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"}`}
                        >
                          {t.name}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">{template.style}。{template.description}</p>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={generateFinal}
                      disabled={running || featureDisabled}
                      className="btn-shine flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 hover:bg-[#0369A1] disabled:opacity-40"
                    >
                      {running ? (
                        <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> 匯出中…</span>
                      ) : cost === 0 ? `匯出 ${format === "png" ? "PNG" : "JPG"}（免費）` : `匯出 ${format === "png" ? "PNG" : "JPG"}（消耗 ${cost} 點）`}
                    </button>
                    <button
                      type="button"
                      onClick={resetAll}
                      className="flex min-h-11 items-center rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      換一張照片
                    </button>
                  </div>
                </>
              )}
              {step === 3 && (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="flex min-h-11 items-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <RotateCcw className="h-4 w-4" /> 回去繼續調整
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {displayError && (
          <div className="flex gap-2.5 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-sm font-bold text-red-800">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">{displayError}</div>
          </div>
        )}

        {result && step === 3 && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              套版已匯出（{formatBytes(result.blob.size)} · {TEMPLATE_SIZES[size].width}×{TEMPLATE_SIZES[size].height}）
            </div>
            {originalUrl && (
              <div className="mt-3.5">
                <BeforeAfter beforeUrl={originalUrl} afterUrl={result.url} beforeLabel="原圖" afterLabel="套版後" />
              </div>
            )}
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, (myJob?.inputNames[0] ?? file?.name ?? "image").replace(/\.[^.]+$/, "") + `_template_${template.id}_${size}.${format}`)}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0284C7] px-5 py-2.5 text-xs font-black text-white hover:bg-[#0369A1] transition shadow-xs"
              >
                <Download className="h-4 w-4" /> 下載成品
              </button>
            </div>
          </div>
        )}
      </div>

      <aside className="space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <LayoutTemplate className="h-4 w-4 text-[#0284C7]" />
            尺寸
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(TEMPLATE_SIZES) as TemplateSize[]).map((s) => (
              <button
                key={s}
                type="button"
                disabled={!file}
                onClick={() => setSize(s)}
                className={`min-h-11 rounded-xl border-2 px-3 py-2 text-xs font-black transition ${size === s ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"} disabled:opacity-40`}
              >
                {TEMPLATE_SIZES[s].label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
            <input type="checkbox" checked={showSafeZone} disabled={!file} onChange={(e) => setShowSafeZone(e.target.checked)} className="h-4 w-4 accent-[#0284C7]" />
            顯示 IG 安全區（只在預覽出現，不會匯出）
          </label>
        </div>

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <Type className="h-4 w-4 text-[#0284C7]" />
            文字
          </h3>
          {slots.length === 0 && <p className="text-xs font-medium text-[#64748B]">此套版沒有可編輯的文字欄位。</p>}
          {slots.map((slot) => (
            <div key={slot}>
              <label className="mb-1 block text-xs font-black text-[#0F172A]">{SLOT_LABEL[slot]}</label>
              <input
                value={texts[slot]}
                disabled={!file}
                maxLength={SLOT_MAX[slot]}
                onChange={(e) => setText(slot, e.target.value)}
                placeholder={PHOTO_TEMPLATES[0].defaults[slot] || "（留空不顯示）"}
                className="w-full rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-2.5 min-h-11 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7] disabled:opacity-40"
              />
            </div>
          ))}
        </div>

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <ImageIcon className="h-4 w-4 text-[#0284C7]" />
            照片調整
          </h3>
          <div>
            <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
              <span>縮放</span>
              <span className="text-[#0284C7]">{photoSlot.zoom.toFixed(2)}x</span>
            </div>
            <input type="range" min={1} max={2.5} step={0.05} value={photoSlot.zoom} disabled={!file} onChange={(e) => setPhotoSlot((s) => ({ ...s, zoom: Number(e.target.value) }))} className="w-full accent-[#0284C7]" />
            <p className="mt-1 text-[11px] font-medium text-[#64748B]">也可以直接拖曳預覽裡的照片移動位置。</p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-black text-[#0F172A]">濾鏡</label>
            <div className="flex flex-wrap gap-2">
              {PHOTO_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  disabled={!file}
                  onClick={() => setPhotoSlot((s) => ({ ...s, filter: f.id as PhotoFilter }))}
                  className={`min-h-11 rounded-xl border-2 px-3 py-2 text-xs font-bold transition ${photoSlot.filter === f.id ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"} disabled:opacity-40`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </div>
          {template.stickerSpots.length > 0 && (
            <div>
              <span className="mb-1 block text-xs font-black text-[#0F172A]">貼紙</span>
              {template.stickerSpots.map((spot, i) => (
                <div key={i} className="mt-1.5 flex items-center gap-2">
                  <span className="text-xs font-bold text-[#475569]">位置 {i + 1}</span>
                  <select
                    value={stickers[i] === undefined ? "__default" : stickers[i] === null ? "__none" : stickers[i]}
                    disabled={!file}
                    onChange={(e) => {
                      const v = e.target.value;
                      setStickers((prev) => {
                        const next = [...prev];
                        next[i] = v === "__default" ? undefined : v === "__none" ? null : (v as StickerId);
                        return next;
                      });
                    }}
                    className="min-h-11 flex-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-2 py-2 text-xs font-bold text-[#0F172A] outline-none focus:border-[#0284C7] disabled:opacity-40"
                  >
                    <option value="__default">套版預設</option>
                    <option value="__none">不放貼紙</option>
                    {STICKERS.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-black text-[#0F172A]">匯出格式</label>
            <div className="flex gap-2">
              {(["png", "jpg"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={!file}
                  onClick={() => setFormat(f)}
                  className={`min-h-11 flex-1 rounded-xl border-2 px-3 py-2 text-xs font-black transition ${format === f ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"} disabled:opacity-40`}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
            {format === "jpg" && (
              <div className="mt-2">
                <div className="flex justify-between text-xs font-bold text-[#0F172A] mb-1">
                  <span>JPG 品質</span>
                  <span className="text-[#0284C7]">{quality}%</span>
                </div>
                <input type="range" min={50} max={100} value={quality} disabled={!file} onChange={(e) => setQuality(Number(e.target.value))} className="w-full accent-[#0284C7]" />
              </div>
            )}
          </div>
          <div className="border-t border-[#F1F5F9] pt-3 text-xs space-y-1.5">
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>任務點數</span>
              <span className="font-black text-[#0284C7]">{me ? `${cost} 點` : "登入後顯示"}</span>
            </div>
            {memberNote && (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs font-bold text-amber-800 border border-amber-200">{memberNote}</p>
            )}
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>目前餘額</span>
              <span className="font-black text-[#0F172A]">{me ? `${me.balance} 點` : "未登入"}</span>
            </div>
          </div>
          <p className="flex items-start gap-1.5 text-[11px] font-medium leading-relaxed text-[#64748B]">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0284C7]" />
            預覽與匯出用同一支繪製程式，所見即所得；安全區虛線只出現在預覽，不會匯進成品。
          </p>
        </div>
      </aside>
    </div>
  );
}
