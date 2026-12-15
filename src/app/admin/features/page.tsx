"use client";
import { useEffect, useState } from "react";
import {
  FEATURE_DEFAULTS,
  FEATURE_QUICK_SEARCH,
  FEATURE_MOBILE_POINTS_CHIP,
  FEATURE_JOBS_LIST,
  FEATURE_ONBOARDING,
  FEATURE_PINNED_TOOLS,
  FEATURE_SOCIAL_PRESETS,
  FEATURE_SUBTITLE_TRANSLATION,
  FEATURE_QUESTS,
  FEATURE_JOB_NOTIFICATIONS,
  FEATURE_BRAND_KIT,
  FEATURE_ANNUAL_BILLING,
  FEATURE_CREDIT_PACKS,
  FEATURE_PHOTO_TEMPLATES,
  FEATURE_PHOTO_COLLAGE,
  FEATURE_AUDIO_COMPRESS,
  FEATURE_GIF_COMPRESS,
  FEATURE_DOC_MEDIA_COMPRESS,
  FEATURE_NEW_TOOL_LABEL,
  FEATURE_ID_PHOTO,
  FEATURE_QR_CODE,
  FEATURE_PALETTE,
  FEATURE_IMAGE_TEXT,
  FEATURE_VIDEO_CROP,
  FEATURE_VIDEO_REVERSE,
  FEATURE_SUBTITLE_BURN,
  FEATURE_VIDEO_THUMBNAIL,
  FEATURE_AUDIO_TRANSCRIPT,
  FEATURE_AUDIO_DENOISE,
  FEATURE_VOICE_CHANGE,
  FEATURE_AUDIO_WAVEFORM,
  FEATURE_PDF_PAGE_NUM,
  FEATURE_MARKDOWN,
  FEATURE_AI_COPYWRITE,
  FEATURE_VIDEO_CHROMAKEY,
  FEATURE_VIDEO_STABILIZE,
  FEATURE_VIDEO_FRAMES,
  FEATURE_FACE_BLUR,
  FEATURE_SIMILAR_PHOTOS,
  FEATURE_EXIF_STRIP,
  FEATURE_PDF_TABLE,
  FEATURE_PDF_SEARCHABLE,
  FEATURE_SUBTITLE_FILE_TRANSLATE,
  FEATURE_AUDIO_LOUDNORM,
  FEATURE_AI_TOKEN_PRICING,
  mergeCollageTemplates,
  type SocialPreset,
  type QuestDefinition,
  type CreditPack,
  type PhotoTemplateSetting,
} from "@/lib/feature-settings";

// 44 項功能的管理員設定頁。值存在 systemSettings（每功能一個 key），
// 由 /api/admin/settings 讀寫；DB 沒有某個 key 時顯示程式預設值並標示「預設值」。
// 各區獨立儲存（一次 PATCH 一個 key）。

type QuestConditionType = QuestDefinition["condition"]["type"];

interface AllSettings {
  quickSearch: { enabled: boolean };
  mobilePointsChip: { enabled: boolean };
  jobsList: { enabled: boolean; retentionDays: number };
  onboarding: { enabled: boolean; bonusPoints: number; steps: string[] };
  pinnedTools: { enabled: boolean; maxPins: number };
  socialPresets: { enabled: boolean; presets: SocialPreset[] };
  subtitleTranslation: { enabled: boolean; model: string };
  quests: { enabled: boolean; quests: QuestDefinition[] };
  jobNotifications: { enabled: boolean };
  brandKit: { enabled: boolean };
  annualBilling: { enabled: boolean; monthsCharged: number; priceIds: { professional: string; ultimate: string } };
  creditPacks: { enabled: boolean; packs: CreditPack[] };
  photoTemplates: { enabled: boolean; pricePoints: number; templates: PhotoTemplateSetting[] };
  photoCollage: { enabled: boolean; basePricePoints: number; perPhotoPoints: number; templates: PhotoTemplateSetting[] };
  audioCompress: { enabled: boolean; pricePoints: number };
  gifCompress: { enabled: boolean; pricePoints: number };
  docMediaCompress: { enabled: boolean; pricePoints: number };
  newToolLabel: { enabled: boolean; windowDays: number };
  idPhoto: { enabled: boolean; pricePoints: number };
  qrCode: { enabled: boolean; pricePoints: number };
  palette: { enabled: boolean; pricePoints: number };
  imageText: { enabled: boolean; pricePoints: number };
  videoCrop: { enabled: boolean; pricePoints: number };
  videoReverse: { enabled: boolean; pricePoints: number };
  subtitleBurn: { enabled: boolean; pricePoints: number };
  videoThumbnail: { enabled: boolean; pricePoints: number };
  audioTranscript: { enabled: boolean; pricePoints: number };
  audioDenoise: { enabled: boolean; pricePoints: number };
  voiceChange: { enabled: boolean; pricePoints: number };
  audioWaveform: { enabled: boolean; pricePoints: number };
  pdfPageNum: { enabled: boolean; pricePoints: number };
  markdown: { enabled: boolean; pricePoints: number };
  aiCopywrite: { enabled: boolean; model: string };
  videoChromakey: { enabled: boolean; pricePoints: number };
  videoStabilize: { enabled: boolean; pricePoints: number };
  videoFrames: { enabled: boolean; pricePoints: number };
  faceBlur: { enabled: boolean; pricePoints: number };
  similarPhotos: { enabled: boolean; pricePoints: number };
  exifStrip: { enabled: boolean; pricePoints: number };
  pdfTable: { enabled: boolean; pricePoints: number };
  pdfSearchable: { enabled: boolean; pricePoints: number };
  subtitleFileTranslate: { enabled: boolean; model: string };
  audioLoudnorm: { enabled: boolean; pricePoints: number };
  aiTokenPricing: { ratePer1000Tokens: number; minPoints: number; capPoints: number };
}

// key → 表單欄位對照（存檔與「是否為預設值」共用）。
const KEY_FIELD: [string, keyof AllSettings][] = [
  [FEATURE_QUICK_SEARCH, "quickSearch"],
  [FEATURE_MOBILE_POINTS_CHIP, "mobilePointsChip"],
  [FEATURE_JOBS_LIST, "jobsList"],
  [FEATURE_ONBOARDING, "onboarding"],
  [FEATURE_PINNED_TOOLS, "pinnedTools"],
  [FEATURE_SOCIAL_PRESETS, "socialPresets"],
  [FEATURE_SUBTITLE_TRANSLATION, "subtitleTranslation"],
  [FEATURE_QUESTS, "quests"],
  [FEATURE_JOB_NOTIFICATIONS, "jobNotifications"],
  [FEATURE_BRAND_KIT, "brandKit"],
  [FEATURE_ANNUAL_BILLING, "annualBilling"],
  [FEATURE_CREDIT_PACKS, "creditPacks"],
  [FEATURE_PHOTO_TEMPLATES, "photoTemplates"],
  [FEATURE_PHOTO_COLLAGE, "photoCollage"],
  [FEATURE_AUDIO_COMPRESS, "audioCompress"],
  [FEATURE_GIF_COMPRESS, "gifCompress"],
  [FEATURE_DOC_MEDIA_COMPRESS, "docMediaCompress"],
  [FEATURE_NEW_TOOL_LABEL, "newToolLabel"],
  [FEATURE_ID_PHOTO, "idPhoto"],
  [FEATURE_QR_CODE, "qrCode"],
  [FEATURE_PALETTE, "palette"],
  [FEATURE_IMAGE_TEXT, "imageText"],
  [FEATURE_VIDEO_CROP, "videoCrop"],
  [FEATURE_VIDEO_REVERSE, "videoReverse"],
  [FEATURE_SUBTITLE_BURN, "subtitleBurn"],
  [FEATURE_VIDEO_THUMBNAIL, "videoThumbnail"],
  [FEATURE_AUDIO_TRANSCRIPT, "audioTranscript"],
  [FEATURE_AUDIO_DENOISE, "audioDenoise"],
  [FEATURE_VOICE_CHANGE, "voiceChange"],
  [FEATURE_AUDIO_WAVEFORM, "audioWaveform"],
  [FEATURE_PDF_PAGE_NUM, "pdfPageNum"],
  [FEATURE_MARKDOWN, "markdown"],
  [FEATURE_AI_COPYWRITE, "aiCopywrite"],
  [FEATURE_VIDEO_CHROMAKEY, "videoChromakey"],
  [FEATURE_VIDEO_STABILIZE, "videoStabilize"],
  [FEATURE_VIDEO_FRAMES, "videoFrames"],
  [FEATURE_FACE_BLUR, "faceBlur"],
  [FEATURE_SIMILAR_PHOTOS, "similarPhotos"],
  [FEATURE_EXIF_STRIP, "exifStrip"],
  [FEATURE_PDF_TABLE, "pdfTable"],
  [FEATURE_PDF_SEARCHABLE, "pdfSearchable"],
  [FEATURE_SUBTITLE_FILE_TRANSLATE, "subtitleFileTranslate"],
  [FEATURE_AUDIO_LOUDNORM, "audioLoudnorm"],
  [FEATURE_AI_TOKEN_PRICING, "aiTokenPricing"],
];

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function defaultForm(): AllSettings {
  const d = FEATURE_DEFAULTS;
  return {
    quickSearch: clone(d[FEATURE_QUICK_SEARCH] as AllSettings["quickSearch"]),
    mobilePointsChip: clone(d[FEATURE_MOBILE_POINTS_CHIP] as AllSettings["mobilePointsChip"]),
    jobsList: clone(d[FEATURE_JOBS_LIST] as AllSettings["jobsList"]),
    onboarding: clone(d[FEATURE_ONBOARDING] as AllSettings["onboarding"]),
    pinnedTools: clone(d[FEATURE_PINNED_TOOLS] as AllSettings["pinnedTools"]),
    socialPresets: clone(d[FEATURE_SOCIAL_PRESETS] as AllSettings["socialPresets"]),
    subtitleTranslation: clone(d[FEATURE_SUBTITLE_TRANSLATION] as AllSettings["subtitleTranslation"]),
    quests: clone(d[FEATURE_QUESTS] as AllSettings["quests"]),
    jobNotifications: clone(d[FEATURE_JOB_NOTIFICATIONS] as AllSettings["jobNotifications"]),
    brandKit: clone(d[FEATURE_BRAND_KIT] as AllSettings["brandKit"]),
    annualBilling: clone(d[FEATURE_ANNUAL_BILLING] as AllSettings["annualBilling"]),
    creditPacks: clone(d[FEATURE_CREDIT_PACKS] as AllSettings["creditPacks"]),
    photoTemplates: clone(d[FEATURE_PHOTO_TEMPLATES] as AllSettings["photoTemplates"]),
    photoCollage: clone(d[FEATURE_PHOTO_COLLAGE] as AllSettings["photoCollage"]),
    audioCompress: clone(d[FEATURE_AUDIO_COMPRESS] as AllSettings["audioCompress"]),
    gifCompress: clone(d[FEATURE_GIF_COMPRESS] as AllSettings["gifCompress"]),
    docMediaCompress: clone(d[FEATURE_DOC_MEDIA_COMPRESS] as AllSettings["docMediaCompress"]),
    newToolLabel: clone(d[FEATURE_NEW_TOOL_LABEL] as AllSettings["newToolLabel"]),
    idPhoto: clone(d[FEATURE_ID_PHOTO] as AllSettings["idPhoto"]),
    qrCode: clone(d[FEATURE_QR_CODE] as AllSettings["qrCode"]),
    palette: clone(d[FEATURE_PALETTE] as AllSettings["palette"]),
    imageText: clone(d[FEATURE_IMAGE_TEXT] as AllSettings["imageText"]),
    videoCrop: clone(d[FEATURE_VIDEO_CROP] as AllSettings["videoCrop"]),
    videoReverse: clone(d[FEATURE_VIDEO_REVERSE] as AllSettings["videoReverse"]),
    subtitleBurn: clone(d[FEATURE_SUBTITLE_BURN] as AllSettings["subtitleBurn"]),
    videoThumbnail: clone(d[FEATURE_VIDEO_THUMBNAIL] as AllSettings["videoThumbnail"]),
    audioTranscript: clone(d[FEATURE_AUDIO_TRANSCRIPT] as AllSettings["audioTranscript"]),
    audioDenoise: clone(d[FEATURE_AUDIO_DENOISE] as AllSettings["audioDenoise"]),
    voiceChange: clone(d[FEATURE_VOICE_CHANGE] as AllSettings["voiceChange"]),
    audioWaveform: clone(d[FEATURE_AUDIO_WAVEFORM] as AllSettings["audioWaveform"]),
    pdfPageNum: clone(d[FEATURE_PDF_PAGE_NUM] as AllSettings["pdfPageNum"]),
    markdown: clone(d[FEATURE_MARKDOWN] as AllSettings["markdown"]),
    aiCopywrite: clone(d[FEATURE_AI_COPYWRITE] as AllSettings["aiCopywrite"]),
    videoChromakey: clone(d[FEATURE_VIDEO_CHROMAKEY] as AllSettings["videoChromakey"]),
    videoStabilize: clone(d[FEATURE_VIDEO_STABILIZE] as AllSettings["videoStabilize"]),
    videoFrames: clone(d[FEATURE_VIDEO_FRAMES] as AllSettings["videoFrames"]),
    faceBlur: clone(d[FEATURE_FACE_BLUR] as AllSettings["faceBlur"]),
    similarPhotos: clone(d[FEATURE_SIMILAR_PHOTOS] as AllSettings["similarPhotos"]),
    exifStrip: clone(d[FEATURE_EXIF_STRIP] as AllSettings["exifStrip"]),
    pdfTable: clone(d[FEATURE_PDF_TABLE] as AllSettings["pdfTable"]),
    pdfSearchable: clone(d[FEATURE_PDF_SEARCHABLE] as AllSettings["pdfSearchable"]),
    subtitleFileTranslate: clone(d[FEATURE_SUBTITLE_FILE_TRANSLATE] as AllSettings["subtitleFileTranslate"]),
    audioLoudnorm: clone(d[FEATURE_AUDIO_LOUDNORM] as AllSettings["audioLoudnorm"]),
    aiTokenPricing: clone(d[FEATURE_AI_TOKEN_PRICING] as AllSettings["aiTokenPricing"]),
  };
}

