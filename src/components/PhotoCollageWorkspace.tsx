// 照片拼貼工作區（專用）：上傳多張照片 → 選拼貼套版／編輯文字 →
// 預覽確認 → 匯出 PNG/JPG（標準 1080×1920 或 1080×1080，也可選高畫質 2K）。
// 與照片套版工作區同一套流程：預覽與匯出共用同一支 drawPhotoCollage，
// 所見即所得；點數只在成功匯出時才扣。全部瀏覽器端執行，照片不上傳
// 伺服器；不使用 AI，沒有 AI 標示。
// 計費：首張 basePricePoints 點，之後每多一張照片加 perPhotoPoints 點
// （collagePrice），再走會員價 pipeline（免費體驗／非 PRO ×5／生日／會員日）。
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { UploadCloud, Download, Loader2, CheckCircle2, AlertTriangle, RotateCcw, LayoutTemplate, Type, Image as ImageIcon, Sparkles, X, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { BeforeAfter } from "./BeforeAfter";
import { StepIndicator } from "./SelectionStep";
import {
  COLLAGE_TEMPLATES,
  COLLAGE_EXPORT_QUALITY,
  collagePrice,
  templatesForCount,
  getCollageTemplate,
  getCollageExportDims,
  defaultCollageTexts,
  drawPhotoCollage,
  type CollageExportQuality,
  type CollageTemplate,
  type CollageTexts,
  type CollageTextSlot,
} from "@/lib/photo-collage";
import { PHOTO_FILTERS, TEMPLATE_SIZES, type PhotoFilter, type TemplateSize } from "@/lib/photo-templates";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import { getTool } from "@/lib/tools";
import { useJobRunner } from "./JobRunner";
import { applyMemberPricing } from "@/lib/membership";

const COLLAGE_TOOL = getTool("img-collage-monthly")!;
const COLLAGE_STEPS = ["上傳照片", "選套版與編輯", "匯出完成"];
const MAX_PHOTOS = 20;

interface Me { balance: number; canProMode: boolean; maxFileSizeMb: number; planSlug: string; isBirthdayToday?: boolean; birthdayUsesLeft?: number; }
interface PublicPhotoCollage {
  enabled: boolean;
  basePricePoints: number;
  perPhotoPoints: number;
  templates: { id: string; name: string }[];
}

interface CollagePhoto {
  file: File;
  url: string;
  img: HTMLImageElement;
  w: number;
  h: number;
}

const SLOT_LABEL: Record<CollageTextSlot, string> = {
  month: "月份（例如 12月）",
  year: "年份",
  caption: "註解（可留空）",
};

const SLOT_MAX: Record<CollageTextSlot, number> = {
  month: 8,
  year: 6,
  caption: 40,
};

function usedSlots(template: CollageTemplate): CollageTextSlot[] {
  const found: CollageTextSlot[] = [];
  for (const layer of template.layers) {
    if (layer.type === "text" && "slot" in layer && !found.includes(layer.slot)) found.push(layer.slot);
  }
  return found;
}

export function PhotoCollageWorkspace() {
  const [step, setStep] = useState(1);
  const [photos, setPhotos] = useState<CollagePhoto[]>([]);
  const [templateId, setTemplateId] = useState("recap-16");
  const [size, setSize] = useState<TemplateSize>("story");
  const [texts, setTexts] = useState<CollageTexts>(defaultCollageTexts());
  const [filter, setFilter] = useState<PhotoFilter>("fade");
  const [format, setFormat] = useState<"png" | "jpg">("png");
  const [quality, setQuality] = useState(90);
  // 匯出畫質：預設標準 1080（手機也穩）；高畫質 2K 邊長兩倍、檔案較大，畫質不加價。
  const [exportQuality, setExportQuality] = useState<CollageExportQuality>("standard");
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState<PublicPhotoCollage | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [isFreeTrial, setIsFreeTrial] = useState(false);
  const [lastOutName, setLastOutName] = useState("");

  const { job: runnerJob, startJob, dismissJob } = useJobRunner();
  const myJob = runnerJob?.toolId === "img-collage-monthly" ? runnerJob : null;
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

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragIndexRef = useRef<number | null>(null);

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
      .then((d) => d?.photoCollage && setSettings(d.photoCollage))
      .catch(() => {});
  }, []);

  const template = getCollageTemplate(templateId) ?? COLLAGE_TEMPLATES[0];
  // 管理員關掉的套版不顯示；目前選的被關掉時自動換回第一個開啟的。
  const visibleTemplates = useMemo(() => {
    if (!settings) return COLLAGE_TEMPLATES;
    const active = new Set(settings.templates.map((t) => t.id));
    const list = COLLAGE_TEMPLATES.filter((t) => active.has(t.id));
    return list.length ? list : COLLAGE_TEMPLATES;
  }, [settings]);

  const photoCount = photos.length;
  const fittingVisible = useMemo(() => {
    const fitting = new Set(templatesForCount(photoCount).map((t) => t.id));
    return visibleTemplates.filter((t) => fitting.has(t.id));
  }, [photoCount, visibleTemplates]);

  // 張數改變、目前套版不再合用時，自動換成第一個合用的套版並重設文字。
  useEffect(() => {
    if (photoCount === 0) return;
    if (!fittingVisible.some((t) => t.id === templateId)) {
      const first = fittingVisible[0];
      if (first) {
        setTemplateId(first.id);
        setTexts(first.defaults);
        setFilter(first.defaultFilter);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoCount, fittingVisible, templateId]);

  // 管理員關掉目前選的套版時，換成第一個合用（或第一個開啟）的套版。
  useEffect(() => {
    if (settings && !visibleTemplates.some((t) => t.id === templateId)) {
      const first = fittingVisible[0] ?? visibleTemplates[0];
      if (first) {
        setTemplateId(first.id);
        setTexts(first.defaults);
        setFilter(first.defaultFilter);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, visibleTemplates]);

  const featureDisabled = settings !== null && !settings.enabled;
  const isPro = me?.canProMode ?? false;
  const basePrice = settings?.basePricePoints ?? 12;
  const perPhotoPrice = settings?.perPhotoPoints ?? 2;
  const baseCost = collagePrice(photoCount, basePrice, perPhotoPrice);
  const rawCost = isFreeTrial ? 0 : (isPro ? baseCost : baseCost * 5);
  const memberPricing = useMemo(() => applyMemberPricing({ planSlug: me?.planSlug ?? "free", baseCost: rawCost, birthdayToday: me?.isBirthdayToday ?? false, birthdayUsesLeft: me?.birthdayUsesLeft ?? 0 }), [me, rawCost]);
  const cost = memberPricing.finalCost;
  const memberNote = memberPricing.note;
  const slots = useMemo(() => usedSlots(template), [template]);
  const exportDims = useMemo(() => getCollageExportDims(size, exportQuality), [size, exportQuality]);
  // 各模板支援的照片張數（合用張數提示用，隨模板清單自動更新）。
  const supportedCounts = useMemo(
    () => [...new Set(COLLAGE_TEMPLATES.flatMap((t) => t.photoCounts))].sort((a, b) => a - b),
    [],
  );
  const totalBytes = useMemo(() => photos.reduce((a, p) => a + p.file.size, 0), [photos]);

  function addFiles(list: File[]) {
    const maxMb = me?.maxFileSizeMb ?? 50;
    if (photos.length >= MAX_PHOTOS) {
      setError(`最多上傳 ${MAX_PHOTOS} 張照片`);
      return;
    }
    const room = MAX_PHOTOS - photos.length;
    const picked = list.slice(0, room);
    if (list.length > room) setError(`最多上傳 ${MAX_PHOTOS} 張照片，只加入前 ${room} 張`);
    else setError("");
    dismissJob();
    for (const f of picked) {
      if (f.size > maxMb * 1024 * 1024) {
        setError(`「${f.name}」超過 ${maxMb}MB 上限`);
        continue;
      }
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        setPhotos((prev) => {
          if (prev.length >= MAX_PHOTOS) { URL.revokeObjectURL(url); return prev; }
          return [...prev, { file: f, url, img, w: img.naturalWidth, h: img.naturalHeight }];
        });
        setStep((s) => (s === 1 ? 2 : s));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setError(`「${f.name}」無法讀取，請換一張圖片`);
      };
      img.src = url;
    }
  }

  function removePhoto(index: number) {
    setPhotos((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.url);
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) setStep(1);
      return next;
    });
    dismissJob();
    setError("");
  }

  function movePhoto(from: number, to: number) {
    if (to < 0 || to >= photos.length || from === to) return;
    setPhotos((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }

  function resetAll() {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    dismissJob();
    setError("");
    setStep(1);
  }

  function pickTemplate(t: CollageTemplate) {
    setTemplateId(t.id);
    setTexts(t.defaults);
    setFilter(t.defaultFilter);
  }

  function setText(slot: CollageTextSlot, value: string) {
    setTexts((prev) => ({ ...prev, [slot]: value }));
  }

  // 即時預覽：同一支 drawPhotoCollage，預覽即最終版（縮小尺寸）。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || step < 2) return;
    const dims = TEMPLATE_SIZES[size];
    const scale = size === "story" ? 360 / dims.width : 480 / dims.width;
    canvas.width = Math.round(dims.width * scale);
    canvas.height = Math.round(dims.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawPhotoCollage(ctx, {
      template,
      size,
      photos: photos.map((p) => p.img),
      texts,
      filter,
      showSafeZone,
    });
  }, [step, template, size, texts, filter, showSafeZone, photos]);

  async function generateFinal() {
    if (featureDisabled) { setError("照片拼貼功能目前暫停開放"); return; }
    if (photoCount === 0) { setError("請先上傳照片"); return; }
    if (fittingVisible.length === 0) { setError(`目前 ${photoCount} 張照片沒有合用的套版，請增減照片張數`); return; }
    if (me && me.balance < cost) {
      setError(`點數不足：需要 ${cost} 點，目前餘額 ${me.balance} 點`);
      return;
    }
    if (runnerJob?.status === "running") { setError("已有任務進行中，請等它完成再開始新的工作"); return; }
    setError("");
    let jid: string | null = null;
    let charged = cost;
    const ext = format === "png" ? "png" : "jpg";
    const firstName = photos[0].file.name;
    const outName = firstName.replace(/\.[^.]+$/, "") + `_collage_${template.id}_${size}${exportQuality === "high" ? "_2k" : ""}.${ext}`;
    setLastOutName(outName);
    const templateSnapshot = template;
    const textsSnapshot = { ...texts };
    const filterSnapshot = filter;
    const sizeSnapshot = size;
    const formatSnapshot = format;
    const qualitySnapshot = quality;
    const exportQualitySnapshot = exportQuality;
    const imgsSnapshot = photos.map((p) => p.img);
    const inputNames = photos.map((p) => p.file.name);
    const promise = startJob({
      toolId: "img-collage-monthly",
      toolName: COLLAGE_TOOL.name,
      returnUrl: window.location.pathname,
      inputNames,
      execute: async (report) => {
        // 先在本機渲染＋編碼，成功後才建立伺服器任務（才扣點）：渲染或
        // 編碼失敗時還沒有任務、完全不扣點。2K 畫布較吃記憶體，失敗時
        // 明講原因並請使用者改用標準畫質，不要只說「編碼失敗」。
        report(20, "拼貼渲染中…");
        // 匯出前等字體載入完成，否則月份大字會掉回系統字。
        if (typeof document !== "undefined" && document.fonts) {
          await document.fonts.ready;
        }
        const exportDimsSnapshot = getCollageExportDims(sizeSnapshot, exportQualitySnapshot);
        let blob: Blob;
        try {
          const canvas = document.createElement("canvas");
          canvas.width = exportDimsSnapshot.width;
          canvas.height = exportDimsSnapshot.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("無法建立畫布");
          drawPhotoCollage(ctx, {
            template: templateSnapshot,
            size: sizeSnapshot,
            photos: imgsSnapshot,
            texts: textsSnapshot,
            filter: filterSnapshot,
            showSafeZone: false,
          });
          report(80, "編碼圖片…");
          const mime = formatSnapshot === "png" ? "image/png" : "image/jpeg";
          const encoded = await new Promise<Blob | null>((res) =>
            canvas.toBlob((b) => res(b), mime, qualitySnapshot / 100),
          );
          if (!encoded) throw new Error("編碼失敗");
          blob = encoded;
        } catch (e) {
          if (exportQualitySnapshot === "high") {
            throw new Error("高畫質 2K 匯出失敗（裝置記憶體不足），沒有扣點；請改用標準 1080 畫質再匯出一次");
          }
          throw new Error(e instanceof Error ? e.message : "匯出失敗，請再試一次");
        }
        if (me) {
          const res = await fetch("/api/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: "img-collage-monthly", inputNames, inputSize: totalBytes, params: { template: templateSnapshot.id, size: sizeSnapshot, format: formatSnapshot, photoCount, filter: filterSnapshot, exportQuality: exportQualitySnapshot, quality: qualitySnapshot } })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "建立任務失敗");
          jid = data.job.id;
          charged = data.creditsCharged ?? cost;
        }
        report(100, "拼貼已完成");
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

  const exportDisabled = running || featureDisabled || photoCount === 0 || fittingVisible.length === 0;

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
          <StepIndicator current={step} steps={COLLAGE_STEPS} />
          {featureDisabled && (
            <div className="mt-4 flex gap-2.5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
              <div className="flex-1">照片拼貼功能目前暫停開放（管理員設定），請稍後再試。</div>
            </div>
          )}
          {step === 1 ? (
            <>
              <div className="mt-4 flex items-center justify-between">
                <h3 className="text-base font-black text-[#0F172A]">步驟 1：上傳照片</h3>
                <span className="rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-[10px] font-black text-[#0284C7]">瀏覽器端處理</span>
              </div>
              <p className="mt-1 text-xs text-[#475569] font-medium">上傳多張自己的照片，套用拼貼模板（月報宮格、四格／六格／九宮格、雙拼、主角大圖、底片條、拍立得），匯出 1080×1920 限時動態或 1080×1080 貼文，也可選高畫質 2K（2160×3840／2160×2160，畫質不加價）。照片只在你的瀏覽器裡處理，不會上傳到伺服器。計費：首張 {basePrice} 點，之後每多一張照片加 {perPhotoPrice} 點（例如 16 張照片共 {collagePrice(16, basePrice, perPhotoPrice)} 點）。</p>
              <label className="mt-5 flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] p-12 text-center hover:border-[#0284C7] bg-[#F8FAFC] transition">
                <UploadCloud className="h-12 w-12 text-[#0284C7]" />
                <span className="mt-3 text-sm font-black text-[#0F172A]">上傳要拼貼的照片（可多選，最多 {MAX_PHOTOS} 張）</span>
                <span className="text-xs text-[#64748B] mt-0.5">支援 JPG / PNG / WebP</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = e.target.files ? Array.from(e.target.files) : [];
                    if (files.length) addFiles(files);
                    e.target.value = "";
                  }}
                />
              </label>
              <div className="mt-5">
                <h4 className="text-sm font-black text-[#0F172A]">{COLLAGE_TEMPLATES.length} 種拼貼套版（兩種尺寸都適用）</h4>
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {COLLAGE_TEMPLATES.map((t) => (
                    <div key={t.id} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-black text-[#0F172A]">{t.name}</div>
                        <span className="shrink-0 rounded-full bg-[#E0F2FE] px-2 py-0.5 text-[10px] font-black text-[#0284C7]">需 {t.photoCounts[0]} 張</span>
                      </div>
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
                  ? "點套版即時換裝；拖曳縮圖或用箭頭調整照片順序，順序就是拼貼裡的格子順序。下面看到的就是匯出後的樣子。"
                  : "拼貼已匯出，點數已扣除。"}
              </p>

              {/* 縮圖列：移除＋拖曳排序＋左右箭頭 */}
              {step === 2 && (
                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-black text-[#0F172A]">照片順序（{photoCount} / {MAX_PHOTOS} 張）</span>
                    <label className="flex min-h-11 cursor-pointer items-center gap-1 rounded-xl border-2 border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]">
                      <Plus className="h-4 w-4" /> 加入更多照片
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const files = e.target.files ? Array.from(e.target.files) : [];
                          if (files.length) addFiles(files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex min-w-0 gap-2 overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                    {photos.map((p, i) => (
                      <div
                        key={p.url}
                        draggable
                        onDragStart={(e) => { dragIndexRef.current = i; e.dataTransfer.effectAllowed = "move"; }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => { if (dragIndexRef.current !== null) { movePhoto(dragIndexRef.current, i); dragIndexRef.current = null; } }}
                        onDragEnd={() => { dragIndexRef.current = null; }}
                        className="relative w-20 shrink-0 cursor-grab rounded-xl border-2 border-white bg-white shadow-sm active:cursor-grabbing"
                      >
                        <img src={p.url} alt={p.file.name} className="h-20 w-20 rounded-lg object-cover" draggable={false} />
                        <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-black text-white">{i + 1}</span>
                        <button
                          type="button"
                          aria-label={`移除第 ${i + 1} 張照片`}
                          onClick={() => removePhoto(i)}
                          className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-white shadow hover:bg-red-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                        <div className="flex gap-1 p-1">
                          <button
                            type="button"
                            aria-label={`第 ${i + 1} 張照片往左移`}
                            disabled={i === 0}
                            onClick={() => movePhoto(i, i - 1)}
                            className="flex h-6 flex-1 items-center justify-center rounded-md bg-[#F1F5F9] text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-30"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`第 ${i + 1} 張照片往右移`}
                            disabled={i === photos.length - 1}
                            onClick={() => movePhoto(i, i + 1)}
                            className="flex h-6 flex-1 items-center justify-center rounded-md bg-[#F1F5F9] text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-30"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">拖曳縮圖可調順序；手機上請用每張照片下方的 ← → 按鈕。</p>
                </div>
              )}

              <div className="relative mt-4 flex justify-center overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-inner">
                <canvas
                  ref={canvasRef}
                  className="block max-h-[560px] w-auto max-w-full rounded-lg"
                />
              </div>
              {photos.length > 0 && <p className="mt-2.5 text-xs font-bold text-[#475569]">{photoCount} 張照片 · 合計 {formatBytes(totalBytes)} → {exportDims.width}×{exportDims.height}{exportQuality === "high" ? "（高畫質 2K）" : ""}</p>}
              {step === 2 && (
                <>
                  <div className="mt-4">
                    <span className="mb-1.5 block text-xs font-black text-[#0F172A]">套版</span>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {visibleTemplates.map((t) => {
                        const fits = t.photoCounts.includes(photoCount);
                        const selected = templateId === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={!fits}
                            onClick={() => pickTemplate(t)}
                            className={`min-h-11 rounded-xl border-2 px-2 py-2 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-40 ${selected ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"}`}
                          >
                            {t.name}
                            {!fits && <span className="mt-0.5 block text-[10px] font-bold text-[#64748B]">需 {t.photoCounts[0]} 張</span>}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">{template.style}。{template.description}</p>
                    {fittingVisible.length === 0 && photoCount > 0 && (
                      <p className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs font-bold text-amber-800">目前 {photoCount} 張照片沒有合用的套版（合用的張數：{supportedCounts.join("、")} 張），請增減照片張數。</p>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] px-4 py-3">
                    <span className="text-sm font-black text-[#0F172A]">已選 {photoCount} 張，共 {cost} 點</span>
                    <span className="text-right text-xs font-bold text-[#475569]">基礎價 {baseCost} 點<br />（首張 {basePrice} 點，每多一張 +{perPhotoPrice} 點）</span>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={generateFinal}
                      disabled={exportDisabled}
                      className="btn-shine flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 hover:bg-[#0369A1] disabled:opacity-40"
                    >
                      {running ? (
                        <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> 匯出中…</span>
                      ) : cost === 0 ? `匯出 ${format === "png" ? "PNG" : "JPG"}（免費）` : `匯出 ${format === "png" ? "PNG" : "JPG"}（共 ${cost} 點）`}
                    </button>
                    <button
                      type="button"
                      onClick={resetAll}
                      className="flex min-h-11 items-center rounded-xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      重新上傳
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

        {result && step === 3 && photos.length > 0 && (
          <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex items-center gap-2 font-black text-emerald-800">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              拼貼已匯出（{formatBytes(result.blob.size)} · {exportDims.width}×{exportDims.height}{exportQuality === "high" ? "（高畫質 2K）" : ""}）
            </div>
            <div className="mt-3.5">
              <BeforeAfter beforeUrl={photos[0].url} afterUrl={result.url} beforeLabel="第一張原圖" afterLabel="拼貼後" />
            </div>
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button
                onClick={() => downloadBlob(result.blob, lastOutName || `collage_${template.id}_${size}.${format}`)}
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
                disabled={photoCount === 0}
                onClick={() => setSize(s)}
                className={`min-h-11 rounded-xl border-2 px-3 py-2 text-xs font-black transition ${size === s ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"} disabled:opacity-40`}
              >
                {TEMPLATE_SIZES[s].label}
              </button>
            ))}
          </div>
          <div>
            <span className="mb-1.5 block text-xs font-black text-[#0F172A]">匯出畫質（不加價）</span>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(COLLAGE_EXPORT_QUALITY) as CollageExportQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={photoCount === 0}
                  onClick={() => setExportQuality(q)}
                  className={`min-h-11 rounded-xl border-2 px-3 py-2 text-xs font-black transition ${exportQuality === q ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"} disabled:opacity-40`}
                >
                  {COLLAGE_EXPORT_QUALITY[q].label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] font-medium text-[#64748B]">
              {exportQuality === "high"
                ? `高畫質 2K：${exportDims.width}×${exportDims.height}，檔案較大；手機記憶體不足時若匯出失敗不會扣點，請改用標準畫質。`
                : `標準 1080：${exportDims.width}×${exportDims.height}，手機也穩。`}
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
            <input type="checkbox" checked={showSafeZone} disabled={photoCount === 0} onChange={(e) => setShowSafeZone(e.target.checked)} className="h-4 w-4 accent-[#0284C7]" />
            顯示 IG 安全區（只在預覽出現，不會匯出）
          </label>
        </div>

        <div className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm space-y-4">
          <h3 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
            <Type className="h-4 w-4 text-[#0284C7]" />
            文字
          </h3>
          {slots.length === 0 && <p className="text-xs font-medium text-[#64748B]">此套版沒有可編輯的文字欄位（月份／年份／註解只出現在月報套版）。</p>}
          {slots.map((slot) => (
            <div key={slot}>
              <label className="mb-1 block text-xs font-black text-[#0F172A]">{SLOT_LABEL[slot]}</label>
              <input
                value={texts[slot]}
                disabled={photoCount === 0}
                maxLength={SLOT_MAX[slot]}
                onChange={(e) => setText(slot, e.target.value)}
                placeholder={slot === "caption" ? "（留空不顯示）" : defaultCollageTexts()[slot]}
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
            <label className="mb-1 block text-xs font-black text-[#0F172A]">濾鏡（全部照片共用）</label>
            <div className="flex flex-wrap gap-2">
              {PHOTO_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  disabled={photoCount === 0}
                  onClick={() => setFilter(f.id as PhotoFilter)}
                  className={`min-h-11 rounded-xl border-2 px-3 py-2 text-xs font-bold transition ${filter === f.id ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"} disabled:opacity-40`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-black text-[#0F172A]">匯出格式</label>
            <div className="flex gap-2">
              {(["png", "jpg"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={photoCount === 0}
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
                <input type="range" min={50} max={100} value={quality} disabled={photoCount === 0} onChange={(e) => setQuality(Number(e.target.value))} className="w-full accent-[#0284C7]" />
              </div>
            )}
          </div>
          <div className="border-t border-[#F1F5F9] pt-3 text-xs space-y-1.5">
            <div className="flex justify-between font-semibold text-[#475569]">
              <span>任務點數</span>
              <span className="font-black text-[#0284C7]">{me ? `${cost} 點` : "登入後顯示"}</span>
            </div>
            <p className="font-medium text-[#64748B]">計費：首張 {basePrice} 點，每多一張 +{perPhotoPrice} 點；{photoCount} 張基礎價 {baseCost} 點。</p>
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
            預覽與匯出用同一支繪製程式，所見即所得；照片只在你的瀏覽器裡處理，不會上傳到伺服器，不使用 AI。
          </p>
        </div>
      </aside>
    </div>
  );
}
