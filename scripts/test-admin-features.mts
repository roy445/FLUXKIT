// 管理員「功能設定」頁的設定合約測試：
//  (A) FEATURE_DEFAULTS 包含 43 個功能的 key，且每個預設值形狀正確；
//  (B) getFeatureSetting 真的讀資料庫：DB 缺 key 時回傳預設值，
//      DB 有部分值時以 DB 為準、缺的欄位用預設值補齊（逐鍵合併）。
// 資料庫來源（依序）：DATABASE_URL → 本機已有的 Postgres（5433/5432）
// → 自動起一個臨時 Postgres 叢集（用完即刪）。測試只動 5 個 feature key，
// 結束後會還原成測試前的內容；自動建的庫／叢集結束後會整個刪掉。
//   npx tsx scripts/test-admin-features.mts
//   DATABASE_URL=postgres://... npx tsx scripts/test-admin-features.mts
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function run(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 120_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} ${args.join(" ")}：${stderr || err.message}`));
      else resolve({ stdout, stderr });
    });
  });
}

const TEST_DB = "fluxkit_features_test";
// 本次 DB 測試會寫入的 key（結束後還原）。
const TOUCHED_KEYS = ["feature_quick_search", "feature_jobs_list", "feature_pinned_tools", "feature_onboarding", "feature_annual_billing"];

// ---- 資料庫準備 ----
let databaseUrl = process.env.DATABASE_URL;
let adminPool: Pool | null = null;
let createdDb = false;
let stopThrowaway: (() => Promise<void>) | null = null;

async function tryServer(host: string, port: number): Promise<Pool | null> {
  const p = new Pool({ host, port, user: "postgres", database: "postgres", connectionTimeoutMillis: 1500 });
  try {
    await p.query("SELECT 1");
    return p;
  } catch {
    await p.end().catch(() => undefined);
    return null;
  }
}

async function useExistingServer(): Promise<boolean> {
  // 候選：本機測試用 Postgres（socket）與常見的 TCP 埠。
  const candidates: [string, number][] = [
    ["/tmp/v7pg", 5433],
    ["127.0.0.1", 5433],
    ["127.0.0.1", 5432],
  ];
  for (const [host, port] of candidates) {
    const p = await tryServer(host, port);
    if (!p) continue;
    adminPool = p;
    const exists = await p.query("SELECT 1 FROM pg_database WHERE datname = $1", [TEST_DB]);
    if (exists.rowCount === 0) {
      await p.query(`CREATE DATABASE "${TEST_DB}"`);
      createdDb = true;
    }
    databaseUrl =
      host.startsWith("/")
        ? `postgres://postgres@/${TEST_DB}?host=${host}&port=${port}`
        : `postgres://postgres@127.0.0.1:${port}/${TEST_DB}`;
    return true;
  }
  return false;
}