// DB 值蓋過預設值（與 getFeatureSetting 相同的逐鍵合併；清單類整批取代）。
// 例外：拼貼模板清單以程式為準合併（DB 只決定開關），避免舊的 12 個
// 模板清單蓋掉新的 22 個、也避免改名後的模板在管理員畫面殘留舊名。
function mergeDb(dbSettings: Record<string, unknown>): AllSettings {
  const next = defaultForm();
  for (const [key, field] of KEY_FIELD) {
    const v = dbSettings[key];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const record = next as unknown as Record<string, unknown>;
      record[field] = { ...(record[field] as Record<string, unknown>), ...(v as Record<string, unknown>) };
    }
  }
  const dbCollage = dbSettings[FEATURE_PHOTO_COLLAGE];
  if (dbCollage && typeof dbCollage === "object" && !Array.isArray(dbCollage)) {
    next.photoCollage.templates = mergeCollageTemplates(
      (dbCollage as { templates?: unknown }).templates,
    );
  }
  return next;
}

const CONDITION_LABELS: Record<QuestConditionType, string> = {
  distinct_tools: "使用不同工具",
  checkin_days: "簽到天數",
  jobs_completed: "完成任務數",
};

function newId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

const inputCls = "rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1.5 text-sm";
const numCls = "w-24 rounded border border-[#FDE68A] bg-[#FFF8E1] px-2 py-1.5 text-sm";
const rowBtnCls = "rounded-lg border border-[#FDE68A] px-2.5 py-1 text-xs font-bold text-[#92400E] hover:bg-[#FFFBEB]";

function Section({
  title,
  where,
  isDefault,
  saved,
  saveFailed,
  saving,
  onSave,
  children,
}: {
  title: string;
  where: string;
  isDefault: boolean;
  saved: boolean;
  saveFailed: boolean;
  saving: boolean;
  onSave: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#FDE68A] bg-white p-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-black">{title}</h2>
          <p className="mt-1 text-xs text-[#64748B]">{where}</p>
        </div>
        {isDefault && (
          <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-bold text-[#92400E]">
            目前為預設值（尚未儲存過）
          </span>
        )}
      </div>
      <div className="mt-4 space-y-3">{children}</div>
      <div className="mt-4 flex items-center gap-3">
        <button
          onClick={onSave}
          disabled={saving}
          className="rounded-xl bg-[#F59E0B] px-5 py-2 font-bold text-[#FFFDF5] disabled:opacity-50"
        >
          {saving ? "儲存中…" : "儲存此區"}
        </button>
        {saved && <span className="text-xs font-bold text-emerald-600">已儲存</span>}
        {saveFailed && <span className="text-xs font-bold text-red-600">儲存失敗，請再試一次</span>}
      </div>
    </section>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 font-bold">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#F59E0B]"
      />
      {label}（{checked ? "開啟" : "關閉"}）
    </label>
  );
}

function NumField({
  label,
  hint,
  value,
  min,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-wrap items-center justify-between gap-2">
      <span>
        {label}
        {hint && <span className="block text-xs font-normal text-[#64748B]">{hint}</span>}
      </span>
      <input
        type="number"
        min={min}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          onChange(Number.isNaN(n) ? 0 : n);
        }}
        className={numCls}
      />
    </label>
  );
}

