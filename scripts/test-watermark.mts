// 浮水印工具測試（node --loader tsx 執行）
// 執行：npm run test:watermark
// 純函式測試不需要瀏覽器；影像/影片實測用 PIL 製作真實檔案、
// 系統 ffmpeg 驗證與程式碼相同的濾鏡字串確實輸出改變過的畫面。
// 注意：系統 ffmpeg ≠ wasm core；wasm core 是否含 delogo 需以 live 站
// 實測確認（@ffmpeg/core 0.12.10 為完整建置，delogo 為標準濾鏡）。
// 圖片擴散填補的核心 diffusionInpaintPixels 是純函式，瀏覽器端
// removeImageWatermark 用同一份程式碼，因此 Node 實測即為生產路徑。
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildBoxBlurFilter,
  buildDelogoFilter,
  buildWatermarkOverlayFilter,
  buildWatermarkRemoveFilter,
  clampWatermarkRect,
  diffusionInpaintPixels,
  watermarkRemovalAdvice,
} from "../src/lib/engine/watermark";
import { rectToMaskArray } from "../src/lib/engine/region";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

const work = join(tmpdir(), "fluxkit-watermark-test");
mkdirSync(work, { recursive: true });

function py(code: string, name: string): string {
  const p = join(work, name);
  writeFileSync(p, code);
  return execFileSync("python3", [p, work], { encoding: "utf-8" });
}

// ---------- 純函式：濾鏡字串 ----------
check("clampWatermarkRect: 夾取到影格內並取偶數", () => {
  assert.deepEqual(clampWatermarkRect({ x: 11, y: 7, w: 63, h: 25 }, 320, 240), { x: 12, y: 8, w: 64, h: 26 });
  assert.deepEqual(clampWatermarkRect({ x: 300, y: 230, w: 100, h: 50 }, 320, 240), { x: 300, y: 230, w: 20, h: 10 });
  assert.deepEqual(clampWatermarkRect({ x: -5, y: -3, w: 1, h: 1 }, 320, 240), { x: 0, y: 0, w: 2, h: 2 });
});
check("buildDelogoFilter: delogo 字串與座標一致", () => {
  assert.equal(buildDelogoFilter({ x: 240, y: 200, w: 64, h: 24 }), "delogo=x=240:y=200:w=64:h=24:show=0");
});
check("buildBoxBlurFilter: 局部模糊只處理框內（crop→boxblur→overlay）", () => {
  const f = buildBoxBlurFilter({ x: 240, y: 200, w: 64, h: 24 });
  assert.ok(f.includes("crop=64:24:240:200"));
  assert.ok(f.includes("boxblur=10:2:5:1"), "色度半徑取一半（yuv420p 下色度半徑必須 < 6）");
  assert.ok(f.includes("overlay=240:200"));
  assert.ok(f.includes("[out]"));
});
check("buildWatermarkRemoveFilter: delogo 走 -vf，boxblur 走 filter_complex", () => {
  assert.deepEqual(buildWatermarkRemoveFilter({ x: 10, y: 10, w: 20, h: 20 }, "delogo"), { filterType: "vf", filter: "delogo=x=10:y=10:w=20:h=20:show=0" });
  assert.equal(buildWatermarkRemoveFilter({ x: 10, y: 10, w: 20, h: 20 }, "boxblur").filterType, "filter_complex");
});
check("buildWatermarkOverlayFilter: overlay 座標", () => {
  assert.equal(buildWatermarkOverlayFilter(200, 180), "[0:v][1:v]overlay=200:180");
});
check("watermarkRemovalAdvice: 佔比越小越樂觀，越大越誠實警告", () => {
  assert.equal(watermarkRemovalAdvice(0.005).level, "good");
  assert.equal(watermarkRemovalAdvice(0.05).level, "fair");
  assert.equal(watermarkRemovalAdvice(0.3).level, "poor");
  assert.equal(watermarkRemovalAdvice(0).level, "poor");
  assert.ok(watermarkRemovalAdvice(0.3).text.includes("縮小選取範圍"));
});