async function startThrowawayPostgres(): Promise<boolean> {
  // 找 postgres 工具（/usr/lib/postgresql/<版>/bin/initdb）。
  const base = "/usr/lib/postgresql";
  let bin: string | null = null;
  try {
    const versions = readdirSync(base).filter((v) => existsSync(join(base, v, "bin", "initdb"))).sort();
    if (versions.length > 0) bin = join(base, versions[versions.length - 1], "bin");
  } catch {
    bin = null;
  }
  if (!bin) return false;
  const dir = mkdtempSync(join(tmpdir(), "fluxkit-test-pg-"));
  const port = 54399;
  // initdb 不能用 root 跑；若是 root，改用 postgres 使用者執行。
  const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
  if (asRoot) await run("chown", ["postgres:postgres", dir]);
  const sh = async (command: string) => {
    if (asRoot) await run("su", ["postgres", "-c", command]);
    else await run("sh", ["-c", command]);
  };
  try {
    await sh(`"${join(bin, "initdb")}" -D "${join(dir, "data")}" -U postgres --auth=trust > "${join(dir, "init.log")}" 2>&1`);
    await sh(
      `"${join(bin, "pg_ctl")}" -D "${join(dir, "data")}" -o "-p ${port} -k ${dir} -c listen_addresses=127.0.0.1" -l "${join(dir, "log")}" -w start`,
    );
    await sh(`"${join(bin, "createdb")}" -h "${dir}" -p ${port} -U postgres "${TEST_DB}"`);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    console.log(`臨時 Postgres 啟動失敗：${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
  databaseUrl = `postgres://postgres@/${TEST_DB}?host=${dir}&port=${port}`;
  stopThrowaway = async () => {
    try {
      await sh(`"${join(bin as string, "pg_ctl")}" -D "${join(dir, "data")}" -m fast -w stop`);
    } catch {
      // 停不掉也繼續清理目錄。
    }
    rmSync(dir, { recursive: true, force: true });
  };
  return true;
}

if (!databaseUrl) {
  if (!(await useExistingServer()) && !(await startThrowawayPostgres())) {
    console.log("找不到可用的 PostgreSQL，請用 DATABASE_URL 指定一個資料庫：");
    console.log("  DATABASE_URL=postgres://... npx tsx scripts/test-admin-features.mts");
    process.exit(1);
  }
}
process.env.DATABASE_URL = databaseUrl;

// DATABASE_URL 必須在 import 之前設定好（src/db 在載入時讀取它），所以用動態 import。
const {
  FEATURE_DEFAULTS,
  FEATURE_SETTING_KEYS,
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
  DEFAULT_JOBS_LIST,
  DEFAULT_ONBOARDING,
  DEFAULT_PINNED_TOOLS,
  DEFAULT_SOCIAL_PRESETS,
  DEFAULT_SUBTITLE_TRANSLATION,
  DEFAULT_QUESTS,
  DEFAULT_ANNUAL_BILLING,
  DEFAULT_CREDIT_PACKS,
  DEFAULT_PHOTO_TEMPLATES,
  DEFAULT_PHOTO_COLLAGE,
} = await import("../src/lib/feature-settings");
const {
  getFeatureSetting,
  getQuickSearchSettings,
} = await import("../src/lib/feature-settings-server");
const { pool } = await import("../src/db");

const snapshot = new Map<string, unknown>();
try {
  // system_settings 表（與 src/db/schema.ts 的定義一致；已存在時不動它）。
  await pool.query(
    `CREATE TABLE IF NOT EXISTS system_settings (
      key text PRIMARY KEY,
      value jsonb NOT NULL,
      updated_at timestamptz DEFAULT now() NOT NULL
    )`,
  );
  // 快照：記下本次會動的 key 原本的值，結束後還原。
  for (const key of TOUCHED_KEYS) {
    const r = await pool.query("SELECT value FROM system_settings WHERE key = $1", [key]);
    if (r.rowCount && r.rowCount > 0) snapshot.set(key, r.rows[0].value);
  }

  console.log("== (A) 44 個 key 都在 FEATURE_DEFAULTS ==");
  check("FEATURE_SETTING_KEYS 共 44 個", FEATURE_SETTING_KEYS.length === 44, `實際 ${FEATURE_SETTING_KEYS.length} 個`);
  check("44 個 key 皆不重複", new Set(FEATURE_SETTING_KEYS).size === 44);
  check(
    "每個 key 在 FEATURE_DEFAULTS 都有預設值",
    FEATURE_SETTING_KEYS.every((k: string) => k in FEATURE_DEFAULTS),
  );
  check("FEATURE_DEFAULTS 剛好 44 個 key（不多不少）", Object.keys(FEATURE_DEFAULTS).length === 44);
  const expectedKeys = [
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
  ];
  check(
    "44 個 key 與合約一致",
    same([...FEATURE_SETTING_KEYS].sort(), [...expectedKeys].sort()),
    `實際：${[...FEATURE_SETTING_KEYS].sort().join(", ")}`,
  );

  console.log("== (A) 每個預設值都有 enabled 開關 ==");
  check(
    "43 個預設值都是物件且有 enabled（布林；用量計價費率設定無開關）",
    FEATURE_SETTING_KEYS.filter((k: string) => k !== FEATURE_AI_TOKEN_PRICING).every((k: string) => {
      const v = FEATURE_DEFAULTS[k] as Record<string, unknown>;
      return v !== null && typeof v === "object" && !Array.isArray(v) && typeof v.enabled === "boolean";
    }),
  );
  check("字幕翻譯預設開啟（模型已驗證：nvidia/nemotron-3.5-bolt-e4b）", (FEATURE_DEFAULTS[FEATURE_SUBTITLE_TRANSLATION] as { enabled: boolean }).enabled === true);
  check(
    "其餘 42 個功能預設開啟",
    FEATURE_SETTING_KEYS.filter(
      (k: string) => k !== FEATURE_SUBTITLE_TRANSLATION && k !== FEATURE_AI_TOKEN_PRICING,
    ).every(
      (k: string) => (FEATURE_DEFAULTS[k] as { enabled: boolean }).enabled === true,
    ),
  );

  console.log("== (A) 各功能預設值的欄位 ==");
  check("任務清單：保留 30 天", (FEATURE_DEFAULTS[FEATURE_JOBS_LIST] as { retentionDays: number }).retentionDays === 30);
  check(
    "新手導覽：完成獎勵 0 點（50 點註冊禮是另外的）",
    (FEATURE_DEFAULTS[FEATURE_ONBOARDING] as { bonusPoints: number }).bonusPoints === 0,
  );
  check(
    "新手導覽：步驟為 upload、checkin、ai_tool",
    same((FEATURE_DEFAULTS[FEATURE_ONBOARDING] as { steps: string[] }).steps, ["upload", "checkin", "ai_tool"]),
  );
  check("常用工具釘選：最多 8 個", (FEATURE_DEFAULTS[FEATURE_PINNED_TOOLS] as { maxPins: number }).maxPins === 8);
  check("新功能標籤：持續 14 天（2 週）", (FEATURE_DEFAULTS[FEATURE_NEW_TOOL_LABEL] as { windowDays: number }).windowDays === 14);
  const presets = (FEATURE_DEFAULTS[FEATURE_SOCIAL_PRESETS] as { presets: { id: string; name: string; width: number; height: number; active: boolean }[] }).presets;
  check("社群尺寸預設：4 個", presets.length === 4, `實際 ${presets.length} 個`);
  check(
    "社群尺寸預設：每筆都有 id/名稱/寬/高/啟用，寬高為正數",
    presets.every((p) => p.id && p.name && Number.isInteger(p.width) && p.width > 0 && Number.isInteger(p.height) && p.height > 0 && typeof p.active === "boolean"),
  );
  check("社群尺寸預設：4 個預設都啟用", presets.every((p) => p.active));
  check("社群尺寸預設：id 不重複", new Set(presets.map((p) => p.id)).size === presets.length);
  check(
    "字幕翻譯：依實際用量計價（無固定價）、model 為已驗證的 nvidia/nemotron-3.5-bolt-e4b",
    !("pricePoints" in (FEATURE_DEFAULTS[FEATURE_SUBTITLE_TRANSLATION] as Record<string, unknown>)) &&
      (FEATURE_DEFAULTS[FEATURE_SUBTITLE_TRANSLATION] as { model: string }).model === "nvidia/nemotron-3.5-bolt-e4b",
  );
  const quests = (FEATURE_DEFAULTS[FEATURE_QUESTS] as { quests: { id: string; title: string; description: string; condition: { type: string; count: number }; rewardPoints: number; active: boolean }[] }).quests;
  check("每週任務：3 個", quests.length === 3, `實際 ${quests.length} 個`);
  check(
    "每週任務：條件種類只用 distinct_tools / checkin_days / jobs_completed，次數與獎勵皆為正數",
    quests.every(
      (q) =>
        ["distinct_tools", "checkin_days", "jobs_completed"].includes(q.condition.type) &&
        q.condition.count > 0 &&
        q.rewardPoints > 0 &&
        q.title &&
        q.description &&
        q.active === true,
    ),
  );
  check("每週任務：id 不重複", new Set(quests.map((q) => q.id)).size === quests.length);
  check(
    "年繳方案：收 10 個月月費（等於送 2 個月）",
    (FEATURE_DEFAULTS[FEATURE_ANNUAL_BILLING] as { monthsCharged: number }).monthsCharged === 10,
  );
  check(
    "年繳方案：兩個 Stripe 價格 ID 預設皆為空（Wei 需先在 Stripe 建立）",
    same((FEATURE_DEFAULTS[FEATURE_ANNUAL_BILLING] as { priceIds: unknown }).priceIds, { professional: "", ultimate: "" }),
  );
  const packs = (FEATURE_DEFAULTS[FEATURE_CREDIT_PACKS] as { packs: { id: string; points: number; priceTwd: number; stripePriceId: string; active: boolean }[] }).packs;
  check("點數包：3 個", packs.length === 3, `實際 ${packs.length} 個`);
  const photoTpls = (FEATURE_DEFAULTS[FEATURE_PHOTO_TEMPLATES] as { pricePoints: number; templates: { id: string; name: string; active: boolean }[] });
  check(
    "照片套版：每次 12 點、5 個套版全開",
    photoTpls.pricePoints === 12 &&
      photoTpls.templates.length === 5 &&
      same(photoTpls.templates.map((t) => t.id), ["minimal", "travel", "food", "daily", "film"]) &&
      photoTpls.templates.every((t) => t.active && t.name),
  );
  const photoCollage = (FEATURE_DEFAULTS[FEATURE_PHOTO_COLLAGE] as { basePricePoints: number; perPhotoPoints: number; templates: { id: string; name: string; active: boolean }[] });
  check(
    "照片拼貼：首張 12 點、每多一張 2 點、22 個模板全開",
    photoCollage.basePricePoints === 12 &&
      photoCollage.perPhotoPoints === 2 &&
      photoCollage.templates.length === 22 &&
      same(photoCollage.templates.map((t) => t.id), ["recap-16", "recap-12", "recap-9", "recap-20", "recap-6", "recap-4", "recap-8", "grid-4", "grid-6", "grid-9", "grid-12", "grid-16", "grid-8", "grid-10", "duo-2", "hero-3", "hero-5", "hero-7", "film-6", "film-8", "polaroid-4", "polaroid-6"]) &&
      photoCollage.templates.every((t) => t.active && t.name),
  );
  check("照片拼貼：模板 id 不重複", new Set(photoCollage.templates.map((t) => t.id)).size === photoCollage.templates.length);
  check(
    "點數包：點數與售價為正數、Stripe 價格 ID 預設為空、皆啟用",
    packs.every((p) => p.points > 0 && p.priceTwd > 0 && p.stripePriceId === "" && p.active === true),
  );
  check("點數包：id 不重複", new Set(packs.map((p) => p.id)).size === packs.length);
  check("getQuickSearchSettings 是現成的讀取函式", typeof getQuickSearchSettings === "function");

  console.log("== (B) getFeatureSetting：DB 缺 key → 用預設值 ==");
  await pool.query("DELETE FROM system_settings WHERE key = $1", [FEATURE_JOBS_LIST]);
  check(
    "DB 沒有 feature_jobs_list 時回傳預設值",
    same(await getFeatureSetting(FEATURE_JOBS_LIST, DEFAULT_JOBS_LIST), DEFAULT_JOBS_LIST),
  );
  await pool.query("DELETE FROM system_settings WHERE key = $1", [FEATURE_QUICK_SEARCH]);
  check("捷徑函式：DB 沒有 key 時回傳 { enabled: true }", same(await getQuickSearchSettings(), { enabled: true }));

  console.log("== (B) getFeatureSetting：DB 部分值 → DB 為準、缺的用預設值補 ==");
  await pool.query(
    "INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [FEATURE_JOBS_LIST, JSON.stringify({ enabled: false })],
  );
  check(
    "DB 只有 { enabled: false } 時，retentionDays 補預設 30",
    same(await getFeatureSetting(FEATURE_JOBS_LIST, DEFAULT_JOBS_LIST), { enabled: false, retentionDays: 30 }),
  );
  await pool.query(
    "INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [FEATURE_ONBOARDING, JSON.stringify({ bonusPoints: 20, steps: ["upload"] })],
  );
  check(
    "DB 只有 bonusPoints/steps 時，enabled 補預設 true",
    same(await getFeatureSetting(FEATURE_ONBOARDING, DEFAULT_ONBOARDING), { enabled: true, bonusPoints: 20, steps: ["upload"] }),
  );
  await pool.query(
    "INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [FEATURE_ANNUAL_BILLING, JSON.stringify({ monthsCharged: 12 })],
  );
  check(
    "DB 只有 monthsCharged 時，priceIds 補預設（兩個皆空）",
    same(await getFeatureSetting(FEATURE_ANNUAL_BILLING, DEFAULT_ANNUAL_BILLING), {
      enabled: true,
      monthsCharged: 12,
      priceIds: { professional: "", ultimate: "" },
    }),
  );

  console.log("== (B) getFeatureSetting：DB 完整值 → 全部用 DB 的 ==");
  await pool.query(
    "INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [FEATURE_PINNED_TOOLS, JSON.stringify({ enabled: false, maxPins: 3 })],
  );
  check(
    "DB 有完整值時不混入預設值",
    same(await getFeatureSetting(FEATURE_PINNED_TOOLS, DEFAULT_PINNED_TOOLS), { enabled: false, maxPins: 3 }),
  );

  console.log("== (B) 合併是逐鍵（淺層）：巢狀物件整批取代 ==");
  await pool.query(
    "INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [FEATURE_ANNUAL_BILLING, JSON.stringify({ priceIds: { professional: "price_123" } })],
  );
  check(
    "DB 只給 priceIds.professional 時，ultimate 不會從預設值補回來（淺層合併）",
    same(await getFeatureSetting(FEATURE_ANNUAL_BILLING, DEFAULT_ANNUAL_BILLING), {
      enabled: true,
      monthsCharged: 10,
      priceIds: { professional: "price_123" },
    }),
    "管理員頁存檔時一律存整包物件，所以實務上不會缺另一邊",
  );
} finally {
  // 還原本次動過的 key，再關掉連線、清理臨時資料庫／叢集。
  for (const key of TOUCHED_KEYS) {
    if (snapshot.has(key)) {
      await pool.query(
        "INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [key, JSON.stringify(snapshot.get(key))],
      );
    } else {
      await pool.query("DELETE FROM system_settings WHERE key = $1", [key]);
    }
  }
  await pool.end();
  if (adminPool) {
    if (createdDb) await adminPool.query(`DROP DATABASE "${TEST_DB}"`).catch(() => undefined);
    await adminPool.end();
  }
  if (stopThrowaway) await stopThrowaway();
}

console.log(`\n功能設定合約：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