function TextField({
  label,
  hint,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-wrap items-center justify-between gap-2">
      <span>
        {label}
        {hint && <span className="block text-xs font-normal text-[#64748B]">{hint}</span>}
      </span>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputCls} w-64 max-w-full`}
      />
    </label>
  );
}

export default function AdminFeatures() {
  const [form, setForm] = useState<AllSettings>(defaultForm);
  const [inDb, setInDb] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [saveFailed, setSaveFailed] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const d = await fetch("/api/admin/settings").then((r) => r.json());
        const dbSettings = (d.settings ?? {}) as Record<string, unknown>;
        setForm(mergeDb(dbSettings));
        const present: Record<string, boolean> = {};
        for (const [key] of KEY_FIELD) present[key] = key in dbSettings;
        setInDb(present);
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // 改某區的欄位，並清除該區的「已儲存」提示。
  function patch<K extends keyof AllSettings>(field: K, value: AllSettings[K], key: string) {
    setForm((f) => ({ ...f, [field]: value }));
    setSaved((m) => ({ ...m, [key]: false }));
    setSaveFailed((m) => ({ ...m, [key]: false }));
  }

  async function saveSection(key: string, value: unknown) {
    setSaving((m) => ({ ...m, [key]: true }));
    setSaveFailed((m) => ({ ...m, [key]: false }));
    try {
      const r = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value }),
      });
      if (!r.ok) throw new Error("save failed");
      setInDb((m) => ({ ...m, [key]: true }));
      setSaved((m) => ({ ...m, [key]: true }));
    } catch {
      setSaveFailed((m) => ({ ...m, [key]: true }));
    } finally {
      setSaving((m) => ({ ...m, [key]: false }));
    }
  }

  if (loading) return <p className="text-sm text-[#64748B]">載入中…</p>;
  if (loadError) return <p className="text-sm font-bold text-red-600">載入失敗，請重新整理頁面再試一次。</p>;

  return (
    <div>
      <h1 className="text-2xl font-black">功能設定</h1>
      <p className="mt-2 text-sm text-[#64748B]">
        管理 22 項功能的開關與數值，每一區獨立儲存。標示「目前為預設值」表示資料庫還沒有存過這個設定，顯示的是程式內建的預設值。
      </p>

      <div className="mt-6 space-y-4">
        <Section
          title="1. 快速搜尋"
          where="出現在工具列表頁上方的搜尋框，讓使用者快速找到工具。"
          isDefault={!inDb[FEATURE_QUICK_SEARCH]}
          saved={!!saved[FEATURE_QUICK_SEARCH]}
          saveFailed={!!saveFailed[FEATURE_QUICK_SEARCH]}
          saving={!!saving[FEATURE_QUICK_SEARCH]}
          onSave={() => saveSection(FEATURE_QUICK_SEARCH, form.quickSearch)}
        >
          <Toggle
            label="啟用快速搜尋"
            checked={form.quickSearch.enabled}
            onChange={(v) => patch("quickSearch", { ...form.quickSearch, enabled: v }, FEATURE_QUICK_SEARCH)}
          />
        </Section>

        <Section
          title="2. 手機點數顯示"
          where="出現在手機版頂部，隨時顯示使用者目前的點數。"
          isDefault={!inDb[FEATURE_MOBILE_POINTS_CHIP]}
          saved={!!saved[FEATURE_MOBILE_POINTS_CHIP]}
          saveFailed={!!saveFailed[FEATURE_MOBILE_POINTS_CHIP]}
          saving={!!saving[FEATURE_MOBILE_POINTS_CHIP]}
          onSave={() => saveSection(FEATURE_MOBILE_POINTS_CHIP, form.mobilePointsChip)}
        >
          <Toggle
            label="啟用手機點數顯示"
            checked={form.mobilePointsChip.enabled}
            onChange={(v) => patch("mobilePointsChip", { ...form.mobilePointsChip, enabled: v }, FEATURE_MOBILE_POINTS_CHIP)}
          />
        </Section>

        <Section
          title="3. 任務清單"
          where="出現在工作區的任務清單，列出使用者送出的處理任務。"
          isDefault={!inDb[FEATURE_JOBS_LIST]}
          saved={!!saved[FEATURE_JOBS_LIST]}
          saveFailed={!!saveFailed[FEATURE_JOBS_LIST]}
          saving={!!saving[FEATURE_JOBS_LIST]}
          onSave={() => saveSection(FEATURE_JOBS_LIST, form.jobsList)}
        >
          <Toggle
            label="啟用任務清單"
            checked={form.jobsList.enabled}
            onChange={(v) => patch("jobsList", { ...form.jobsList, enabled: v }, FEATURE_JOBS_LIST)}
          />
          <NumField
            label="保留天數"
            hint="任務紀錄保留這麼多天，超過就不再顯示。"
            value={form.jobsList.retentionDays}
            min={1}
            onChange={(v) => patch("jobsList", { ...form.jobsList, retentionDays: v }, FEATURE_JOBS_LIST)}
          />
        </Section>

        <Section
          title="4. 新手導覽"
          where="出現在新會員第一次登入時，一步步帶他認識 FLUXKIT。"
          isDefault={!inDb[FEATURE_ONBOARDING]}
          saved={!!saved[FEATURE_ONBOARDING]}
          saveFailed={!!saveFailed[FEATURE_ONBOARDING]}
          saving={!!saving[FEATURE_ONBOARDING]}
          onSave={() => saveSection(FEATURE_ONBOARDING, form.onboarding)}
        >
          <Toggle
            label="啟用新手導覽"
            checked={form.onboarding.enabled}
            onChange={(v) => patch("onboarding", { ...form.onboarding, enabled: v }, FEATURE_ONBOARDING)}
          />
          <NumField
            label="完成導覽獎勵點數"
            hint="50 點註冊禮早就有了，這是「完成導覽」的額外獎勵；填 0 表示不送。"
            value={form.onboarding.bonusPoints}
            min={0}
            onChange={(v) => patch("onboarding", { ...form.onboarding, bonusPoints: v }, FEATURE_ONBOARDING)}
          />
          <div>
            <p className="font-bold">導覽步驟（依序進行）</p>
            <p className="text-xs text-[#64748B]">步驟 ID 需與導覽程式一致；預設為 upload（上傳檔案）、checkin（簽到）、ai_tool（使用 AI 工具）。</p>
            <div className="mt-2 space-y-2">
              {form.onboarding.steps.map((step, i) => (
                <div key={`${i}-${step}`} className="flex items-center gap-2">
                  <span className="w-6 text-xs text-[#64748B]">{i + 1}.</span>
                  <input
                    type="text"
                    value={step}
                    onChange={(e) => {
                      const steps = [...form.onboarding.steps];
                      steps[i] = e.target.value;
                      patch("onboarding", { ...form.onboarding, steps }, FEATURE_ONBOARDING);
                    }}
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patch(
                        "onboarding",
                        { ...form.onboarding, steps: form.onboarding.steps.filter((_, j) => j !== i) },
                        FEATURE_ONBOARDING,
                      )
                    }
                    className={rowBtnCls}
                  >
                    刪除
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                patch("onboarding", { ...form.onboarding, steps: [...form.onboarding.steps, ""] }, FEATURE_ONBOARDING)
              }
              className={`${rowBtnCls} mt-2`}
            >
              ＋ 新增步驟
            </button>
          </div>
        </Section>

        <Section
          title="5. 常用工具釘選"
          where="出現在首頁與工具列表的釘選區，使用者可以把常用工具釘在上面。"
          isDefault={!inDb[FEATURE_PINNED_TOOLS]}
          saved={!!saved[FEATURE_PINNED_TOOLS]}
          saveFailed={!!saveFailed[FEATURE_PINNED_TOOLS]}
          saving={!!saving[FEATURE_PINNED_TOOLS]}
          onSave={() => saveSection(FEATURE_PINNED_TOOLS, form.pinnedTools)}
        >
          <Toggle
            label="啟用常用工具釘選"
            checked={form.pinnedTools.enabled}
            onChange={(v) => patch("pinnedTools", { ...form.pinnedTools, enabled: v }, FEATURE_PINNED_TOOLS)}
          />
          <NumField
            label="每人最多釘選幾個工具"
            value={form.pinnedTools.maxPins}
            min={1}
            onChange={(v) => patch("pinnedTools", { ...form.pinnedTools, maxPins: v }, FEATURE_PINNED_TOOLS)}
          />
        </Section>

        <Section
          title="6. 社群尺寸預設"
          where="出現在圖片工具裡的尺寸選項，一鍵套用 IG、YouTube 等常用尺寸。"
          isDefault={!inDb[FEATURE_SOCIAL_PRESETS]}
          saved={!!saved[FEATURE_SOCIAL_PRESETS]}
          saveFailed={!!saveFailed[FEATURE_SOCIAL_PRESETS]}
          saving={!!saving[FEATURE_SOCIAL_PRESETS]}
          onSave={() => saveSection(FEATURE_SOCIAL_PRESETS, form.socialPresets)}
        >
          <Toggle
            label="啟用社群尺寸預設"
            checked={form.socialPresets.enabled}
            onChange={(v) => patch("socialPresets", { ...form.socialPresets, enabled: v }, FEATURE_SOCIAL_PRESETS)}
          />
          <div className="space-y-3">
            {form.socialPresets.presets.map((p, i) => (
              <div key={p.id} className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={p.name}
                    aria-label="預設名稱"
                    onChange={(e) => {
                      const presets = [...form.socialPresets.presets];
                      presets[i] = { ...p, name: e.target.value };
                      patch("socialPresets", { ...form.socialPresets, presets }, FEATURE_SOCIAL_PRESETS);
                    }}
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patch(
                        "socialPresets",
                        { ...form.socialPresets, presets: form.socialPresets.presets.filter((_, j) => j !== i) },
                        FEATURE_SOCIAL_PRESETS,
                      )
                    }
                    className={rowBtnCls}
                  >
                    刪除
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5">
                    寬
                    <input
                      type="number"
                      min={1}
                      value={p.width}
                      aria-label="寬度"
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        const presets = [...form.socialPresets.presets];
                        presets[i] = { ...p, width: Number.isNaN(n) ? 0 : n };
                        patch("socialPresets", { ...form.socialPresets, presets }, FEATURE_SOCIAL_PRESETS);
                      }}
                      className={numCls}
                    />
                  </label>
                  <label className="flex items-center gap-1.5">
                    高
                    <input
                      type="number"
                      min={1}
                      value={p.height}
                      aria-label="高度"
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        const presets = [...form.socialPresets.presets];
                        presets[i] = { ...p, height: Number.isNaN(n) ? 0 : n };
                        patch("socialPresets", { ...form.socialPresets, presets }, FEATURE_SOCIAL_PRESETS);
                      }}
                      className={numCls}
                    />
                  </label>
                  <label className="flex items-center gap-1.5 font-bold">
                    <input
                      type="checkbox"
                      checked={p.active}
                      onChange={(e) => {
                        const presets = [...form.socialPresets.presets];
                        presets[i] = { ...p, active: e.target.checked };
                        patch("socialPresets", { ...form.socialPresets, presets }, FEATURE_SOCIAL_PRESETS);
                      }}
                      className="h-4 w-4 accent-[#F59E0B]"
                    />
                    啟用
                  </label>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              patch(
                "socialPresets",
                {
                  ...form.socialPresets,
                  presets: [...form.socialPresets.presets, { id: newId("preset"), name: "", width: 1080, height: 1080, active: true }],
                },
                FEATURE_SOCIAL_PRESETS,
              )
            }
            className={rowBtnCls}
          >
            ＋ 新增預設尺寸
          </button>
        </Section>

        <Section
          title="7. 字幕翻譯"
          where="出現在字幕工具裡，把字幕翻成另一種語言。"
          isDefault={!inDb[FEATURE_SUBTITLE_TRANSLATION]}
          saved={!!saved[FEATURE_SUBTITLE_TRANSLATION]}
          saveFailed={!!saveFailed[FEATURE_SUBTITLE_TRANSLATION]}
          saving={!!saving[FEATURE_SUBTITLE_TRANSLATION]}
          onSave={() => saveSection(FEATURE_SUBTITLE_TRANSLATION, form.subtitleTranslation)}
        >
          <Toggle
            label="啟用字幕翻譯"
            checked={form.subtitleTranslation.enabled}
            onChange={(v) =>
              patch("subtitleTranslation", { ...form.subtitleTranslation, enabled: v }, FEATURE_SUBTITLE_TRANSLATION)
            }
          />
          <p className="text-xs text-[#64748B]">點數依實際用量計算，費率在第 44 區「文字 AI 用量計價」調整。</p>
          <TextField
            label="文字模型 ID（model）"
            hint="已驗證可用的文字模型：nvidia/nemotron-3.5-bolt-e4b（2026-12-06 對 NVIDIA live /v1/models 確認）。留空會讓翻譯停用，請勿填未驗證的模型。"
            value={form.subtitleTranslation.model}
            placeholder="nvidia/nemotron-3.5-bolt-e4b"
            onChange={(v) =>
              patch("subtitleTranslation", { ...form.subtitleTranslation, model: v }, FEATURE_SUBTITLE_TRANSLATION)
            }
          />
        </Section>

        <Section
          title="8. 每週任務"
          where="出現在任務區的每週挑戰，完成可領點數獎勵。"
          isDefault={!inDb[FEATURE_QUESTS]}
          saved={!!saved[FEATURE_QUESTS]}
          saveFailed={!!saveFailed[FEATURE_QUESTS]}
          saving={!!saving[FEATURE_QUESTS]}
          onSave={() => saveSection(FEATURE_QUESTS, form.quests)}
        >
          <Toggle
            label="啟用每週任務"
            checked={form.quests.enabled}
            onChange={(v) => patch("quests", { ...form.quests, enabled: v }, FEATURE_QUESTS)}
          />
          <div className="space-y-3">
            {form.quests.quests.map((q, i) => (
              <div key={q.id} className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={q.title}
                    aria-label="任務標題"
                    placeholder="任務標題"
                    onChange={(e) => {
                      const quests = [...form.quests.quests];
                      quests[i] = { ...q, title: e.target.value };
                      patch("quests", { ...form.quests, quests }, FEATURE_QUESTS);
                    }}
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patch("quests", { ...form.quests, quests: form.quests.quests.filter((_, j) => j !== i) }, FEATURE_QUESTS)
                    }
                    className={rowBtnCls}
                  >
                    刪除
                  </button>
                </div>
                <input
                  type="text"
                  value={q.description}
                  aria-label="任務說明"
                  placeholder="任務說明（例：本週使用 3 種不同工具）"
                  onChange={(e) => {
                    const quests = [...form.quests.quests];
                    quests[i] = { ...q, description: e.target.value };
                    patch("quests", { ...form.quests, quests }, FEATURE_QUESTS);
                  }}
                  className={`${inputCls} w-full`}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5">
                    條件
                    <select
                      value={q.condition.type}
                      aria-label="條件種類"
                      onChange={(e) => {
                        const quests = [...form.quests.quests];
                        quests[i] = { ...q, condition: { ...q.condition, type: e.target.value as QuestConditionType } };
                        patch("quests", { ...form.quests, quests }, FEATURE_QUESTS);
                      }}
                      className={inputCls}
                    >
                      {(Object.keys(CONDITION_LABELS) as QuestConditionType[]).map((t) => (
                        <option key={t} value={t}>
                          {CONDITION_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    次數
                    <input
                      type="number"
                      min={1}
                      value={q.condition.count}
                      aria-label="條件次數"
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        const quests = [...form.quests.quests];
                        quests[i] = { ...q, condition: { ...q.condition, count: Number.isNaN(n) ? 0 : n } };
                        patch("quests", { ...form.quests, quests }, FEATURE_QUESTS);
                      }}
                      className={numCls}
                    />
                  </label>
                  <label className="flex items-center gap-1.5">
                    獎勵點數
                    <input
                      type="number"
                      min={0}
                      value={q.rewardPoints}
                      aria-label="獎勵點數"
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        const quests = [...form.quests.quests];
                        quests[i] = { ...q, rewardPoints: Number.isNaN(n) ? 0 : n };
                        patch("quests", { ...form.quests, quests }, FEATURE_QUESTS);
                      }}
                      className={numCls}
                    />
                  </label>
                  <label className="flex items-center gap-1.5 font-bold">
                    <input
                      type="checkbox"
                      checked={q.active}
                      onChange={(e) => {
                        const quests = [...form.quests.quests];
                        quests[i] = { ...q, active: e.target.checked };
                        patch("quests", { ...form.quests, quests }, FEATURE_QUESTS);
                      }}
                      className="h-4 w-4 accent-[#F59E0B]"
                    />
                    啟用
                  </label>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              patch(
                "quests",
                {
                  ...form.quests,
                  quests: [
                    ...form.quests.quests,
                    {
                      id: newId("quest"),
                      title: "",
                      description: "",
                      condition: { type: "distinct_tools" as QuestConditionType, count: 3 },
                      rewardPoints: 20,
                      active: true,
                    },
                  ],
                },
                FEATURE_QUESTS,
              )
            }
            className={rowBtnCls}
          >
            ＋ 新增每週任務
          </button>
        </Section>

        <Section
          title="9. 任務完成通知"
          where="任務處理完成時通知使用者（站內通知）。"
          isDefault={!inDb[FEATURE_JOB_NOTIFICATIONS]}
          saved={!!saved[FEATURE_JOB_NOTIFICATIONS]}
          saveFailed={!!saveFailed[FEATURE_JOB_NOTIFICATIONS]}
          saving={!!saving[FEATURE_JOB_NOTIFICATIONS]}
          onSave={() => saveSection(FEATURE_JOB_NOTIFICATIONS, form.jobNotifications)}
        >
          <Toggle
            label="啟用任務完成通知"
            checked={form.jobNotifications.enabled}
            onChange={(v) => patch("jobNotifications", { ...form.jobNotifications, enabled: v }, FEATURE_JOB_NOTIFICATIONS)}
          />
        </Section>

        <Section
          title="10. 品牌套組"
          where="出現在品牌設定區，讓使用者儲存自己的標誌與品牌顏色。"
          isDefault={!inDb[FEATURE_BRAND_KIT]}
          saved={!!saved[FEATURE_BRAND_KIT]}
          saveFailed={!!saveFailed[FEATURE_BRAND_KIT]}
          saving={!!saving[FEATURE_BRAND_KIT]}
          onSave={() => saveSection(FEATURE_BRAND_KIT, form.brandKit)}
        >
          <Toggle
            label="啟用品牌套組"
            checked={form.brandKit.enabled}
            onChange={(v) => patch("brandKit", { ...form.brandKit, enabled: v }, FEATURE_BRAND_KIT)}
          />
        </Section>

        <Section
          title="11. 年繳方案"
          where="出現在方案購買頁，讓使用者一次繳一年。"
          isDefault={!inDb[FEATURE_ANNUAL_BILLING]}
          saved={!!saved[FEATURE_ANNUAL_BILLING]}
          saveFailed={!!saveFailed[FEATURE_ANNUAL_BILLING]}
          saving={!!saving[FEATURE_ANNUAL_BILLING]}
          onSave={() => saveSection(FEATURE_ANNUAL_BILLING, form.annualBilling)}
        >
          <p className="rounded-xl bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#92400E]">
            需先在 Stripe 建立兩個年繳價格：Professional 年繳、Ultimate 年繳（各為年度訂閱價格），再把 price_ 開頭的 ID
            貼到下方欄位；還沒貼 ID 前請不要開啟本功能。
          </p>
          <Toggle
            label="啟用年繳方案"
            checked={form.annualBilling.enabled}
            onChange={(v) => patch("annualBilling", { ...form.annualBilling, enabled: v }, FEATURE_ANNUAL_BILLING)}
          />
          <NumField
            label="年繳收幾個月的月費"
            hint="年繳金額 = 月費 × 這個數字；預設 10，等於送 2 個月。"
            value={form.annualBilling.monthsCharged}
            min={1}
            onChange={(v) => patch("annualBilling", { ...form.annualBilling, monthsCharged: v }, FEATURE_ANNUAL_BILLING)}
          />
          <TextField
            label="Professional 年繳 Stripe 價格 ID"
            value={form.annualBilling.priceIds.professional}
            placeholder="price_..."
            onChange={(v) =>
              patch(
                "annualBilling",
                { ...form.annualBilling, priceIds: { ...form.annualBilling.priceIds, professional: v } },
                FEATURE_ANNUAL_BILLING,
              )
            }
          />
          <TextField
            label="Ultimate 年繳 Stripe 價格 ID"
            value={form.annualBilling.priceIds.ultimate}
            placeholder="price_..."
            onChange={(v) =>
              patch(
                "annualBilling",
                { ...form.annualBilling, priceIds: { ...form.annualBilling.priceIds, ultimate: v } },
                FEATURE_ANNUAL_BILLING,
              )
            }
          />
        </Section>

        <Section
          title="12. 點數包"
          where="出現在點數購買頁，讓使用者直接買一包點數。"
          isDefault={!inDb[FEATURE_CREDIT_PACKS]}
          saved={!!saved[FEATURE_CREDIT_PACKS]}
          saveFailed={!!saveFailed[FEATURE_CREDIT_PACKS]}
          saving={!!saving[FEATURE_CREDIT_PACKS]}
          onSave={() => saveSection(FEATURE_CREDIT_PACKS, form.creditPacks)}
        >
          <p className="rounded-xl bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#92400E]">
            每個點數包需先在 Stripe 建立一個一次性付款價格（one-time），再把 price_ 開頭的 ID 貼到各包的欄位；還沒貼 ID
            的包請先取消啟用。
          </p>
          <Toggle
            label="啟用點數包"
            checked={form.creditPacks.enabled}
            onChange={(v) => patch("creditPacks", { ...form.creditPacks, enabled: v }, FEATURE_CREDIT_PACKS)}
          />
          <div className="space-y-3">
            {form.creditPacks.packs.map((pack, i) => (
              <div key={pack.id} className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5">
                    點數
                    <input
                      type="number"
                      min={1}
                      value={pack.points}
                      aria-label="點數"
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        const packs = [...form.creditPacks.packs];
                        packs[i] = { ...pack, points: Number.isNaN(n) ? 0 : n };
                        patch("creditPacks", { ...form.creditPacks, packs }, FEATURE_CREDIT_PACKS);
                      }}
                      className={numCls}
                    />
                  </label>
                  <label className="flex items-center gap-1.5">
                    售價 NT$
                    <input
                      type="number"
                      min={0}
                      value={pack.priceTwd}
                      aria-label="售價"
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        const packs = [...form.creditPacks.packs];
                        packs[i] = { ...pack, priceTwd: Number.isNaN(n) ? 0 : n };
                        patch("creditPacks", { ...form.creditPacks, packs }, FEATURE_CREDIT_PACKS);
                      }}
                      className={numCls}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      patch(
                        "creditPacks",
                        { ...form.creditPacks, packs: form.creditPacks.packs.filter((_, j) => j !== i) },
                        FEATURE_CREDIT_PACKS,
                      )
                    }
                    className={rowBtnCls}
                  >
                    刪除
                  </button>
                </div>
                <label className="flex flex-wrap items-center gap-2">
                  <span className="text-xs">Stripe 一次性價格 ID</span>
                  <input
                    type="text"
                    value={pack.stripePriceId}
                    placeholder="price_..."
                    aria-label="Stripe 價格 ID"
                    onChange={(e) => {
                      const packs = [...form.creditPacks.packs];
                      packs[i] = { ...pack, stripePriceId: e.target.value };
                      patch("creditPacks", { ...form.creditPacks, packs }, FEATURE_CREDIT_PACKS);
                    }}
                    className={`${inputCls} flex-1`}
                  />
                </label>
                <label className="flex items-center gap-1.5 font-bold">
                  <input
                    type="checkbox"
                    checked={pack.active}
                    onChange={(e) => {
                      const packs = [...form.creditPacks.packs];
                      packs[i] = { ...pack, active: e.target.checked };
                      patch("creditPacks", { ...form.creditPacks, packs }, FEATURE_CREDIT_PACKS);
                    }}
                    className="h-4 w-4 accent-[#F59E0B]"
                  />
                  啟用此包
                </label>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              patch(
                "creditPacks",
                {
                  ...form.creditPacks,
                  packs: [...form.creditPacks.packs, { id: newId("pack"), points: 100, priceTwd: 49, stripePriceId: "", active: true }],
                },
                FEATURE_CREDIT_PACKS,
              )
            }
            className={rowBtnCls}
          >
            ＋ 新增點數包
          </button>
        </Section>

        <Section
          title="13. 照片套版（IG 生活風格）"
          where="圖片工具「照片套版 / IG 生活風格模板」的開關、單價與各套版開關。關掉的套版不會出現在工具頁；全部關掉或關掉功能時，工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_PHOTO_TEMPLATES]}
          saved={!!saved[FEATURE_PHOTO_TEMPLATES]}
          saveFailed={!!saveFailed[FEATURE_PHOTO_TEMPLATES]}
          saving={!!saving[FEATURE_PHOTO_TEMPLATES]}
          onSave={() => saveSection(FEATURE_PHOTO_TEMPLATES, form.photoTemplates)}
        >
          <Toggle
            label="啟用照片套版"
            checked={form.photoTemplates.enabled}
            onChange={(v) => patch("photoTemplates", { ...form.photoTemplates, enabled: v }, FEATURE_PHOTO_TEMPLATES)}
          />
          <NumField
            label="每次匯出點數"
            hint="預設 12 點，與圖片拼貼、圖片特效同級；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.photoTemplates.pricePoints}
            min={0}
            onChange={(v) => patch("photoTemplates", { ...form.photoTemplates, pricePoints: v }, FEATURE_PHOTO_TEMPLATES)}
          />
          <div className="space-y-2">
            {form.photoTemplates.templates.map((t, i) => (
              <label key={t.id} className="flex items-center gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 font-bold">
                <input
                  type="checkbox"
                  checked={t.active}
                  onChange={(e) => {
                    const templates = [...form.photoTemplates.templates];
                    templates[i] = { ...t, active: e.target.checked };
                    patch("photoTemplates", { ...form.photoTemplates, templates }, FEATURE_PHOTO_TEMPLATES);
                  }}
                  className="h-4 w-4 accent-[#F59E0B]"
                />
                {t.name}
                <span className="text-xs font-normal text-[#64748B]">（{t.active ? "開啟" : "關閉"}）</span>
              </label>
            ))}
          </div>
          <p className="rounded-xl bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#92400E]">
            套版本身寫在程式碼裡（src/lib/photo-templates.ts）；這裡只能開關與改價，新增或改版面需改程式碼再部署。
          </p>
        </Section>

        <Section
          title="14. 照片拼貼 / 月報"
          where="圖片工具「照片拼貼 / 月報」的開關、首張照片點數、每多一張照片點數與各拼貼模板開關。關掉的模板不會出現在工具頁；全部關掉或關掉功能時，工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_PHOTO_COLLAGE]}
          saved={!!saved[FEATURE_PHOTO_COLLAGE]}
          saveFailed={!!saveFailed[FEATURE_PHOTO_COLLAGE]}
          saving={!!saving[FEATURE_PHOTO_COLLAGE]}
          onSave={() => saveSection(FEATURE_PHOTO_COLLAGE, form.photoCollage)}
        >
          <Toggle
            label="啟用照片拼貼"
            checked={form.photoCollage.enabled}
            onChange={(v) => patch("photoCollage", { ...form.photoCollage, enabled: v }, FEATURE_PHOTO_COLLAGE)}
          />
          <NumField
            label="首張照片點數"
            hint="預設 12 點；拼貼總價 = 首張照片點數＋每多一張照片點數 ×（照片數 − 1），伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.photoCollage.basePricePoints}
            min={0}
            onChange={(v) => patch("photoCollage", { ...form.photoCollage, basePricePoints: v }, FEATURE_PHOTO_COLLAGE)}
          />
          <NumField
            label="每多一張照片點數"
            hint="預設 2 點；例如 16 張照片 = 12＋2×15 = 42 點。"
            value={form.photoCollage.perPhotoPoints}
            min={0}
            onChange={(v) => patch("photoCollage", { ...form.photoCollage, perPhotoPoints: v }, FEATURE_PHOTO_COLLAGE)}
          />
          <div className="space-y-2">
            {form.photoCollage.templates.map((t, i) => (
              <label key={t.id} className="flex items-center gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 font-bold">
                <input
                  type="checkbox"
                  checked={t.active}
                  onChange={(e) => {
                    const templates = [...form.photoCollage.templates];
                    templates[i] = { ...t, active: e.target.checked };
                    patch("photoCollage", { ...form.photoCollage, templates }, FEATURE_PHOTO_COLLAGE);
                  }}
                  className="h-4 w-4 accent-[#F59E0B]"
                />
                {t.name}
                <span className="text-xs font-normal text-[#64748B]">（{t.active ? "開啟" : "關閉"}）</span>
              </label>
            ))}
          </div>
          <p className="rounded-xl bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#92400E]">
            模板本身寫在程式碼裡（src/lib/photo-collage.ts）；這裡只能開關與改價，新增或改版面需改程式碼再部署。伺服器端只驗證模板是否開啟與照片數 1–20 張；模板與照片數的適配（例如月報 16 宮格配 16 張照片）由工具工作區在瀏覽器端檢查。
          </p>
        </Section>

        <Section
          title="15. 音檔壓縮"
          where="音訊工具「音檔壓縮」的開關與每檔點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_AUDIO_COMPRESS]}
          saved={!!saved[FEATURE_AUDIO_COMPRESS]}
          saveFailed={!!saveFailed[FEATURE_AUDIO_COMPRESS]}
          saving={!!saving[FEATURE_AUDIO_COMPRESS]}
          onSave={() => saveSection(FEATURE_AUDIO_COMPRESS, form.audioCompress)}
        >
          <Toggle
            label="啟用音檔壓縮"
            checked={form.audioCompress.enabled}
            onChange={(v) =>
              patch("audioCompress", { ...form.audioCompress, enabled: v }, FEATURE_AUDIO_COMPRESS)
            }
          />
          <NumField
            label="每檔點數"
            hint="預設 10 點，與檔案壓縮同級；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.audioCompress.pricePoints}
            min={0}
            onChange={(v) =>
              patch("audioCompress", { ...form.audioCompress, pricePoints: v }, FEATURE_AUDIO_COMPRESS)
            }
          />
        </Section>

        <Section
          title="16. GIF 動圖壓縮"
          where="圖片工具「GIF 動圖壓縮」的開關與每檔點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_GIF_COMPRESS]}
          saved={!!saved[FEATURE_GIF_COMPRESS]}
          saveFailed={!!saveFailed[FEATURE_GIF_COMPRESS]}
          saving={!!saving[FEATURE_GIF_COMPRESS]}
          onSave={() => saveSection(FEATURE_GIF_COMPRESS, form.gifCompress)}
        >
          <Toggle
            label="啟用 GIF 動圖壓縮"
            checked={form.gifCompress.enabled}
            onChange={(v) =>
              patch("gifCompress", { ...form.gifCompress, enabled: v }, FEATURE_GIF_COMPRESS)
            }
          />
          <NumField
            label="每檔點數"
            hint="預設 10 點，與音檔壓縮同級；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.gifCompress.pricePoints}
            min={0}
            onChange={(v) =>
              patch("gifCompress", { ...form.gifCompress, pricePoints: v }, FEATURE_GIF_COMPRESS)
            }
          />
        </Section>

        <Section
          title="17. 文件圖片壓縮"
          where="文件工具「文件圖片壓縮」的開關與每檔點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_DOC_MEDIA_COMPRESS]}
          saved={!!saved[FEATURE_DOC_MEDIA_COMPRESS]}
          saveFailed={!!saveFailed[FEATURE_DOC_MEDIA_COMPRESS]}
          saving={!!saving[FEATURE_DOC_MEDIA_COMPRESS]}
          onSave={() => saveSection(FEATURE_DOC_MEDIA_COMPRESS, form.docMediaCompress)}
        >
          <Toggle
            label="啟用文件圖片壓縮"
            checked={form.docMediaCompress.enabled}
            onChange={(v) =>
              patch("docMediaCompress", { ...form.docMediaCompress, enabled: v }, FEATURE_DOC_MEDIA_COMPRESS)
            }
          />
          <NumField
            label="每檔點數"
            hint="預設 12 點；內嵌圖片逐張解碼重壓，伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.docMediaCompress.pricePoints}
            min={0}
            onChange={(v) =>
              patch("docMediaCompress", { ...form.docMediaCompress, pricePoints: v }, FEATURE_DOC_MEDIA_COMPRESS)
            }
          />
        </Section>

        <Section
          title="18. 新功能標籤"
          where="工具上線後幾天內顯示「新功能」標籤（會員首頁「新功能」區與工具卡片標籤）。以工具的上線日期計算，過期自動消失，不需要手動拿掉。關閉時全部工具都不顯示標籤、「新功能」區整區隱藏。"
          isDefault={!inDb[FEATURE_NEW_TOOL_LABEL]}
          saved={!!saved[FEATURE_NEW_TOOL_LABEL]}
          saveFailed={!!saveFailed[FEATURE_NEW_TOOL_LABEL]}
          saving={!!saving[FEATURE_NEW_TOOL_LABEL]}
          onSave={() => saveSection(FEATURE_NEW_TOOL_LABEL, form.newToolLabel)}
        >
          <Toggle
            label="顯示新功能標籤"
            checked={form.newToolLabel.enabled}
            onChange={(v) =>
              patch("newToolLabel", { ...form.newToolLabel, enabled: v }, FEATURE_NEW_TOOL_LABEL)
            }
          />
          <NumField
            label="標籤持續天數"
            hint="預設 14 天（2 週）：上線當天算第 0 天，顯示到上線後第 14 天（含），第 15 天起消失。例如 12/1 上線的工具顯示到 12/15。"
            value={form.newToolLabel.windowDays}
            min={0}
            onChange={(v) =>
              patch("newToolLabel", { ...form.newToolLabel, windowDays: v }, FEATURE_NEW_TOOL_LABEL)
            }
          />
        </Section>

        <Section
          title="19. 證件照製作"
          where="圖片工具「證件照製作」的開關與每次匯出點數（單張與 4×6 排版各算一次）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_ID_PHOTO]}
          saved={!!saved[FEATURE_ID_PHOTO]}
          saveFailed={!!saveFailed[FEATURE_ID_PHOTO]}
          saving={!!saving[FEATURE_ID_PHOTO]}
          onSave={() => saveSection(FEATURE_ID_PHOTO, form.idPhoto)}
        >
          <Toggle
            label="啟用證件照製作"
            checked={form.idPhoto.enabled}
            onChange={(v) =>
              patch("idPhoto", { ...form.idPhoto, enabled: v }, FEATURE_ID_PHOTO)
            }
          />
          <NumField
            label="每次匯出點數"
            hint="預設 15 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.idPhoto.pricePoints}
            min={0}
            onChange={(v) =>
              patch("idPhoto", { ...form.idPhoto, pricePoints: v }, FEATURE_ID_PHOTO)
            }
          />
        </Section>

        <Section
          title="20. QR Code 產生 / 辨識"
          where="圖片工具「QR Code 產生 / 辨識」的開關與每次點數（成功產生或成功辨識才扣，辨識不到不扣點）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_QR_CODE]}
          saved={!!saved[FEATURE_QR_CODE]}
          saveFailed={!!saveFailed[FEATURE_QR_CODE]}
          saving={!!saving[FEATURE_QR_CODE]}
          onSave={() => saveSection(FEATURE_QR_CODE, form.qrCode)}
        >
          <Toggle
            label="啟用QR Code 產生 / 辨識"
            checked={form.qrCode.enabled}
            onChange={(v) =>
              patch("qrCode", { ...form.qrCode, enabled: v }, FEATURE_QR_CODE)
            }
          />
          <NumField
            label="每次點數"
            hint="預設 5 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.qrCode.pricePoints}
            min={0}
            onChange={(v) =>
              patch("qrCode", { ...form.qrCode, pricePoints: v }, FEATURE_QR_CODE)
            }
          />
        </Section>

        <Section
          title="21. 圖片取色"
          where="圖片工具「圖片取色」的開關與每次取色點數（下載已取好的色票圖不另外收費）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_PALETTE]}
          saved={!!saved[FEATURE_PALETTE]}
          saveFailed={!!saveFailed[FEATURE_PALETTE]}
          saving={!!saving[FEATURE_PALETTE]}
          onSave={() => saveSection(FEATURE_PALETTE, form.palette)}
        >
          <Toggle
            label="啟用圖片取色"
            checked={form.palette.enabled}
            onChange={(v) =>
              patch("palette", { ...form.palette, enabled: v }, FEATURE_PALETTE)
            }
          />
          <NumField
            label="每次取色點數"
            hint="預設 5 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.palette.pricePoints}
            min={0}
            onChange={(v) =>
              patch("palette", { ...form.palette, pricePoints: v }, FEATURE_PALETTE)
            }
          />
        </Section>

        <Section
          title="22. 圖片加字"
          where="圖片工具「圖片加字」的開關與每次匯出點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_IMAGE_TEXT]}
          saved={!!saved[FEATURE_IMAGE_TEXT]}
          saveFailed={!!saveFailed[FEATURE_IMAGE_TEXT]}
          saving={!!saving[FEATURE_IMAGE_TEXT]}
          onSave={() => saveSection(FEATURE_IMAGE_TEXT, form.imageText)}
        >
          <Toggle
            label="啟用圖片加字"
            checked={form.imageText.enabled}
            onChange={(v) =>
              patch("imageText", { ...form.imageText, enabled: v }, FEATURE_IMAGE_TEXT)
            }
          />
          <NumField
            label="每次匯出點數"
            hint="預設 8 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.imageText.pricePoints}
            min={0}
            onChange={(v) =>
              patch("imageText", { ...form.imageText, pricePoints: v }, FEATURE_IMAGE_TEXT)
            }
          />
        </Section>

        <Section
          title="23. 影片畫面裁切"
          where="影片工具「影片畫面裁切」的開關與每支影片點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_VIDEO_CROP]}
          saved={!!saved[FEATURE_VIDEO_CROP]}
          saveFailed={!!saveFailed[FEATURE_VIDEO_CROP]}
          saving={!!saving[FEATURE_VIDEO_CROP]}
          onSave={() => saveSection(FEATURE_VIDEO_CROP, form.videoCrop)}
        >
          <Toggle
            label="啟用影片畫面裁切"
            checked={form.videoCrop.enabled}
            onChange={(v) =>
              patch("videoCrop", { ...form.videoCrop, enabled: v }, FEATURE_VIDEO_CROP)
            }
          />
          <NumField
            label="每支影片點數"
            hint="預設 20 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.videoCrop.pricePoints}
            min={0}
            onChange={(v) =>
              patch("videoCrop", { ...form.videoCrop, pricePoints: v }, FEATURE_VIDEO_CROP)
            }
          />
        </Section>
        <Section
          title="24. 影片倒放"
          where="影片工具「影片倒放」的開關與每支影片點數（支援 3 分鐘以內）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_VIDEO_REVERSE]}
          saved={!!saved[FEATURE_VIDEO_REVERSE]}
          saveFailed={!!saveFailed[FEATURE_VIDEO_REVERSE]}
          saving={!!saving[FEATURE_VIDEO_REVERSE]}
          onSave={() => saveSection(FEATURE_VIDEO_REVERSE, form.videoReverse)}
        >
          <Toggle
            label="啟用影片倒放"
            checked={form.videoReverse.enabled}
            onChange={(v) =>
              patch("videoReverse", { ...form.videoReverse, enabled: v }, FEATURE_VIDEO_REVERSE)
            }
          />
          <NumField
            label="每支影片點數"
            hint="預設 20 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.videoReverse.pricePoints}
            min={0}
            onChange={(v) =>
              patch("videoReverse", { ...form.videoReverse, pricePoints: v }, FEATURE_VIDEO_REVERSE)
            }
          />
        </Section>
        <Section
          title="25. 字幕燒錄"
          where="影片工具「字幕燒錄」的開關與每支影片點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_SUBTITLE_BURN]}
          saved={!!saved[FEATURE_SUBTITLE_BURN]}
          saveFailed={!!saveFailed[FEATURE_SUBTITLE_BURN]}
          saving={!!saving[FEATURE_SUBTITLE_BURN]}
          onSave={() => saveSection(FEATURE_SUBTITLE_BURN, form.subtitleBurn)}
        >
          <Toggle
            label="啟用字幕燒錄"
            checked={form.subtitleBurn.enabled}
            onChange={(v) =>
              patch("subtitleBurn", { ...form.subtitleBurn, enabled: v }, FEATURE_SUBTITLE_BURN)
            }
          />
          <NumField
            label="每支影片點數"
            hint="預設 25 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.subtitleBurn.pricePoints}
            min={0}
            onChange={(v) =>
              patch("subtitleBurn", { ...form.subtitleBurn, pricePoints: v }, FEATURE_SUBTITLE_BURN)
            }
          />
        </Section>
        <Section
          title="26. 影片封面製作"
          where="影片工具「影片封面製作」的開關與每次匯出點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_VIDEO_THUMBNAIL]}
          saved={!!saved[FEATURE_VIDEO_THUMBNAIL]}
          saveFailed={!!saveFailed[FEATURE_VIDEO_THUMBNAIL]}
          saving={!!saving[FEATURE_VIDEO_THUMBNAIL]}
          onSave={() => saveSection(FEATURE_VIDEO_THUMBNAIL, form.videoThumbnail)}
        >
          <Toggle
            label="啟用影片封面製作"
            checked={form.videoThumbnail.enabled}
            onChange={(v) =>
              patch("videoThumbnail", { ...form.videoThumbnail, enabled: v }, FEATURE_VIDEO_THUMBNAIL)
            }
          />
          <NumField
            label="每次匯出點數"
            hint="預設 10 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.videoThumbnail.pricePoints}
            min={0}
            onChange={(v) =>
              patch("videoThumbnail", { ...form.videoThumbnail, pricePoints: v }, FEATURE_VIDEO_THUMBNAIL)
            }
          />
        </Section>
        <Section
          title="27. 音檔轉逐字稿"
          where="音訊工具「音檔轉逐字稿」的開關與每段音檔點數（AI 辨識，支援 30 分鐘以內）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_AUDIO_TRANSCRIPT]}
          saved={!!saved[FEATURE_AUDIO_TRANSCRIPT]}
          saveFailed={!!saveFailed[FEATURE_AUDIO_TRANSCRIPT]}
          saving={!!saving[FEATURE_AUDIO_TRANSCRIPT]}
          onSave={() => saveSection(FEATURE_AUDIO_TRANSCRIPT, form.audioTranscript)}
        >
          <Toggle
            label="啟用音檔轉逐字稿"
            checked={form.audioTranscript.enabled}
            onChange={(v) =>
              patch("audioTranscript", { ...form.audioTranscript, enabled: v }, FEATURE_AUDIO_TRANSCRIPT)
            }
          />
          <NumField
            label="每段音檔點數"
            hint="預設 30 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.audioTranscript.pricePoints}
            min={0}
            onChange={(v) =>
              patch("audioTranscript", { ...form.audioTranscript, pricePoints: v }, FEATURE_AUDIO_TRANSCRIPT)
            }
          />
        </Section>
        <Section
          title="28. 音訊降噪"
          where="音訊工具「音訊降噪」的開關與每段音檔點數（傳統演算法，非 AI）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_AUDIO_DENOISE]}
          saved={!!saved[FEATURE_AUDIO_DENOISE]}
          saveFailed={!!saveFailed[FEATURE_AUDIO_DENOISE]}
          saving={!!saving[FEATURE_AUDIO_DENOISE]}
          onSave={() => saveSection(FEATURE_AUDIO_DENOISE, form.audioDenoise)}
        >
          <Toggle
            label="啟用音訊降噪"
            checked={form.audioDenoise.enabled}
            onChange={(v) =>
              patch("audioDenoise", { ...form.audioDenoise, enabled: v }, FEATURE_AUDIO_DENOISE)
            }
          />
          <NumField
            label="每段音檔點數"
            hint="預設 15 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.audioDenoise.pricePoints}
            min={0}
            onChange={(v) =>
              patch("audioDenoise", { ...form.audioDenoise, pricePoints: v }, FEATURE_AUDIO_DENOISE)
            }
          />
        </Section>
        <Section
          title="29. 變聲"
          where="音訊工具「變聲」的開關與每段音檔點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_VOICE_CHANGE]}
          saved={!!saved[FEATURE_VOICE_CHANGE]}
          saveFailed={!!saveFailed[FEATURE_VOICE_CHANGE]}
          saving={!!saving[FEATURE_VOICE_CHANGE]}
          onSave={() => saveSection(FEATURE_VOICE_CHANGE, form.voiceChange)}
        >
          <Toggle
            label="啟用變聲"
            checked={form.voiceChange.enabled}
            onChange={(v) =>
              patch("voiceChange", { ...form.voiceChange, enabled: v }, FEATURE_VOICE_CHANGE)
            }
          />
          <NumField
            label="每段音檔點數"
            hint="預設 10 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.voiceChange.pricePoints}
            min={0}
            onChange={(v) =>
              patch("voiceChange", { ...form.voiceChange, pricePoints: v }, FEATURE_VOICE_CHANGE)
            }
          />
        </Section>
        <Section
          title="30. 波形圖產生"
          where="音訊工具「波形圖產生」的開關與每次匯出點數。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_AUDIO_WAVEFORM]}
          saved={!!saved[FEATURE_AUDIO_WAVEFORM]}
          saveFailed={!!saveFailed[FEATURE_AUDIO_WAVEFORM]}
          saving={!!saving[FEATURE_AUDIO_WAVEFORM]}
          onSave={() => saveSection(FEATURE_AUDIO_WAVEFORM, form.audioWaveform)}
        >
          <Toggle
            label="啟用波形圖產生"
            checked={form.audioWaveform.enabled}
            onChange={(v) =>
              patch("audioWaveform", { ...form.audioWaveform, enabled: v }, FEATURE_AUDIO_WAVEFORM)
            }
          />
          <NumField
            label="每次匯出點數"
            hint="預設 8 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.audioWaveform.pricePoints}
            min={0}
            onChange={(v) =>
              patch("audioWaveform", { ...form.audioWaveform, pricePoints: v }, FEATURE_AUDIO_WAVEFORM)
            }
          />
        </Section>
        <Section
          title="31. PDF 加頁碼"
          where="PDF 工具「PDF 加頁碼」的開關與每份 PDF 點數（瀏覽器端處理，非 AI）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_PDF_PAGE_NUM]}
          saved={!!saved[FEATURE_PDF_PAGE_NUM]}
          saveFailed={!!saveFailed[FEATURE_PDF_PAGE_NUM]}
          saving={!!saving[FEATURE_PDF_PAGE_NUM]}
          onSave={() => saveSection(FEATURE_PDF_PAGE_NUM, form.pdfPageNum)}
        >
          <Toggle
            label="啟用 PDF 加頁碼"
            checked={form.pdfPageNum.enabled}
            onChange={(v) =>
              patch("pdfPageNum", { ...form.pdfPageNum, enabled: v }, FEATURE_PDF_PAGE_NUM)
            }
          />
          <NumField
            label="每份 PDF 點數"
            hint="預設 8 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.pdfPageNum.pricePoints}
            min={0}
            onChange={(v) =>
              patch("pdfPageNum", { ...form.pdfPageNum, pricePoints: v }, FEATURE_PDF_PAGE_NUM)
            }
          />
        </Section>
        <Section
          title="32. Markdown 轉換"
          where="文件工具「Markdown 轉換」的開關與每次下載點數（Markdown ⇄ HTML、Markdown → PDF；預覽免費，非 AI）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_MARKDOWN]}
          saved={!!saved[FEATURE_MARKDOWN]}
          saveFailed={!!saveFailed[FEATURE_MARKDOWN]}
          saving={!!saving[FEATURE_MARKDOWN]}
          onSave={() => saveSection(FEATURE_MARKDOWN, form.markdown)}
        >
          <Toggle
            label="啟用 Markdown 轉換"
            checked={form.markdown.enabled}
            onChange={(v) =>
              patch("markdown", { ...form.markdown, enabled: v }, FEATURE_MARKDOWN)
            }
          />
          <NumField
            label="每次下載點數"
            hint="預設 8 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.markdown.pricePoints}
            min={0}
            onChange={(v) =>
              patch("markdown", { ...form.markdown, pricePoints: v }, FEATURE_MARKDOWN)
            }
          />
        </Section>
        <Section
          title="33. AI 文案產生"
          where="文件工具「AI 文案產生」的開關與文字模型（伺服器端 AI 生成，點數依實際用量計算、成功才扣點）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕生成。"
          isDefault={!inDb[FEATURE_AI_COPYWRITE]}
          saved={!!saved[FEATURE_AI_COPYWRITE]}
          saveFailed={!!saveFailed[FEATURE_AI_COPYWRITE]}
          saving={!!saving[FEATURE_AI_COPYWRITE]}
          onSave={() => saveSection(FEATURE_AI_COPYWRITE, form.aiCopywrite)}
        >
          <Toggle
            label="啟用 AI 文案產生"
            checked={form.aiCopywrite.enabled}
            onChange={(v) =>
              patch("aiCopywrite", { ...form.aiCopywrite, enabled: v }, FEATURE_AI_COPYWRITE)
            }
          />
          <p className="text-xs text-[#64748B]">點數依實際用量計算，費率在第 44 區「文字 AI 用量計價」調整。</p>
          <TextField
            label="文字模型 ID（model）"
            hint="與字幕翻譯共用已驗證的文字模型：nvidia/nemotron-3.5-bolt-e4b（2026-12-06 對 NVIDIA live /v1/models 確認）。留空會讓 AI 文案停用，請勿填未驗證的模型。"
            value={form.aiCopywrite.model}
            placeholder="nvidia/nemotron-3.5-bolt-e4b"
            onChange={(v) =>
              patch("aiCopywrite", { ...form.aiCopywrite, model: v }, FEATURE_AI_COPYWRITE)
            }
          />
        </Section>
        <Section
          title="34. 影片綠幕去背"
          where="影片工具「影片綠幕去背」的開關與每支影片點數（傳統演算法去背，非 AI；瀏覽器端處理）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_VIDEO_CHROMAKEY]}
          saved={!!saved[FEATURE_VIDEO_CHROMAKEY]}
          saveFailed={!!saveFailed[FEATURE_VIDEO_CHROMAKEY]}
          saving={!!saving[FEATURE_VIDEO_CHROMAKEY]}
          onSave={() => saveSection(FEATURE_VIDEO_CHROMAKEY, form.videoChromakey)}
        >
          <Toggle
            label="啟用影片綠幕去背"
            checked={form.videoChromakey.enabled}
            onChange={(v) =>
              patch("videoChromakey", { ...form.videoChromakey, enabled: v }, FEATURE_VIDEO_CHROMAKEY)
            }
          />
          <NumField
            label="每支影片點數"
            hint="預設 25 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.videoChromakey.pricePoints}
            min={0}
            onChange={(v) =>
              patch("videoChromakey", { ...form.videoChromakey, pricePoints: v }, FEATURE_VIDEO_CHROMAKEY)
            }
          />
        </Section>
        <Section
          title="35. 影片畫面穩定"
          where="影片工具「影片畫面穩定」的開關與每支影片點數（傳統演算法穩定，非 AI；瀏覽器端處理）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_VIDEO_STABILIZE]}
          saved={!!saved[FEATURE_VIDEO_STABILIZE]}
          saveFailed={!!saveFailed[FEATURE_VIDEO_STABILIZE]}
          saving={!!saving[FEATURE_VIDEO_STABILIZE]}
          onSave={() => saveSection(FEATURE_VIDEO_STABILIZE, form.videoStabilize)}
        >
          <Toggle
            label="啟用影片畫面穩定"
            checked={form.videoStabilize.enabled}
            onChange={(v) =>
              patch("videoStabilize", { ...form.videoStabilize, enabled: v }, FEATURE_VIDEO_STABILIZE)
            }
          />
          <NumField
            label="每支影片點數"
            hint="預設 25 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.videoStabilize.pricePoints}
            min={0}
            onChange={(v) =>
              patch("videoStabilize", { ...form.videoStabilize, pricePoints: v }, FEATURE_VIDEO_STABILIZE)
            }
          />
        </Section>
        <Section
          title="36. 影片抽幀打包"
          where="影片工具「影片抽幀打包」的開關與每次抽幀點數（一次最多 300 張 JPG 打包 ZIP，非 AI；瀏覽器端處理）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_VIDEO_FRAMES]}
          saved={!!saved[FEATURE_VIDEO_FRAMES]}
          saveFailed={!!saveFailed[FEATURE_VIDEO_FRAMES]}
          saving={!!saving[FEATURE_VIDEO_FRAMES]}
          onSave={() => saveSection(FEATURE_VIDEO_FRAMES, form.videoFrames)}
        >
          <Toggle
            label="啟用影片抽幀打包"
            checked={form.videoFrames.enabled}
            onChange={(v) =>
              patch("videoFrames", { ...form.videoFrames, enabled: v }, FEATURE_VIDEO_FRAMES)
            }
          />
          <NumField
            label="每次抽幀點數"
            hint="預設 15 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.videoFrames.pricePoints}
            min={0}
            onChange={(v) =>
              patch("videoFrames", { ...form.videoFrames, pricePoints: v }, FEATURE_VIDEO_FRAMES)
            }
          />
        </Section>
        <Section
          title="37. 人臉自動馬賽克"
          where="圖片工具「人臉自動馬賽克」的開關與每張照片點數（AI 偵測在瀏覽器端執行，照片不上傳）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_FACE_BLUR]}
          saved={!!saved[FEATURE_FACE_BLUR]}
          saveFailed={!!saveFailed[FEATURE_FACE_BLUR]}
          saving={!!saving[FEATURE_FACE_BLUR]}
          onSave={() => saveSection(FEATURE_FACE_BLUR, form.faceBlur)}
        >
          <Toggle
            label="啟用人臉自動馬賽克"
            checked={form.faceBlur.enabled}
            onChange={(v) =>
              patch("faceBlur", { ...form.faceBlur, enabled: v }, FEATURE_FACE_BLUR)
            }
          />
          <NumField
            label="每張照片點數"
            hint="預設 15 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.faceBlur.pricePoints}
            min={0}
            onChange={(v) =>
              patch("faceBlur", { ...form.faceBlur, pricePoints: v }, FEATURE_FACE_BLUR)
            }
          />
        </Section>
        <Section
          title="38. 相似照片查找"
          where="圖片工具「相似照片查找」的開關與每次比對點數（一次最多 100 張，視覺雜湊分群，非 AI；瀏覽器端處理）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_SIMILAR_PHOTOS]}
          saved={!!saved[FEATURE_SIMILAR_PHOTOS]}
          saveFailed={!!saveFailed[FEATURE_SIMILAR_PHOTOS]}
          saving={!!saving[FEATURE_SIMILAR_PHOTOS]}
          onSave={() => saveSection(FEATURE_SIMILAR_PHOTOS, form.similarPhotos)}
        >
          <Toggle
            label="啟用相似照片查找"
            checked={form.similarPhotos.enabled}
            onChange={(v) =>
              patch("similarPhotos", { ...form.similarPhotos, enabled: v }, FEATURE_SIMILAR_PHOTOS)
            }
          />
          <NumField
            label="每次比對點數"
            hint="預設 10 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.similarPhotos.pricePoints}
            min={0}
            onChange={(v) =>
              patch("similarPhotos", { ...form.similarPhotos, pricePoints: v }, FEATURE_SIMILAR_PHOTOS)
            }
          />
        </Section>
        <Section
          title="39. 照片去 EXIF"
          where="圖片工具「照片去 EXIF」的開關與每次去除點數（一次最多 50 張，驗證零中繼資料才扣點，非 AI；瀏覽器端處理）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_EXIF_STRIP]}
          saved={!!saved[FEATURE_EXIF_STRIP]}
          saveFailed={!!saveFailed[FEATURE_EXIF_STRIP]}
          saving={!!saving[FEATURE_EXIF_STRIP]}
          onSave={() => saveSection(FEATURE_EXIF_STRIP, form.exifStrip)}
        >
          <Toggle
            label="啟用照片去 EXIF"
            checked={form.exifStrip.enabled}
            onChange={(v) =>
              patch("exifStrip", { ...form.exifStrip, enabled: v }, FEATURE_EXIF_STRIP)
            }
          />
          <NumField
            label="每次去除點數"
            hint="預設 5 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.exifStrip.pricePoints}
            min={0}
            onChange={(v) =>
              patch("exifStrip", { ...form.exifStrip, pricePoints: v }, FEATURE_EXIF_STRIP)
            }
          />
        </Section>

        <Section
          title="40. PDF 表格擷取"
          where="PDF 工具「PDF 表格擷取」的開關與每次擷取點數（預覽免費、下載才扣點，非 AI；瀏覽器端座標分群）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_PDF_TABLE]}
          saved={!!saved[FEATURE_PDF_TABLE]}
          saveFailed={!!saveFailed[FEATURE_PDF_TABLE]}
          saving={!!saving[FEATURE_PDF_TABLE]}
          onSave={() => saveSection(FEATURE_PDF_TABLE, form.pdfTable)}
        >
          <Toggle
            label="啟用 PDF 表格擷取"
            checked={form.pdfTable.enabled}
            onChange={(v) =>
              patch("pdfTable", { ...form.pdfTable, enabled: v }, FEATURE_PDF_TABLE)
            }
          />
          <NumField
            label="每次擷取點數"
            hint="預設 15 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.pdfTable.pricePoints}
            min={0}
            onChange={(v) =>
              patch("pdfTable", { ...form.pdfTable, pricePoints: v }, FEATURE_PDF_TABLE)
            }
          />
        </Section>
        <Section
          title="41. 掃描 PDF 變可搜尋"
          where="PDF 工具「掃描 PDF 變可搜尋」的開關與每份文件點數（一次最多 20 頁，AI 文字辨識在瀏覽器端執行，檔案不上傳）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_PDF_SEARCHABLE]}
          saved={!!saved[FEATURE_PDF_SEARCHABLE]}
          saveFailed={!!saveFailed[FEATURE_PDF_SEARCHABLE]}
          saving={!!saving[FEATURE_PDF_SEARCHABLE]}
          onSave={() => saveSection(FEATURE_PDF_SEARCHABLE, form.pdfSearchable)}
        >
          <Toggle
            label="啟用掃描 PDF 變可搜尋"
            checked={form.pdfSearchable.enabled}
            onChange={(v) =>
              patch("pdfSearchable", { ...form.pdfSearchable, enabled: v }, FEATURE_PDF_SEARCHABLE)
            }
          />
          <NumField
            label="每份文件點數"
            hint="預設 20 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.pdfSearchable.pricePoints}
            min={0}
            onChange={(v) =>
              patch("pdfSearchable", { ...form.pdfSearchable, pricePoints: v }, FEATURE_PDF_SEARCHABLE)
            }
          />
        </Section>
        <Section
          title="42. 字幕檔翻譯"
          where="影片工具「字幕檔翻譯」的開關與文字模型（伺服器端 AI 翻譯，一次最多 1000 條，點數依實際用量計算、成功才扣點）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕翻譯。"
          isDefault={!inDb[FEATURE_SUBTITLE_FILE_TRANSLATE]}
          saved={!!saved[FEATURE_SUBTITLE_FILE_TRANSLATE]}
          saveFailed={!!saveFailed[FEATURE_SUBTITLE_FILE_TRANSLATE]}
          saving={!!saving[FEATURE_SUBTITLE_FILE_TRANSLATE]}
          onSave={() => saveSection(FEATURE_SUBTITLE_FILE_TRANSLATE, form.subtitleFileTranslate)}
        >
          <Toggle
            label="啟用字幕檔翻譯"
            checked={form.subtitleFileTranslate.enabled}
            onChange={(v) =>
              patch("subtitleFileTranslate", { ...form.subtitleFileTranslate, enabled: v }, FEATURE_SUBTITLE_FILE_TRANSLATE)
            }
          />
          <p className="text-xs text-[#64748B]">點數依實際用量計算，費率在第 44 區「文字 AI 用量計價」調整。</p>
          <TextField
            label="文字模型 ID（model）"
            hint="與字幕翻譯、AI 文案共用已驗證的文字模型：nvidia/nemotron-3.5-bolt-e4b（2026-12-06 對 NVIDIA live /v1/models 確認）。留空會讓字幕檔翻譯停用，請勿填未驗證的模型。"
            value={form.subtitleFileTranslate.model}
            placeholder="nvidia/nemotron-3.5-bolt-e4b"
            onChange={(v) =>
              patch("subtitleFileTranslate", { ...form.subtitleFileTranslate, model: v }, FEATURE_SUBTITLE_FILE_TRANSLATE)
            }
          />
        </Section>
        <Section
          title="43. 響度正規化"
          where="音訊工具「響度正規化」的開關與每段音檔／影片點數（傳統演算法，非 AI；瀏覽器端量測與調整）。關掉時工具頁會顯示暫停開放，伺服器端也會拒絕建立任務。"
          isDefault={!inDb[FEATURE_AUDIO_LOUDNORM]}
          saved={!!saved[FEATURE_AUDIO_LOUDNORM]}
          saveFailed={!!saveFailed[FEATURE_AUDIO_LOUDNORM]}
          saving={!!saving[FEATURE_AUDIO_LOUDNORM]}
          onSave={() => saveSection(FEATURE_AUDIO_LOUDNORM, form.audioLoudnorm)}
        >
          <Toggle
            label="啟用響度正規化"
            checked={form.audioLoudnorm.enabled}
            onChange={(v) =>
              patch("audioLoudnorm", { ...form.audioLoudnorm, enabled: v }, FEATURE_AUDIO_LOUDNORM)
            }
          />
          <NumField
            label="每段音檔／影片點數"
            hint="預設 10 點；伺服器端以此價計費（會員日／生日特惠與全站活動折扣照常套用）。"
            value={form.audioLoudnorm.pricePoints}
            min={0}
            onChange={(v) =>
              patch("audioLoudnorm", { ...form.audioLoudnorm, pricePoints: v }, FEATURE_AUDIO_LOUDNORM)
            }
          />
        </Section>
        <Section
          title="44. 文字 AI 用量計價"
          where="AI 文案產生、字幕翻譯、字幕檔翻譯、AI OCR 的收費方式：依實際消耗的 token 計價，用越多越貴。點數 = clamp(ceil(總 token / 1000 × 每千 token 點數), 最低點數, 單次上限)，之後再套用全站活動與會員日／生日折扣。使用者介面只顯示點數（預估／實際），不顯示費率；token 用量在 /admin/ai-usage 查看。"
          isDefault={!inDb[FEATURE_AI_TOKEN_PRICING]}
          saved={!!saved[FEATURE_AI_TOKEN_PRICING]}
          saveFailed={!!saveFailed[FEATURE_AI_TOKEN_PRICING]}
          saving={!!saving[FEATURE_AI_TOKEN_PRICING]}
          onSave={() => saveSection(FEATURE_AI_TOKEN_PRICING, form.aiTokenPricing)}
        >
          <NumField
            label="每 1000 token 點數"
            hint="預設 10 點。例如消耗約 4000 token 收約 40 點（折扣前）。"
            value={form.aiTokenPricing.ratePer1000Tokens}
            min={0}
            onChange={(v) =>
              patch("aiTokenPricing", { ...form.aiTokenPricing, ratePer1000Tokens: v }, FEATURE_AI_TOKEN_PRICING)
            }
          />
          <NumField
            label="單次最低點數"
            hint="預設 10 點；工具列表顯示「10 點起」。用量再少也至少收這個數字（折扣前）。"
            value={form.aiTokenPricing.minPoints}
            min={0}
            onChange={(v) =>
              patch("aiTokenPricing", { ...form.aiTokenPricing, minPoints: v }, FEATURE_AI_TOKEN_PRICING)
            }
          />
          <NumField
            label="單次上限點數"
            hint="預設 150 點；用量再多單次最多收這個數字（折扣前）。執行前會先確認餘額足以支付上限價，成功後退回差額。"
            value={form.aiTokenPricing.capPoints}
            min={0}
            onChange={(v) =>
              patch("aiTokenPricing", { ...form.aiTokenPricing, capPoints: v }, FEATURE_AI_TOKEN_PRICING)
            }
          />
        </Section>
      </div>
    </div>
  );
}
