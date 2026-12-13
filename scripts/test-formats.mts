// 新增輸出格式驗證（tsx 執行）
// 執行：npx tsx scripts/test-formats.mts
// 驗證方式：全部用真實檔案、真實輸出，不用 mock。
//  - ICO / TIFF：匯入 src/lib/engine/ico.ts、tiff.ts 的純編碼器，
//    以 Pillow 真實開檔驗證（格式、尺寸、像素），再以 `file` 驗證檔頭。
//  - MOV / FLAC / M4A：以系統 ffmpeg 用「引擎同款參數」轉碼，再以
//    ffprobe 驗證容器與編碼。MOV/FLAC/M4A 另已用 @ffmpeg/core@0.12.10
//    的 wasm 二進位實跑同款參數驗證（見任務回報，非本腳本內）。
//  - AVIF：以 headless Chromium 探測 Canvas 原生編碼支援；
//    實測目前沒有瀏覽器支援，因此引擎改為「不支援時報錯」，
//    本腳本同時檢查 image.ts 已無靜默改出 WebP 的 fallback。
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeIcoFromPng, parseIcoHeader } from "../src/lib/engine/ico";
import { encodeTiffFromRgb } from "../src/lib/engine/tiff";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TMP = mkdtempSync(join(tmpdir(), "fluxkit-formats-"));
console.log(`tmp: ${TMP}`);

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
function run(cmd: string, args: string[], opts: { cwd?: string } = {}) {
  return execFileSync(cmd, args, { encoding: "utf-8", cwd: opts.cwd, stdio: ["ignore", "pipe", "pipe"] });
}
function probe(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

// ---------- 0. 產生真實測試素材 ----------
const png = join(TMP, "test.png");
const mp4 = join(TMP, "test.mp4");
const wav = join(TMP, "test.wav");
const mp3 = join(TMP, "test.mp3");
run("python3", ["-c", [
  "from PIL import Image",
  "img = Image.new('RGBA', (64, 48))",
  "px = img.load()",
  "for y in range(48):",
  "    for x in range(64):",
  "        px[x, y] = (255, 0, 0, 255) if x < 32 else ((0, 0, 255, 128) if y < 24 else (0, 255, 0, 0))",
  `img.save(${JSON.stringify(png)})`,
  "print('png ok')",
].join("\n")]);
run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", mp4]);
run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=880:duration=3", "-ar", "44100", "-ac", "2", wav]);
run("ffmpeg", ["-y", "-v", "error", "-i", wav, "-c:a", "libmp3lame", "-b:a", "192k", mp3]);
console.log("fixtures ready");

// ---------- 1. ICO ----------
const pngBytes = new Uint8Array(readFileSync(png));
const pngDv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
const pngW = pngDv.getUint32(16, false);
const pngH = pngDv.getUint32(20, false);
const icoPath = join(TMP, "test.ico");
check("ICO：PNG 包進 ICO 容器，檔頭/尺寸/內嵌 PNG 簽章正確", () => {
  const ico = encodeIcoFromPng(pngBytes, pngW, pngH);
  writeFileSync(icoPath, ico);
  const parsed = parseIcoHeader(ico);
  assert.equal(parsed.width, 64);
  assert.equal(parsed.height, 48);
  assert.equal(parsed.imageOffset, 22);
  assert.equal(ico[22], 0x89); // 內嵌 PNG 簽章
});
check("ICO：`file` 認得為 MS Windows icon，Pillow 開檔尺寸正確", () => {
  assert.match(run("file", ["-b", icoPath]), /MS Windows icon resource/);
  const out = run("python3", ["-c", `from PIL import Image; im = Image.open(${JSON.stringify(icoPath)}); print(im.format, im.size)`]);
  assert.match(out, /ICO \(64, 48\)/);
});
check("ICO：256 邊界（0 代表 256）與超大尺寸拒絕", () => {
  const big = encodeIcoFromPng(pngBytes, 256, 256);
  assert.equal(big[6], 0);
  assert.equal(big[7], 0);
  assert.throws(() => encodeIcoFromPng(pngBytes, 257, 256), /1–256/);
});

// ---------- 2. TIFF ----------
const tiffPath = join(TMP, "test.tiff");
check("TIFF：baseline 未壓縮編碼，Pillow 開檔為 RGB 且像素正確", () => {
  const w = 64, h = 48;
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 3;
    if (x < 32) { rgb[q] = 255; } else { rgb[q + 2] = 255; }
  }
  const tiff = encodeTiffFromRgb(rgb, w, h);
  writeFileSync(tiffPath, tiff);
  assert.match(run("file", ["-b", tiffPath]), /TIFF image data/);
  const out = run("python3", ["-c", [
    "from PIL import Image",
    `im = Image.open(${JSON.stringify(tiffPath)})`,
    "print(im.format, im.size, im.mode, im.getpixel((0, 0)), im.getpixel((63, 0)))",
  ].join("; ")]);
  assert.match(out, /TIFF \(64, 48\) RGB \(255, 0, 0\) \(0, 0, 255\)/);
});
check("TIFF：RGB 長度與尺寸不符時拒絕", () => {
  assert.throws(() => encodeTiffFromRgb(new Uint8Array(10), 64, 48), /長度與尺寸不符/);
});

