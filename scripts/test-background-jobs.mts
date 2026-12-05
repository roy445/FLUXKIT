// 背景工作 + 進度單調 + 方案檔案上限測試
// 執行：npm run test:background-jobs
// 進度條來回跑的 bug、背景執行與迷你指示器、方案單檔上限調整。
// 純函式／原始檔檢查，不需要瀏覽器；真實瀏覽器行為由 CDP 檢查覆蓋。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { clampProgressValue, createMonotonicProgress } from "../src/lib/progress";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (f: string) => readFileSync(f, "utf-8");

// ---------- 單調進度 helper ----------
check("clampProgressValue：非數字→0、負數→0、超過 100→100、小數四捨五入", () => {
  assert.equal(clampProgressValue(NaN), 0);
  assert.equal(clampProgressValue(Infinity), 0);
  assert.equal(clampProgressValue(-5), 0);
  assert.equal(clampProgressValue(120), 100);
  assert.equal(clampProgressValue(42.6), 43);
  assert.equal(clampProgressValue(0), 0);
  assert.equal(clampProgressValue(100), 100);
});

check("createMonotonicProgress：回報倒退時顯示值停在最高點，只更新訊息", () => {
  const seen: Array<[number, string]> = [];
  const p = createMonotonicProgress((pct, msg) => seen.push([pct, msg]));
  p.report(20, "第一段");
  p.report(80, "快好了");
  p.report(30, "第二個檔案從頭跑"); // FFmpeg 多檔：下一個 exec 從 0 開始
  p.report(0, "合併 fallback 重新編碼");
  p.report(81, "繼續");
  assert.deepEqual(seen.map(([pct]) => pct), [20, 80, 80, 80, 81], "顯示進度絕不倒退");
  assert.equal(seen[2][1], "第二個檔案從頭跑", "訊息仍要更新，讓使用者知道現在在做什麼");
  assert.equal(p.value(), 81);
});

check("createMonotonicProgress：reset 後可重新開始，complete 固定 100", () => {
  const seen: number[] = [];
  const p = createMonotonicProgress((pct) => seen.push(pct));
  p.report(50, "a");
  p.reset("重新開始");
  assert.equal(p.value(), 0);
  p.report(10, "b");
  p.complete("完成");
  assert.equal(p.value(), 100);
  assert.deepEqual(seen, [50, 0, 10, 100]);
});

// ---------- 換頁進度條：不再左右來回掃 ----------
check("換頁進度條：動畫不是無限循環，沒有 translateX 跳回", () => {
  const css = src("src/app/globals.css");
  const nav = css.slice(css.indexOf("@keyframes nav-progress"));
  assert.ok(nav.length > 0, "nav-progress keyframes must exist");
  assert.ok(!/infinite/.test(nav.slice(0, 400)), "換頁進度條絕不能 infinite 循環");
  assert.ok(!/translateX/.test(nav.slice(0, 400)), "換頁進度條絕不能用 translateX 左右滑動");
  assert.ok(/width:\s*0%/.test(nav) && /width:\s*90%/.test(nav), "進度條應一次長到 90% 就停住");
  const comp = src("src/components/NavigationProgress.tsx");
  assert.ok(!comp.includes("w-1/3"), "進度條寬度由動畫控制，不再是固定 w-1/3 的滑塊");
});

// ---------- 背景執行器在 layout ----------
check("layout：JobRunnerProvider 包住 main，換頁時 provider 不卸載", () => {
  const layout = src("src/app/layout.tsx");
  assert.ok(layout.includes("JobRunnerProvider"), "layout must use JobRunnerProvider");
  assert.ok(layout.includes("<JobRunnerProvider>"), "provider must wrap the page content");
  assert.ok(layout.includes("<main>{children}</main>"), "main must be inside the provider");
});

check("JobRunner：同一時間只跑一個工作，已有工作進行中時 startJob 回傳 null", () => {
  const runner = src("src/components/JobRunner.tsx");
  assert.ok(runner.includes("if (jobRef.current?.status === \"running\") return null;"), "single-job guard must exist");
  assert.ok(runner.includes("createMonotonicProgress"), "provider must report progress monotonically");
  assert.ok(runner.includes("dismissJob"), "completed/failed jobs must be dismissible");
});

check("迷你指示器：右下角固定、安全區、只在工作頁面以外出現、可收起、可點回工作頁", () => {
  const runner = src("src/components/JobRunner.tsx");
  assert.ok(runner.includes("fixed z-[90]"), "widget must be fixed above content");
  assert.ok(runner.includes("env(safe-area-inset-bottom)") && runner.includes("env(safe-area-inset-right)"), "widget must respect mobile safe areas");
  assert.ok(runner.includes("if (pathname === job.returnUrl) return null;"), "widget must hide on the job page itself");
  assert.ok(runner.includes("router.push(job.returnUrl)"), "clicking the widget must return to the job page");
  assert.ok(runner.includes("setMinimized(true)"), "widget must be minimizable");
  assert.ok(runner.includes("job.progress"), "widget must show live progress");
});