// ---------- 純函式：擴散填補（小陣列） ----------
check("diffusionInpaintPixels: 遮罩內填入鄰近顏色，遮罩外完全不動", () => {
  const W = 5, H = 5;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 100; data[i * 4 + 1] = 150; data[i * 4 + 2] = 200; data[i * 4 + 3] = 255; }
  // 中央 3x3 塗成白色假裝浮水印
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) { const i = (y * W + x) * 4; data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; }
  const mask = rectToMaskArray({ x: 1, y: 1, w: 3, h: 3 }, W, H);
  diffusionInpaintPixels(data, mask, W, H, 1);
  const center = 12 * 4;
  assert.ok(Math.abs(data[center]! - 100) <= 2 && Math.abs(data[center + 1]! - 150) <= 2, "中心應被周圍顏色填回");
  assert.equal(data[0], 100, "遮罩外不動");
  assert.equal(data[(4 * W + 4) * 4], 100, "角落不動");
});

// ---------- 實測：PIL 製作帶浮水印真圖 → 擴散填補 ----------
const genImageOut = py(
  `import json, sys
from PIL import Image, ImageDraw
work = sys.argv[1]
W, H = 320, 200
bg = (120, 180, 220)
img = Image.new("RGB", (W, H), bg)
d = ImageDraw.Draw(img)
# 白色浮水印文字（右下角），用絕對座標外接框（+2px 邊距）當遮罩
bbox = d.textbbox((0, 0), "SAMPLE")
tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
x, y = W - tw - 16, H - th - 16
d.text((x, y), "SAMPLE", fill=(255, 255, 255))
abs_bbox = d.textbbox((x, y), "SAMPLE")
open(f"{work}/bbox.json", "w").write(json.dumps({"w": W, "h": H, "bbox": [abs_bbox[0] - 2, abs_bbox[1] - 2, abs_bbox[2] - abs_bbox[0] + 4, abs_bbox[3] - abs_bbox[1] + 4]}))
img.save(f"{work}/wm.png")
open(f"{work}/wm.raw", "wb").write(img.convert("RGBA").tobytes())
print(json.dumps({"w": W, "h": H, "bbox": [abs_bbox[0] - 2, abs_bbox[1] - 2, abs_bbox[2] - abs_bbox[0] + 4, abs_bbox[3] - abs_bbox[1] + 4]}))
`,
  "gen_image.py",
);
const gen = JSON.parse(genImageOut.trim().split("\n").pop()!);
const imgW = gen.w as number, imgH = gen.h as number;
const [bx, by, bw, bh] = gen.bbox as number[];
{
  const raw = readFileSync(join(work, "wm.raw"));
  const data = new Uint8ClampedArray(raw);
  const mask = rectToMaskArray({ x: bx, y: by, w: bw, h: bh }, imgW, imgH);
  assert.ok(mask.reduce((a, b) => a + b, 0) > 0, "遮罩應覆蓋浮水印文字");
  diffusionInpaintPixels(data, mask, imgW, imgH, 3);
  writeFileSync(join(work, "out.raw"), Buffer.from(data));
  passed++;
  console.log("  ok: 擴散填補在真實帶浮水印圖片上執行完畢（像素驗證由 PIL 執行）");
}
py(
  `import json, sys
from PIL import Image
work = sys.argv[1]
W, H = 320, 200
bg = (120, 180, 220)
orig = Image.open(f"{work}/wm.png").convert("RGB")
out = Image.frombytes("RGBA", (W, H), open(f"{work}/out.raw", "rb").read()).convert("RGB")
# 遮罩窗（與產生端同一份 bbox.json）
meta = json.load(open(f"{work}/bbox.json"))
x, y, tw, th = meta["bbox"]
# 1) 遮罩內應回復為背景色（容差 8）
worst = 0
for py_ in range(y, y + th):
    for px in range(x, x + tw):
        r, g, b = out.getpixel((px, py_))
        worst = max(worst, abs(r - bg[0]), abs(g - bg[1]), abs(b - bg[2]))
assert worst <= 8, f"填補區與背景色差 {worst}，應 <= 8"
# 2) 遮罩外像素必須與原圖完全相同
diff = 0
for py_ in range(H):
    for px in range(W):
        if x <= px < x + tw and y <= py_ < y + th:
            continue
        if orig.getpixel((px, py_)) != out.getpixel((px, py_)):
            diff += 1
assert diff == 0, f"遮罩外有 {diff} 個像素被改動"
# 3) 原圖的浮水印文字在輸出中應已消失：遮罩窗內不再有近白像素
white = 0
for py_ in range(y, y + th):
    for px in range(x, x + tw):
        r, g, b = out.getpixel((px, py_))
        if r > 240 and g > 240 and b > 240:
            white += 1
assert white == 0, f"填補後仍有 {white} 個近白像素殘留"
print("mask-inside max channel diff:", worst, "| outside changed:", diff, "| white left:", white)
`,
  "check_image.py",
);
passed++;
console.log("  ok: 真圖驗證：填補區回復背景色（≤8），遮罩外像素零改動");

