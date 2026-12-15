// 相似照片查找工作區（專用）：一次上傳最多 100 張 → 瀏覽器端視覺
// 雜湊分群（照片不上傳）→ 相似組並排顯示＋相似度 → 勾選要保留的
// → 本機打包 ZIP 成功才扣點。不使用 AI：是畫面明暗結構的雜湊比對，
// 不是內容理解。
"use client";
import { useEffect, useMemo, useState } from "react";
import { Images, Download, CheckCircle2, UploadCloud, Copy } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  clusterSimilar,
  hammingDistance,
  similarityPercent,
  SIMILAR_MAX_PHOTOS,
  type SimilarGroup,
} from "@/lib/privacy-tools";
import { hashPhoto, zipOutFiles } from "@/lib/engine/privacy-tools";
import { downloadBlob } from "@/lib/download";
import { formatBytes } from "@/lib/format";
import {
  useToolPricing,
  useChargedRunner,
  loadImageFile,
  ErrorBox,
  DisabledBox,
  PriceLine,
  RunButton,
} from "./image-tool-shared";
import type { OutFile } from "@/lib/engine";

const TOOL = getTool("img-similar")!;

interface PhotoItem {
  id: string;
  file: File;
  url: string;
  hash: string;
  width: number;
  height: number;
}

