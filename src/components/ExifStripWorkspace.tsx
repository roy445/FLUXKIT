// 照片去 EXIF 工作區（專用）：上傳多張 → 先顯示每張帶著的中繼資料
// （GPS／相機／時間）→ 選 PNG 無損或 JPG → 本機重新編碼去除全部
// 中繼資料並逐張重新解析驗證零殘留，驗證通過才扣點 → 下載/ZIP。
// 照片不上傳，不使用 AI。
"use client";
import { useEffect, useState } from "react";
import { ShieldCheck, Download, CheckCircle2, UploadCloud, MapPin, Camera, Clock } from "lucide-react";
import { getTool } from "@/lib/tools";
import { EXIF_STRIP_MAX_PHOTOS, type ExifSummary } from "@/lib/privacy-tools";
import { readExifSummary, stripExif, zipOutFiles } from "@/lib/engine/privacy-tools";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import {
  useToolPricing,
  useChargedRunner,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
  ChipGroup,
  labelCls,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-exif-strip")!;

interface PhotoEntry {
  id: string;
  file: File;
  url: string;
  summary: ExifSummary;
}

interface StripResult {
  out: OutFile;
  names: string[];
}

export function ExifStripWorkspace() {
  const pricing = useToolPricing("exifStrip", 5);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "img-exif-strip" && runnerJob.status === "running";

  const [entries, setEntries] = useState<PhotoEntry[]>([]);
  const [reading, setReading] = useState(false);
  const [format, setFormat] = useState<"image/png" | "image/jpeg">("image/png");
  const [quality, setQuality] = useState(92);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<StripResult | null>(null);

  useEffect(() => () => entries.forEach((e) => URL.revokeObjectURL(e.url)), [entries]);

  const withMeta = entries.filter((e) => e.summary.totalFields > 0).length;
  const withGps = entries.filter((e) => e.summary.hasGps).length;
  const allClean = entries.length > 0 && withMeta === 0;

  async function onFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setError("");
    setNotice("");
    setResult(null);
    const all = [...list];
    const images = all.filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) {
      setError("請上傳 JPG、PNG 或 WebP 照片（沒有扣點）");
      return;
    }
    let picked = images;
    if (images.length > EXIF_STRIP_MAX_PHOTOS) {
      picked = images.slice(0, EXIF_STRIP_MAX_PHOTOS);
      setNotice(`一次最多處理 ${EXIF_STRIP_MAX_PHOTOS} 張，已取前 ${EXIF_STRIP_MAX_PHOTOS} 張，其餘 ${images.length - EXIF_STRIP_MAX_PHOTOS} 張未加入。`);
    }
    if (all.length > images.length) {
      setNotice((n) => `${n} 已略過 ${all.length - images.length} 個非圖片檔案。`.trim());
    }
    setReading(true);
    const next: PhotoEntry[] = [];
    for (let i = 0; i < picked.length; i++) {
      const f = picked[i];
      next.push({
        id: `${f.name}-${f.size}-${i}`,
        file: f,
        url: URL.createObjectURL(f),
        summary: await readExifSummary(f),
      });
    }
    setReading(false);
    setEntries(next);
  }

  function onRun() {
    if (entries.length === 0 || allClean) return;
    setError("");
    setResult(null);
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: entries.map((e) => e.file.name),
      inputSize: entries.reduce((a, e) => a + e.file.size, 0),
      params: { count: entries.length, format, quality: format === "image/jpeg" ? quality : undefined },
      render: async (report) => {
        const stripped = [];
        for (let i = 0; i < entries.length; i++) {
          report(Math.round(((i + 1) / entries.length) * 80), `去除並驗證中…（${i + 1}/${entries.length}）`);
          // stripExif 內含重新解析驗證；任一張驗證不過就丟錯、整批不扣點
          stripped.push(await stripExif(entries[i].file, format, quality / 100));
        }
        if (stripped.length === 1) {
          return { outs: [stripped[0].out], data: stripped.map((s) => s.out.name) };
        }
        report(90, "打包 ZIP…");
        const zip = await zipOutFiles(stripped.map((s) => s.out), "fluxkit-clean-photos.zip");
        return { outs: [zip], data: stripped.map((s) => s.out.name) };
      },
      onDone: (jobResult) =>
        setResult({ out: jobResult.outs[0], names: (jobResult.data as string[]) ?? [] }),
      onError: setError,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
          <ShieldCheck className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">照片去 EXIF</h2>
          <p className="text-sm text-[#475569]">
            先看照片帶著哪些中繼資料（GPS 拍攝位置、相機型號、拍攝時間），再一次全部去除，分享不洩漏行蹤。
            <b>照片不會上傳</b>，全部在你的瀏覽器處理；去除後會重新檢查，確認零中繼資料才提供下載。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="照片去 EXIF" /> : null}
      <ErrorBox message={error} />
      {notice ? (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800">
          {notice}
        </div>
      ) : null}

      <label className="flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center transition hover:border-emerald-500">
        <UploadCloud className="h-10 w-10 text-emerald-600" />
        <span className="mt-2 text-sm font-black text-[#0F172A]">
          {entries.length > 0 ? "重新上傳一批照片" : "上傳照片（可多選）"}
        </span>
        <span className="mt-0.5 text-xs text-[#64748B]">
          JPG、PNG、WebP，一次最多 {EXIF_STRIP_MAX_PHOTOS} 張；照片只在你的瀏覽器處理
        </span>
        <input
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void onFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {reading ? <p className="text-sm font-bold text-emerald-700">讀取中繼資料中…</p> : null}

      {entries.length > 0 && !reading ? (
        <>
          <div
            className="rounded-2xl border-2 border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm font-bold text-[#0F172A]"
            data-testid="exif-summary"
          >
            共 {entries.length} 張：{withMeta} 張帶有中繼資料
            {withGps > 0 ? `，其中 ${withGps} 張含有 GPS 拍攝位置` : ""}。
            {allClean ? " 這些照片本來就沒有可辨識的中繼資料，不需要處理。" : ""}
          </div>

          <ul className="space-y-3">
            {entries.map((e) => (
              <li
                key={e.id}
                className="flex gap-3 rounded-3xl border-2 border-[#E2E8F0] bg-white p-3"
                data-testid="exif-entry"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={e.url}
                  alt={e.file.name}
                  className="h-20 w-20 shrink-0 rounded-2xl object-cover"
                  loading="lazy"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black text-[#0F172A]" title={e.file.name}>
                    {e.file.name}
                    <span className="ml-2 text-xs font-medium text-[#64748B]">{formatBytes(e.file.size)}</span>
                  </p>
                  {e.summary.totalFields === 0 ? (
                    <p className="mt-1 text-xs font-bold text-emerald-700">沒有可辨識的中繼資料</p>
                  ) : (
                    <>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {e.summary.hasGps ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-black text-red-700">
                            <MapPin className="h-3 w-3" /> GPS {e.summary.gpsText}
                          </span>
                        ) : null}
                        {e.summary.camera ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-[11px] font-black text-[#0369A1]">
                            <Camera className="h-3 w-3" /> {e.summary.camera}
                          </span>
                        ) : null}
                        {e.summary.takenAt ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-black text-amber-800">
                            <Clock className="h-3 w-3" /> {e.summary.takenAt}
                          </span>
                        ) : null}
                        <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-black text-[#475569]">
                          共 {e.summary.totalFields} 個欄位
                        </span>
                      </div>
                      <p className="mt-1.5 break-words text-[11px] font-medium leading-relaxed text-[#64748B]">
                        {e.summary.highlights.map((h) => `${h.label}：${h.value}`).join("・")}
                      </p>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <div className="space-y-2">
            <p className={labelCls}>輸出格式</p>
            <ChipGroup
              options={[
                { value: "image/png" as const, label: "PNG（無損，檔案較大）" },
                { value: "image/jpeg" as const, label: "JPG（檔案較小）" },
              ]}
              value={format}
              onChange={setFormat}
            />
            <p className="text-xs font-medium text-[#475569]">
              {format === "image/png"
                ? "PNG 為無損重新編碼，畫質不變，但照片檔案通常會變大。"
                : "JPG 會重新壓縮，畫質會有些微損失；品質越高損失越小、檔案越大。"}
              照片方向會依拍攝方向轉正。
            </p>
          </div>

          {format === "image/jpeg" ? (
            <label className="block">
              <span className={labelCls}>JPG 品質：{quality} / 100</span>
              <input
                type="range"
                min={60}
                max={100}
                step={1}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="mt-2 w-full accent-emerald-600"
              />
            </label>
          ) : null}

          <PriceLine pricing={pricing} unit="次去除" />
          <RunButton running={running} disabled={allClean} onClick={onRun}>
            {running
              ? "去除並驗證中…"
              : allClean
                ? "這些照片已無中繼資料，不需要處理（沒有扣點）"
                : `去除全部中繼資料（${entries.length} 張，${pricing.cost} 點）`}
          </RunButton>
        </>
      ) : null}

      {result ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5" data-testid="exif-result">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            去除完成，已逐張重新檢查：中繼資料 0 個欄位、無 GPS
          </div>
          <p className="mt-1 break-words text-xs font-medium text-[#475569]">
            {result.names.join("、")}
          </p>
          <button
            type="button"
            onClick={() => downloadBlob(result.out.blob, result.out.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載 {result.out.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}