// ---------- 3. MOV / FLAC / M4A（引擎同款參數） ----------
function ffprobeFormat(path: string): string {
  return probe("ffprobe", ["-v", "error", "-show_entries", "format=format_name", "-show_entries", "stream=codec_name,codec_type", "-of", "default=nw=1", path]);
}
const movPath = join(TMP, "out.mov");
check("MOV：引擎同款參數（libx264 + AAC）轉出 H.264/AAC 的 MOV", () => {
  // 對應 src/lib/engine/video.ts vid-convert 分支：-vf scale=-2:-2 -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k
  run("ffmpeg", ["-y", "-v", "error", "-i", mp4, "-vf", "scale=-2:-2", "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", movPath]);
  const info = ffprobeFormat(movPath);
  assert.match(info, /codec_name=h264/);
  assert.match(info, /codec_name=aac/);
  assert.match(info, /format_name=mov,mp4/);
});
const flacPath = join(TMP, "out.flac");
check("FLAC：引擎同款參數（-c:a flac）轉出無損 FLAC", () => {
  // 對應 src/lib/engine/audio.ts aud-convert 分支：-c:a flac -ar 44100 -ac 2
  run("ffmpeg", ["-y", "-v", "error", "-i", mp3, "-c:a", "flac", "-ar", "44100", "-ac", "2", flacPath]);
  const info = ffprobeFormat(flacPath);
  assert.match(info, /codec_name=flac/);
  assert.match(info, /format_name=flac/);
});
const m4aPath = join(TMP, "out.m4a");
check("M4A：引擎同款參數（-c:a aac）轉出 AAC 的 M4A", () => {
  // 對應 src/lib/engine/audio.ts aud-convert 分支：-c:a aac -b:a 192k -ar 44100 -ac 2
  run("ffmpeg", ["-y", "-v", "error", "-i", wav, "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2", m4aPath]);
  const info = ffprobeFormat(m4aPath);
  assert.match(info, /codec_name=aac/);
  assert.match(info, /format_name=mov,mp4,m4a/);
});