export function SimilarPhotosWorkspace() {
  const pricing = useToolPricing("similarPhotos", 10);
  const { runnerJob, run } = useChargedRunner(pricing);
  const running = runnerJob?.toolId === "img-similar" && runnerJob.status === "running";

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeMsg, setAnalyzeMsg] = useState("");
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<OutFile | null>(null);

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), [photos]);

  const { groups, singles } = useMemo(
    () => (photos.length >= 2 ? clusterSimilar(photos) : { groups: [] as SimilarGroup<PhotoItem>[], singles: photos }),
    [photos],
  );
  const groupedCount = groups.reduce((a, g) => a + g.items.length, 0);
  const keepCount = photos.filter((p) => keep.has(p.id)).length;

  async function onFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setError("");
    setNotice("");
    setResult(null);
    const all = [...list];
    const images = all.filter((f) => f.type.startsWith("image/"));
    if (images.length < 2) {
      setError("請至少上傳 2 張照片才能比對（沒有扣點）");
      return;
    }
    let picked = images;
    if (images.length > SIMILAR_MAX_PHOTOS) {
      picked = images.slice(0, SIMILAR_MAX_PHOTOS);
      setNotice(`一次最多比對 ${SIMILAR_MAX_PHOTOS} 張，已取前 ${SIMILAR_MAX_PHOTOS} 張，其餘 ${images.length - SIMILAR_MAX_PHOTOS} 張未加入。`);
    }
    if (all.length > images.length) {
      setNotice((n) => `${n} 已略過 ${all.length - images.length} 個非圖片檔案。`.trim());
    }
    setAnalyzing(true);
    const items: PhotoItem[] = [];
    const failed: string[] = [];
    for (let i = 0; i < picked.length; i++) {
      const f = picked[i];
      setAnalyzeMsg(`比對中…（${i + 1}/${picked.length}）`);
      try {
        const { img, url } = await loadImageFile(f);
        const hash = await hashPhoto(img);
        items.push({
          id: `${f.name}-${f.size}-${i}`,
          file: f,
          url,
          hash,
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      } catch {
        failed.push(f.name);
      }
    }
    setAnalyzing(false);
    setAnalyzeMsg("");
    if (items.length < 2) {
      setError("可讀取的照片少於 2 張，無法比對（沒有扣點）");
      items.forEach((p) => URL.revokeObjectURL(p.url));
      return;
    }
    if (failed.length > 0) {
      setNotice((n) => `${n} 有 ${failed.length} 張無法讀取已略過：${failed.join("、")}`.trim());
    }
    setPhotos(items);
    // 預設保留：每組第一張＋全部單張；組內其餘預設不保留（可自己改勾）
    const { groups: g, singles: s } = clusterSimilar(items);
    const initial = new Set<string>();
    g.forEach((group) => initial.add(group.items[0].id));
    s.forEach((p) => initial.add(p.id));
    setKeep(initial);
  }

  function toggleKeep(id: string) {
    setKeep((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onRun() {
    if (groups.length === 0 || keepCount === 0) return;
    setError("");
    setResult(null);
    const kept = photos.filter((p) => keep.has(p.id));
    run({
      toolId: TOOL.id,
      toolName: TOOL.name,
      inputNames: photos.map((p) => p.file.name),
      inputSize: photos.reduce((a, p) => a + p.file.size, 0),
      params: { total: photos.length, groups: groups.length, keep: kept.length },
      render: async (report) => {
        report(50, "打包保留的照片…");
        const zip = await zipOutFiles(
          kept.map((p) => ({ name: p.file.name, blob: p.file })),
          "fluxkit-kept-photos.zip",
        );
        return { outs: [zip] };
      },
      onDone: (jobResult) => setResult(jobResult.outs[0]),
      onError: setError,
    });
  }

  function photoCard(p: PhotoItem, badge?: string) {
    const kept = keep.has(p.id);
    return (
      <label
        key={p.id}
        className={`block cursor-pointer overflow-hidden rounded-2xl border-[3px] transition ${
          kept ? "border-emerald-500" : "border-[#E2E8F0] opacity-60"
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.url} alt={p.file.name} className="aspect-square w-full object-cover" loading="lazy" />
        <span className="block space-y-0.5 p-2">
          <span className="flex items-center gap-1.5 text-xs font-black text-[#0F172A]">
            <input
              type="checkbox"
              checked={kept}
              onChange={() => toggleKeep(p.id)}
              className="h-4 w-4 shrink-0 accent-emerald-600"
            />
            {kept ? "保留" : "不保留"}
            {badge ? (
              <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800">
                {badge}
              </span>
            ) : null}
          </span>
          <span className="block truncate text-[11px] font-medium text-[#64748B]" title={p.file.name}>
            {p.file.name}
          </span>
          <span className="block text-[11px] font-medium text-[#64748B]">
            {p.width}×{p.height}・{formatBytes(p.file.size)}
          </span>
        </span>
      </label>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <Images className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F172A]">相似照片查找</h2>
          <p className="text-sm text-[#475569]">
            一次上傳最多 {SIMILAR_MAX_PHOTOS} 張，找出重複與高度相似的照片分組並排，勾選要保留的打包下載。
            <b>照片不會上傳</b>，全部在你的瀏覽器比對；用的是視覺雜湊（畫面明暗結構），不是 AI 內容理解。
          </p>
        </div>
      </div>

      {pricing.disabled ? <DisabledBox toolName="相似照片查找" /> : null}
      <ErrorBox message={error} />
      {notice ? (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-800">
          {notice}
        </div>
      ) : null}

      <label className="flex cursor-pointer flex-col items-center rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center transition hover:border-[#0284C7]">
        <UploadCloud className="h-10 w-10 text-[#0284C7]" />
        <span className="mt-2 text-sm font-black text-[#0F172A]">
          {photos.length > 0 ? "重新上傳一批照片" : "上傳多張照片"}
        </span>
        <span className="mt-0.5 text-xs text-[#64748B]">
          JPG、PNG、WebP，一次最多 {SIMILAR_MAX_PHOTOS} 張；照片只在你的瀏覽器處理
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

      {analyzing ? (
        <p className="text-sm font-bold text-[#0284C7]" data-testid="similar-analyzing">
          {analyzeMsg}
        </p>
      ) : null}

      {photos.length >= 2 && !analyzing ? (
        <>
          <div
            className="rounded-2xl border-2 border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm font-bold text-[#0F172A]"
            data-testid="similar-summary"
          >
            共 {photos.length} 張：
            {groups.length > 0
              ? `找到 ${groups.length} 組相似照片（共 ${groupedCount} 張），${singles.length} 張沒有相似對象。`
              : "沒有找到相似的照片，這批照片彼此都不像。"}
            <span className="mt-1 block text-xs font-medium text-[#475569]">
              構圖很像的不同照片也可能被分在同一組，請自己確認後再決定保留哪幾張；這裡只打包下載，不會刪除你裝置上的原圖。
            </span>
          </div>

          {groups.map((group, gi) => (
            <section key={gi} className="space-y-2" data-testid="similar-group">
              <h3 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
                <Copy className="h-4 w-4 text-amber-600" />
                相似組 {gi + 1}：{group.items.length} 張
                {group.exactDuplicates ? "（畫面完全相同）" : `（與第一張相似度至少 ${similarityPercent(group.maxDistanceFromFirst)}%）`}
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {group.items.map((p, i) =>
                  photoCard(
                    p,
                    i === 0
                      ? "基準"
                      : `相似 ${similarityPercent(hammingDistance(group.items[0].hash, p.hash))}%`,
                  ),
                )}
              </div>
            </section>
          ))}

          {singles.length > 0 ? (
            <section className="space-y-2" data-testid="similar-singles">
              <h3 className="text-sm font-black text-[#0F172A]">沒有相似對象（{singles.length} 張，預設全部保留）</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {singles.map((p) => photoCard(p))}
              </div>
            </section>
          ) : null}

          <PriceLine pricing={pricing} unit="次比對打包" />
          <RunButton running={running} disabled={groups.length === 0 || keepCount === 0} onClick={onRun}>
            {running
              ? "打包中…"
              : groups.length === 0
                ? "沒有相似照片，不需要打包（沒有扣點）"
                : keepCount === 0
                  ? "請至少勾選一張要保留的照片"
                  : `打包下載保留的 ${keepCount} 張（${pricing.cost} 點）`}
          </RunButton>
        </>
      ) : null}

      {result ? (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center gap-2 text-sm font-black text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            打包完成：保留 {keepCount} 張
          </div>
          <button
            type="button"
            onClick={() => downloadBlob(result.blob, result.name)}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            下載 {result.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}