// ---------- 實測：系統 ffmpeg + 真實測試影片 ----------
// 測試影片：testsrc2 + 右下角黑色實心塊（模擬固定位置浮水印）
const testVideo = join(work, "test.mp4");
// 半透明黑塊（模擬浮水印）：底下仍透出 testsrc2 的花紋，
// 這樣 boxblur 抹平花紋才量得到變化（全實心色塊模糊後幾乎不變）。
execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=30:duration=2", "-vf", "drawbox=x=240:y=200:w=64:h=24:color=black@0.5:t=fill", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", testVideo], { stdio: "inherit" });
assert.ok(existsSync(testVideo) && readFileSync(testVideo).length > 1000, "測試影片應存在且非空");
passed++;
console.log("  ok: 測試影片已產生（320x240，右下角黑色浮水印塊）");

function extractFrame(video: string, out: string) {
  execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", "1", "-i", video, "-frames:v", "1", out], { stdio: "inherit" });
}

function frameDiffs(before: string, after: string): { inside: number; outside: number } {
  const out = py(
    `import json, sys
from PIL import Image
work = sys.argv[1]
a = Image.open(f"{work}/frame_before.png").convert("RGB")
b = Image.open(f"{work}/frame_after.png").convert("RGB")
assert a.size == b.size, (a.size, b.size)
W, H = a.size
def mean_diff(x0, y0, x1, y1):
    total, n = 0, 0
    for y in range(y0, y1, 2):
        for x in range(x0, x1, 2):
            pa, pb = a.getpixel((x, y)), b.getpixel((x, y))
            total += abs(pa[0]-pb[0]) + abs(pa[1]-pb[1]) + abs(pa[2]-pb[2])
            n += 1
    return total / max(1, n) / 3
print(json.dumps({"inside": mean_diff(240, 200, 304, 224), "outside": mean_diff(0, 0, 200, 150)}))
`,
    "frame_diff.py",
  );
  return JSON.parse(out.trim().split("\n").pop()!);
}

// delogo：用引擎產生的同一條濾鏡字串
{
  const vf = buildDelogoFilter({ x: 240, y: 200, w: 64, h: 24 });
  const outVideo = join(work, "delogo.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", testVideo, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "copy", outVideo], { stdio: "inherit" });
  assert.ok(existsSync(outVideo) && readFileSync(outVideo).length > 1000, "delogo 輸出應存在且非空");
  extractFrame(testVideo, join(work, "frame_before.png"));
  // frame_diff.py 固定讀 frame_before/frame_after
  extractFrame(outVideo, join(work, "frame_after.png"));
  const d = frameDiffs(join(work, "frame_before.png"), join(work, "frame_after.png"));
  assert.ok(d.inside > 5, `delogo 應改變浮水印區（mean diff ${d.inside}）`);
  assert.ok(d.outside < 3, `delogo 不應改動框外畫面（mean diff ${d.outside}）`);
  passed++;
  console.log(`  ok: delogo 實測：框內 mean diff ${d.inside.toFixed(1)}，框外 ${d.outside.toFixed(2)}`);
}

