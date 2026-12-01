// PWA unit/static tests (tsx 執行）
// 執行：npm run test:pwa
// 不需要瀏覽器或伺服器；檢查 manifest 內容、圖示 PNG、SW 快取策略、
// layout/Header 接線。真機檢查（manifest 實際回應、SW 註冊、
// beforeinstallprompt）由 /tmp/qa-render/pwa-qa.mjs 做。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { PWA_MANIFEST } from "../src/lib/pwa-manifest";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

function pngSize(buf: Buffer): { w: number; h: number } {
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "PNG 簽名");
  assert.equal(buf.toString("ascii", 12, 16), "IHDR", "PNG IHDR");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

// ---------- manifest ----------
const m = PWA_MANIFEST;
check("manifest: 名稱與 standalone 顯示", () => {
  assert.equal(m.name, "FLUXKIT");
  assert.equal(m.short_name, "FLUXKIT");
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "/");
});
check("manifest: 品牌色（預設天藍）", () => {
  assert.equal(m.theme_color, "#0284C7");
  assert.equal(m.background_color, "#F8FAFC");
});
check("manifest: 圖示 192/512 + maskable", () => {
  const icons = m.icons ?? [];
  const by = (sizes: string, purpose?: string) =>
    icons.find((i) => i.sizes === sizes && (purpose ? i.purpose === purpose : !i.purpose));
  assert.ok(by("192x192"), "192 圖示");
  assert.ok(by("512x512"), "512 圖示");
  const mask = icons.find((i) => i.purpose === "maskable");
  assert.ok(mask, "maskable 圖示");
  assert.equal(mask.sizes, "512x512");
});

// ---------- 圖示檔案 ----------
const iconsDir = "public/icons";
check("圖示：PNG 存在且尺寸正確", () => {
  for (const [file, w, h] of [
    ["icon-192.png", 192, 192],
    ["icon-512.png", 512, 512],
    ["icon-maskable-512.png", 512, 512],
  ] as const) {
    const buf = readFileSync(`${iconsDir}/${file}`);
    const size = pngSize(buf);
    assert.equal(size.w, w, `${file} 寬`);
    assert.equal(size.h, h, `${file} 高`);
    assert.ok(buf.length > 1024, `${file} 不是空圖`);
  }
});
check("圖示：maskable 與一般 512 不是同一張圖", () => {
  const plain = readFileSync(`${iconsDir}/icon-512.png`);
  const mask = readFileSync(`${iconsDir}/icon-maskable-512.png`);
  assert.ok(!plain.equals(mask), "maskable 有留白邊距");
});

// ---------- service worker ----------
const sw = readFileSync("public/sw.js", "utf8");
check("SW：版本化快取 + skipWaiting + clients.claim", () => {
  assert.match(sw, /const CACHE_NAME = "fluxkit-pwa-v\d+"/);
  assert.ok(sw.includes("self.skipWaiting()"));
  assert.ok(sw.includes("self.clients.claim()"));
});
check("SW：只預快取離線殼層，不預快取動態首頁", () => {
  const precache = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
  assert.ok(precache, "PRECACHE 列表");
  const entries = precache[1].match(/"([^"]+)"/g)?.map((s) => s.replace(/"/g, "")) ?? [];
  assert.ok(entries.includes("/offline"), "預快取 /offline");
  assert.ok(entries.includes("/manifest.webmanifest"), "預快取 manifest");
  assert.ok(entries.every((e) => e.startsWith("/icons/") || e === "/offline" || e === "/manifest.webmanifest"));
  assert.ok(!entries.includes("/"), "不預快取 /（動態首頁）");
});
check("SW：API 永遠走網路，不快取", () => {
  assert.ok(sw.includes('url.pathname.startsWith("/api/")'));
});
check("SW：頁面 network-first，離線回 /offline；不假裝工具可用", () => {
  assert.ok(sw.includes('request.mode === "navigate"'));
  assert.ok(sw.includes('caches.match("/offline")'));
});
check("SW：/_next/static/* cache-first（雜湊不變資產）", () => {
  assert.ok(sw.includes('url.pathname.startsWith("/_next/static/")'));
});

// ---------- 接線 ----------
const layout = readFileSync("src/app/layout.tsx", "utf8");
check("layout：manifest + apple-touch-icon + theme-color + PwaRegister", () => {
  assert.ok(layout.includes('manifest: "/manifest.webmanifest"'));
  assert.ok(layout.includes('apple: "/icons/icon-192.png"'));
  assert.ok(layout.includes('themeColor: "#0284C7"'));
  assert.ok(layout.includes("<PwaRegister />"));
});
const header = readFileSync("src/components/Header.tsx", "utf8");
check("Header：掛上 InstallButton", () => {
  assert.ok(header.includes('import { InstallButton } from "./InstallButton"'));
  assert.ok(header.includes("<InstallButton />"));
});
const installBtn = readFileSync("src/components/InstallButton.tsx", "utf8");
check("InstallButton：beforeinstallprompt + 7 天不再顯示", () => {
  assert.ok(installBtn.includes("beforeinstallprompt"));
  assert.ok(installBtn.includes("appinstalled"));
  assert.ok(installBtn.includes("fluxkit-install-dismissed-at"));
  assert.ok(installBtn.includes("7 * 24 * 60 * 60 * 1000"));
  assert.ok(installBtn.includes("(display-mode: standalone)"));
});
check("InstallButton：讀取 beforeInteractive 腳本預存的事件（防 hydration 搶跑）", () => {
  assert.ok(installBtn.includes("INSTALL_PROMPT_WINDOW_KEY"), "reads the stashed event on mount");
  assert.ok(layout.includes("pwa-install-capture"), "layout injects the capture script");
  assert.ok(layout.includes("beforeInteractive"), "capture runs before hydration");
});
const register = readFileSync("src/components/PwaRegister.tsx", "utf8");
check("PwaRegister：只在正式環境註冊 /sw.js", () => {
  assert.ok(register.includes('navigator.serviceWorker.register("/sw.js")'));
  assert.ok(register.includes('process.env.NODE_ENV !== "production"'));
});
check("離線頁：存在且 force-static", () => {
  assert.ok(existsSync("src/app/offline/page.tsx"));
  const offline = readFileSync("src/app/offline/page.tsx", "utf8");
  assert.ok(offline.includes('export const dynamic = "force-static"'));
  assert.ok(offline.includes("你目前離線"));
});

console.log(`\ntest:pwa: ${passed} checks passed`);