// ---------- 工作區都走背景執行器 ----------
const WORKSPACES: Array<[string, string]> = [
  ["src/components/ToolWorkspace.tsx", "通用工具"],
  ["src/components/SubtitleWorkspace.tsx", "vid-subtitles"],
  ["src/components/RepairWorkspace.tsx", "img-repair"],
  ["src/components/WatermarkWorkspace.tsx", "img-watermark"],
  ["src/components/WatermarkRemoveWorkspace.tsx", "img-watermark-remove"],
  ["src/components/VideoWatermarkWorkspace.tsx", "vid-watermark"],
  ["src/components/VideoWatermarkRemoveWorkspace.tsx", "vid-watermark-remove"],
];
for (const [file, label] of WORKSPACES) {
  check(`工作區 ${label}：經 JobRunner 執行，不再自己管 running/progress`, () => {
    assert.ok(existsSync(file), `${file} must exist`);
    const code = src(file);
    assert.ok(code.includes("useJobRunner"), `${label} must use useJobRunner`);
    assert.ok(code.includes("startJob("), `${label} must start jobs via startJob`);
    assert.ok(!code.includes("setProgress("), `${label} must not set progress directly anymore`);
    assert.ok(!code.includes("setRunning("), `${label} must not own running state anymore`);
    assert.ok(!code.includes("請勿關閉視窗"), `${label} must not tell users not to leave the page`);
  });
}

check("工作區：進度卡片文案改為可離開頁面、背景繼續", () => {
  for (const [file] of WORKSPACES) {
    const code = src(file);
    if (code.includes("背景繼續")) {
      assert.ok(code.includes("可以離開此頁面，工作會在背景繼續"), `${file} background copy must be exact`);
    }
  }
  const tw = src("src/components/ToolWorkspace.tsx");
  assert.ok(tw.includes("可以離開此頁面，工作會在背景繼續，右下角可隨時點回來看"), "ToolWorkspace must carry the background copy");
});

// ---------- 方案單檔上限 ----------
check("方案上限：seed 改為免費 50 / PRO 500 / ULTIMATE 1000，階梯分明", () => {
  const seed = src("src/lib/seed.ts");
  assert.ok(seed.includes('slug: "free"') && /slug: "free"[^}]*maxFileSizeMb: 50/.test(seed), "free must be 50MB in seed");
  assert.ok(/slug: "professional"[^}]*maxFileSizeMb: 500/.test(seed), "professional must be 500MB in seed");
  assert.ok(/slug: "ultimate"[^}]*maxFileSizeMb: 1000/.test(seed), "ultimate must be 1000MB in seed");
  assert.ok(!/slug: "free"[^}]*maxFileSizeMb: 25/.test(seed), "old 25MB free limit must be gone from seed");
  assert.ok(seed.includes("maxFileSizeMb 是不參與任何檢查") || seed.includes("不參與任何檢查"), "seed must document that per-tool maxFileSizeMb is unenforced");
});

check("方案上限：SQL 遷移檔與 seed 數字一致，線上套用路徑存在", () => {
  const sql = src("scripts/sql/plan-file-limits.sql");
  assert.ok(sql.includes("max_file_size_mb = 50") && sql.includes("slug = 'free'"), "SQL must set free to 50");
  assert.ok(sql.includes("max_file_size_mb = 500") && sql.includes("slug = 'professional'"), "SQL must set professional to 500");
  assert.ok(sql.includes("max_file_size_mb = 1000") && sql.includes("slug = 'ultimate'"), "SQL must set ultimate to 1000");
  assert.ok(sql.includes("onConflictDoNothing"), "SQL must explain why seed alone does not update live rows");
});

check("方案上限：預設值與 fallback 全部跟免費方案一致（50MB），沒有殘留 25", () => {
  const schema = src("src/db/schema.ts");
  // plans 表預設值是免費方案上限；processingTools 的 25 是未執行的佔位值（seed 有註解說明）。
  const plansBlock = schema.slice(schema.indexOf("export const plans"), schema.indexOf("export const plans") + 1200);
  assert.ok(plansBlock.includes("maxFileSizeMb") && plansBlock.includes(".default(50)"), "plans table default must be 50");
  const auth = src("src/lib/auth.ts");
  assert.ok(auth.includes("maxFileSizeMb: plan?.maxFileSizeMb ?? 50"), "auth fallback must be 50");
  for (const [file] of WORKSPACES) {
    const code = src(file);
    assert.ok(!code.includes("?? 25"), `${file} must not fall back to the old 25MB`);
  }
  // 超檔錯誤不能被清掉：ToolWorkspace.addFiles 曾在迴圈後無條件
  // setError("")，同一次更新把上限錯誤蓋掉，檔案被靜悄悄擋下。
  const tw = src("src/components/ToolWorkspace.tsx");
  assert.ok(tw.includes("if (!rejected) setError(\"\")"), "over-limit error must survive when a file is rejected");
});

check("方案上限：/pricing 與儀表板從資料庫讀上限，不寫死數字", () => {
  const pricing = src("src/app/pricing/page.tsx");
  assert.ok(pricing.includes("p.maxFileSizeMb"), "pricing must read the limit from the plan row");
  assert.ok(!/單檔上限 (25|200|500)MB/.test(pricing), "pricing must not hardcode the old limits");
});

console.log(`\n  ${passed} checks passed`);