// boxblur：用引擎產生的同一條 filter_complex
{
  const fc = buildBoxBlurFilter({ x: 240, y: 200, w: 64, h: 24 });
  const outVideo = join(work, "blur.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", testVideo, "-filter_complex", fc, "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "copy", outVideo], { stdio: "inherit" });
  assert.ok(existsSync(outVideo) && readFileSync(outVideo).length > 1000, "boxblur 輸出應存在且非空");
  extractFrame(testVideo, join(work, "frame_before.png"));
  extractFrame(outVideo, join(work, "frame_after.png"));
  const d = frameDiffs(join(work, "frame_before.png"), join(work, "frame_after.png"));
  assert.ok(d.inside > 5, `boxblur 應改變浮水印區（mean diff ${d.inside}）`);
  assert.ok(d.outside < 3, `boxblur 不應改動框外畫面（mean diff ${d.outside}）`);
  passed++;
  console.log(`  ok: boxblur 實測：框內 mean diff ${d.inside.toFixed(1)}，框外 ${d.outside.toFixed(2)}`);
}

// overlay：PIL 製作透明底文字 PNG + 引擎的 overlay 濾鏡
{
  py(
    `import sys
from PIL import Image, ImageDraw
work = sys.argv[1]
img = Image.new("RGBA", (120, 30), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.text((4, 4), "TEST", fill=(255, 255, 255, 180))
img.save(f"{work}/wm_text.png")
print("overlay png saved")
`,
    "gen_overlay.py",
  );
  const filter = buildWatermarkOverlayFilter(180, 190);
  const outVideo = join(work, "overlaid.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", testVideo, "-i", join(work, "wm_text.png"), "-filter_complex", filter, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "copy", outVideo], { stdio: "inherit" });
  assert.ok(existsSync(outVideo) && readFileSync(outVideo).length > 1000, "overlay 輸出應存在且非空");
  // 驗證疊加位置真的有變化：比對 (180..300, 190..220) 區
  const out = py(
    `import json, sys
from PIL import Image
work = sys.argv[1]
import subprocess
subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", "1", "-i", f"{work}/test.mp4", "-frames:v", "1", f"{work}/frame_before.png"], check=True)
subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", "1", "-i", f"{work}/overlaid.mp4", "-frames:v", "1", f"{work}/frame_after.png"], check=True)
a = Image.open(f"{work}/frame_before.png").convert("RGB")
b = Image.open(f"{work}/frame_after.png").convert("RGB")
total, n = 0, 0
for y in range(190, 220):
    for x in range(180, 300):
        pa, pb = a.getpixel((x, y)), b.getpixel((x, y))
        total += abs(pa[0]-pb[0]) + abs(pa[1]-pb[1]) + abs(pa[2]-pb[2])
        n += 1
print(json.dumps({"overlay_diff": total / n / 3}))
`,
    "check_overlay.py",
  );
  const { overlay_diff } = JSON.parse(out.trim().split("\n").pop()!);
  assert.ok(overlay_diff > 2, `overlay 應在指定位置留下浮水印（mean diff ${overlay_diff}）`);
  passed++;
  console.log(`  ok: overlay 實測：指定位置 mean diff ${overlay_diff.toFixed(1)}`);
}

// ---------- 元件 / 接線（讀原始檔確認） ----------
check("接線：processTool 已分派三個新工具（img-watermark-remove / vid-watermark-remove / vid-watermark）", () => {
  const src = readFileSync("src/lib/engine/index.ts", "utf-8");
  assert.ok(src.includes('toolId === "img-watermark-remove"'));
  assert.ok(src.includes('toolId === "vid-watermark-remove"'));
  assert.ok(src.includes('toolId === "vid-watermark"'));
  assert.ok(src.includes("removeImageWatermark"));
  assert.ok(src.includes("removeVideoWatermark"));
  assert.ok(src.includes("renderTextWatermarkPNG"));
});
check("接線：去浮水印 / 加浮水印工作區存在且用對引擎與步驟", () => {
  const rm = readFileSync("src/components/WatermarkRemoveWorkspace.tsx", "utf-8");
  assert.ok(rm.includes("<SelectionStep"));
  assert.ok(rm.includes("removeImageWatermark"));
  assert.ok(rm.includes("watermarkRemovalAdvice"), "確認前顯示誠實難度說明");
  const wm = readFileSync("src/components/WatermarkWorkspace.tsx", "utf-8");
  assert.ok(wm.includes("drawTextWatermark"));
  assert.ok(wm.includes("確認預覽") && wm.includes("生成最終版"), "預覽 → 確認 → 生成最終版");
  assert.ok(wm.includes("拖曳右下角藍色圓點") || wm.includes("右下角圓點"), "可拖曳調整大小");
  const vwm = readFileSync("src/components/VideoWatermarkWorkspace.tsx", "utf-8");
  assert.ok(vwm.includes("captureVideoFrame") && vwm.includes("addVideoWatermark"));
  const vrm = readFileSync("src/components/VideoWatermarkRemoveWorkspace.tsx", "utf-8");
  assert.ok(vrm.includes("captureVideoFrame") && vrm.includes("removeVideoWatermark"));
  assert.ok(vrm.includes("請先選取要處理的範圍"), "未框選時擋下確認");
});

console.log(`\nwatermark: ${passed} checks passed`);