// ---------- 4. AVIF：Chromium 實測 + 引擎誠實處理 ----------
// 找得到 headless Chromium 就實測 toBlob("image/avif")；找不到則跳過探測，
// 但仍檢查引擎沒有靜默 fallback。
const AVIF_HTML = `<!DOCTYPE html><html><body><div id="r">pending</div><script>
(async () => {
  const out = {};
  try {
    const c = document.createElement("canvas"); c.width = 64; c.height = 48;
    const ctx = c.getContext("2d"); ctx.fillStyle = "#f00"; ctx.fillRect(0, 0, 32, 48);
    ctx.fillStyle = "#00f"; ctx.fillRect(32, 0, 32, 48);
    out.dataUrlSupported = c.toDataURL("image/avif").startsWith("data:image/avif");
    const blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob null"))), "image/avif", 0.85));
    out.blobType = blob.type; out.blobSize = blob.size;
    out.magic = String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()).slice(4, 12));
    out.avifOk = out.dataUrlSupported && blob.type === "image/avif" && blob.size > 0 && out.magic === "ftypavif";
  } catch (e) { out.error = String(e); }
  document.getElementById("r").textContent = "AVIF-RESULT:" + JSON.stringify(out);
})();
<\/script></body></html>`;
const imageTs = readFileSync(join(ROOT, "src/lib/engine/image.ts"), "utf-8");
check("AVIF：引擎已無靜默改出 WebP 的 fallback，不支援時明確報錯", () => {
  assert.ok(!imageTs.includes('mime = "image/webp"'), "image.ts must not silently fall back to webp");
  assert.ok(imageTs.includes("不支援 AVIF 編碼"), "image.ts must throw a clear error when AVIF is unsupported");
});
{
  const { execSync } = await import("node:child_process");
  const { globSync } = await import("node:fs");
  const candidates = [
    ...globSync(join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-*/chrome-linux64/chrome")),
    ...globSync(join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-*/chrome-linux/chrome")),
    "/opt/meta-chromium/chrome",
  ].filter((p) => existsSync(p));
  if (candidates.length === 0) {
    console.log("  skip: AVIF Chromium probe (no headless Chromium found)");
  } else {
    const htmlPath = join(TMP, "avif-test.html");
    writeFileSync(htmlPath, AVIF_HTML);
    const chrome = candidates[0];
    const dom = execSync(
      `${JSON.stringify(chrome)} --headless=new --disable-gpu --no-sandbox --user-data-dir=${JSON.stringify(join(TMP, "chrome-profile"))} --virtual-time-budget=8000 --dump-dom ${JSON.stringify("file://" + htmlPath)}`,
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
    const m = dom.match(/AVIF-RESULT:(\{[^<]*\})/);
    assert.ok(m, "AVIF probe page did not produce a result");
    const res = JSON.parse(m[1]) as { avifOk?: boolean; blobType?: string };
    console.log(`  info: AVIF probe via ${chrome}: avifOk=${res.avifOk} blobType=${res.blobType}`);
    // 實測預期：目前沒有瀏覽器能以 Canvas 原生編碼 AVIF（會靜默回傳 PNG），
    // 因此 AVIF 不列為可用輸出；若未來瀏覽器支援了，探測會顯示 avifOk=true，
    // 屆時再把 AVIF 加回 registry（引擎的 toBlob 路徑已就緒）。
    if (res.avifOk) console.log("  note: this Chromium CAN encode AVIF — registry may re-add AVIF");
    else console.log("  note: this Chromium can NOT encode AVIF (silent PNG fallback) — AVIF stays out of the registry, as designed");
    passed++;
    console.log("  ok: AVIF：Chromium 實測完成，結果與引擎行為一致");
  }
}

// ---------- 5. 引擎接線靜態檢查 ----------
const videoTs = readFileSync(join(ROOT, "src/lib/engine/video.ts"), "utf-8");
const audioTs = readFileSync(join(ROOT, "src/lib/engine/audio.ts"), "utf-8");
check("接線：video.ts 有 MOV 分支（強制 libx264）與 video/quicktime MIME", () => {
  assert.ok(videoTs.includes('fmt === "mov" ? "libx264"'));
  assert.ok(videoTs.includes("video/quicktime"));
});
check("接線：audio.ts 有 FLAC（-c:a flac）與 M4A（-c:a aac）分支及正確 MIME", () => {
  assert.ok(audioTs.includes('"-c:a", "flac"'));
  assert.ok(audioTs.includes('"audio/flac"'));
  assert.ok(audioTs.includes('"audio/mp4"'));
});
check("接線：image.ts 有 ICO（image/x-icon）與 TIFF（image/tiff）分支", () => {
  assert.ok(imageTs.includes('"image/x-icon"'));
  assert.ok(imageTs.includes('"image/tiff"'));
  assert.ok(imageTs.includes("encodeIcoFromPng"));
  assert.ok(imageTs.includes("encodeTiffFromRgb"));
});

// ---------- 6. 登入門檻接線靜態檢查 ----------
const gateTs = readFileSync(join(ROOT, "src/components/ToolLoginGate.tsx"), "utf-8");
const toolPage = readFileSync(join(ROOT, "src/app/tools/[category]/[toolId]/page.tsx"), "utf-8");
const studioTs = readFileSync(join(ROOT, "src/components/CategoryStudio.tsx"), "utf-8");
const workspaceTs = readFileSync(join(ROOT, "src/components/ToolWorkspace.tsx"), "utf-8");
check("門檻：ToolLoginGate 查 /api/auth/me，匿名顯示登入/註冊（?next= 回跳）", () => {
  assert.ok(gateTs.includes('fetch("/api/auth/me"'));
  assert.ok(gateTs.includes("/login?next="));
  assert.ok(gateTs.includes('href="/register"'));
});
check("門檻：工具頁與分類工作室都以 ToolLoginGate 包住三種工作區", () => {
  assert.ok(toolPage.includes("<ToolLoginGate"));
  assert.ok(studioTs.includes("<ToolLoginGate"));
});
check("門檻：ToolWorkspace.run() 匿名拒絕執行（縱深防禦），AI 模式登入檢查保留", () => {
  assert.ok(workspaceTs.includes("請先登入才能使用工具"));
  assert.ok(workspaceTs.includes("AI 模式需登入"));
});

console.log(`\nPASS: ${passed} checks, fixtures/outputs in ${TMP}`);
