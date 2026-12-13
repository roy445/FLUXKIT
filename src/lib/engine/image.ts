import * as exifr from "exifr";
import { compositeRegionCanvases, loadMaskCanvas } from "./region";
import { encodeIcoFromPng } from "./ico";
import { encodeTiffFromRgb } from "./tiff";
import { getFFmpeg, fetchFile } from "./ffmpeg-loader";

export interface OutFile { name: string; blob: Blob; }
export type ProgressFn = (pct: number, msg: string) => void;

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = url; });
  return img;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number = 1): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), type, quality));
}

function extFor(mime: string) { return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/avif" ? "avif" : mime === "image/x-icon" ? "ico" : mime === "image/tiff" ? "tiff" : "jpg"; }
function baseName(name: string) { return name.replace(/\.[^.]+$/, ""); }

function fitSize(w: number, h: number, maxW: number, maxH: number, lock: boolean) {
  let nw = w, nh = h;
  if (maxW > 0 && maxH > 0) { if (lock) { const s = Math.min(maxW / w, maxH / h, 1); nw = Math.round(w * s); nh = Math.round(h * s); } else { nw = maxW; nh = maxH; } }
  else if (maxW > 0) { const s = maxW / w; nw = maxW; nh = Math.round(h * s); }
  else if (maxH > 0) { const s = maxH / h; nh = maxH; nw = Math.round(w * s); }
  return { nw, nh };
}

async function drawImage(img: HTMLImageElement, params: Record<string, unknown>): Promise<HTMLCanvasElement> {
  const maxW = Number(params.maxWidth ?? 0), maxH = Number(params.maxHeight ?? 0);
  const { nw, nh } = fitSize(img.naturalWidth, img.naturalHeight, maxW, maxH, params.lockRatio !== false);
  const canvas = document.createElement("canvas"); canvas.width = nw; canvas.height = nh;
  const ctx = canvas.getContext("2d")!;
  const bg = String(params.background ?? "white");
  // ICO 必須保留透明通道（圖示去背的意義就在此），一律不填底色。
  if (String(params.outputFormat ?? "") !== "image/x-icon" && (bg === "white" || bg === "black")) { ctx.fillStyle = bg; ctx.fillRect(0, 0, nw, nh); }
  ctx.drawImage(img, 0, 0, nw, nh);
  return canvas;
}

async function encode(canvas: HTMLCanvasElement, file: File, params: Record<string, unknown>): Promise<OutFile> {
  const mime = String(params.outputFormat ?? "image/jpeg");
  const quality = Number(params.quality ?? 85) / 100;
  const rule = String(params.outputName ?? "{name}_fluxkit");
  const outName = rule.replace("{name}", baseName(file.name)) + "." + extFor(mime);
  // ICO：Canvas 沒有 ICO 編碼器，取 PNG 包進 ICO 容器（長邊上限 256 px，等比縮放、保留透明）。
  if (mime === "image/x-icon") {
    const scale = Math.min(1, 256 / Math.max(canvas.width, canvas.height));
    const w = Math.max(1, Math.round(canvas.width * scale));
    const h = Math.max(1, Math.round(canvas.height * scale));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(canvas, 0, 0, w, h);
    const png = await canvasToBlob(c, "image/png");
    const ico = encodeIcoFromPng(new Uint8Array(await png.arrayBuffer()), w, h);
    return { name: outName, blob: new Blob([ico as BlobPart], { type: "image/x-icon" }) };
  }
  // TIFF：Canvas 沒有 TIFF 編碼器，以 baseline 未壓縮 TIFF 編碼（RGB 8-bit，
  // 透明像素合成在白底上，因為 TIFF RGB 不帶 alpha）。
  if (mime === "image/tiff") {
    const ctx = canvas.getContext("2d")!;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const rgb = new Uint8Array(canvas.width * canvas.height * 3);
    for (let p = 0, q = 0; p < img.data.length; p += 4, q += 3) {
      const a = img.data[p + 3] / 255;
      rgb[q] = Math.round(img.data[p] * a + 255 * (1 - a));
      rgb[q + 1] = Math.round(img.data[p + 1] * a + 255 * (1 - a));
      rgb[q + 2] = Math.round(img.data[p + 2] * a + 255 * (1 - a));
    }
    const tiff = encodeTiffFromRgb(rgb, canvas.width, canvas.height);
    return { name: outName, blob: new Blob([tiff as BlobPart], { type: "image/tiff" }) };
  }
  // AVIF：實測證實目前沒有瀏覽器能以 Canvas 原生編碼 AVIF（Chromium 131
  // 的 toBlob("image/avif") 會靜默回傳 PNG）。絕不靜默改出其他格式：
  // 不支援時直接報錯，請使用者改用 WebP。日後若接 WASM AVIF 編碼器，
  // 在此分支改走編碼器即可。
  if (mime === "image/avif") {
    const test = document.createElement("canvas");
    if (!test.toDataURL("image/avif").startsWith("data:image/avif")) {
      throw new Error("此瀏覽器不支援 AVIF 編碼，請改用 WebP 或 JPG（AVIF 輸出需瀏覽器原生編碼支援）");
    }
  }
  const blob = await canvasToBlob(canvas, mime, quality);
  return { name: outName, blob };
}

const REGION_EFFECT_TOOLS = new Set(["img-effects", "img-tint", "img-threshold"]);

/** 區域合成：以原圖（同輸出尺寸）為底，只在遮罩範圍內貼上處理結果。 */
async function applyRegionMask(
  img: HTMLImageElement,
  processed: HTMLCanvasElement,
  maskFile: File,
  params: Record<string, unknown>,
): Promise<HTMLCanvasElement> {
  const base = await drawImage(img, params);
  const maskCanvas = await loadMaskCanvas(maskFile);
  return compositeRegionCanvases(base, processed, maskCanvas, 2);
}

export async function processImageTool(toolId: string, files: File[], params: Record<string, unknown>, onProgress: ProgressFn, regionMask?: File | null): Promise<OutFile[]> {
  const outs: OutFile[] = [];
  if (toolId === "img-info") {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const img = await loadImage(f);
      let exif: Record<string, unknown> = {};
      try { exif = await exifr.parse(f, { tiff: true, exif: true, gps: true, icc: false, jfif: false }) ?? {}; } catch { exif = {}; }
      const data = { fileName: f.name, size: f.size, type: f.type, width: img.naturalWidth, height: img.naturalHeight, exif };
      outs.push({ name: baseName(f.name) + "_info.json", blob: new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }) });
      onProgress(Math.round(((i + 1) / files.length) * 100), `已解析 ${f.name}`);
    }
    return outs;
  }
  if (toolId === "img-collage") {
    const imgs: HTMLImageElement[] = [];
    for (const f of files) imgs.push(await loadImage(f));
    const layout = String(params.layout ?? "row"), gap = Number(params.gap ?? 8);
    const targetH = Math.max(...imgs.map((i) => i.naturalHeight));
    const scaled = imgs.map((img) => { const s = targetH / img.naturalHeight; return { img, w: Math.round(img.naturalWidth * s), h: targetH }; });
    let W = 0, H = 0;
    if (layout === "row") { W = scaled.reduce((a, s) => a + s.w, 0) + gap * (scaled.length - 1); H = targetH; }
    else if (layout === "col") { const targetW = Math.max(...imgs.map((i) => i.naturalWidth)); const sc = imgs.map((img) => { const s = targetW / img.naturalWidth; return { img, w: targetW, h: Math.round(img.naturalHeight * s) }; }); W = targetW; H = sc.reduce((a, s) => a + s.h, 0) + gap * (sc.length - 1); const c = document.createElement("canvas"); c.width = W; c.height = H; const ctx = c.getContext("2d")!; ctx.fillStyle = String(params.bgColor ?? "#ffffff"); ctx.fillRect(0, 0, W, H); let y = 0; for (const s of sc) { ctx.drawImage(s.img, 0, y, s.w, s.h); y += s.h + gap; } outs.push(await encode(c, files[0], params)); return outs; }
    else { const cols = Math.ceil(Math.sqrt(scaled.length)); const rows = Math.ceil(scaled.length / cols); const cellW = Math.max(...scaled.map((s) => s.w)); const cellH = targetH; W = cols * cellW + gap * (cols - 1); H = rows * cellH + gap * (rows - 1); const c = document.createElement("canvas"); c.width = W; c.height = H; const ctx = c.getContext("2d")!; ctx.fillStyle = String(params.bgColor ?? "#ffffff"); ctx.fillRect(0, 0, W, H); scaled.forEach((s, idx) => { const x = (idx % cols) * (cellW + gap), y = Math.floor(idx / cols) * (cellH + gap); ctx.drawImage(s.img, x, y, s.w, s.h); }); outs.push(await encode(c, files[0], params)); return outs; }
    const c = document.createElement("canvas"); c.width = W; c.height = H; const ctx = c.getContext("2d")!; ctx.fillStyle = String(params.bgColor ?? "#ffffff"); ctx.fillRect(0, 0, W, H); let x = 0; for (const s of scaled) { ctx.drawImage(s.img, x, 0, s.w, s.h); x += s.w + gap; }
    outs.push(await encode(c, files[0], params));
    return outs;
  }
  if (toolId === "img-split") {
    const f = files[0]; const img = await loadImage(f);
    const cols = Number(params.cols ?? 2), rows = Number(params.rows ?? 2);
    // L-2: 邊緣格取剩餘像素，避免 Math.floor 丟掉邊緣像素
    const baseCw = Math.floor(img.naturalWidth / cols), baseCh = Math.floor(img.naturalHeight / rows);
    const colW = (i: number) => (i === cols - 1 ? img.naturalWidth - baseCw * (cols - 1) : baseCw);
    const rowH = (i: number) => (i === rows - 1 ? img.naturalHeight - baseCh * (rows - 1) : baseCh);
    for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
      const cw = colW(col), ch = rowH(r);
      const c = document.createElement("canvas"); c.width = cw; c.height = ch;
      c.getContext("2d")!.drawImage(img, baseCw * col, baseCh * r, cw, ch, 0, 0, cw, ch);
      const o = await encode(c, f, params); outs.push({ name: `${baseName(f.name)}_r${r + 1}c${col + 1}.${extFor(String(params.outputFormat ?? "image/jpeg"))}`, blob: o.blob });
    }
    onProgress(100, "分割完成"); return outs;
  }
  if (toolId === "img-gif-compress") {
    // GIF 動圖壓縮：FFmpeg 兩階段調色盤（palettegen/paletteuse，與 vid-gif 相同做法），
    // 減色＋可選降影格率／縮尺寸。Canvas 讀 GIF 只會拿到第一幀、動畫會丟失，
    // 所以這裡不能走下面的 Canvas 路徑，一定要用 FFmpeg。
    const ff = await getFFmpeg(onProgress);
    const colors = Math.min(256, Math.max(2, Number(params.colors ?? 128) || 128));
    const fps = String(params.fps ?? "keep");
    const maxW = Number(params.maxWidth ?? 0);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const inputName = "in.gif";
      await ff.writeFile(inputName, await fetchFile(f));
      // 先探測原影格率：fps 濾鏡在目標高於原影格率時會「補幀」反而讓檔案變大，
      // 所以只有目標低於原影格率時才套用；探測不到時不動影格率，只減色。
      let probeFps = 0;
      const logHandler = ({ message }: { message: string }) => {
        const m = message.match(/(\d+(?:\.\d+)?)\s+fps/);
        if (m) probeFps = Number(m[1]);
      };
      ff.on("log", logHandler);
      await ff.exec(["-i", inputName]).catch(() => {});
      ff.off("log", logHandler);
      const pre: string[] = [];
      if (maxW > 0) pre.push(`scale=${maxW}:-1:flags=lanczos`);
      if (fps !== "keep" && probeFps > 0 && Number(fps) < probeFps) pre.push(`fps=${fps}`);
      const vf = [...pre, `split[a][b];[a]palettegen=max_colors=${colors}[p];[b][p]paletteuse`].join(",");
      const exit = await ff.exec(["-i", inputName, "-vf", vf, "out.gif"]);
      if (exit !== 0) throw new Error("GIF 壓縮失敗，請確認檔案是 GIF 動圖");
      const data = await ff.readFile("out.gif");
      outs.push({ name: `${baseName(f.name)}_compressed.gif`, blob: new Blob([data as BlobPart], { type: "image/gif" }) });
      await ff.deleteFile("out.gif").catch(() => {});
      await ff.deleteFile(inputName).catch(() => {});
      onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${f.name}`);
    }
    return outs;
  }
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress(Math.round((i / files.length) * 80), `處理 ${f.name}`);
    const img = await loadImage(f);
    let canvas: HTMLCanvasElement;
    if (toolId === "img-crop") {
      const ratio = String(params.ratio ?? "free");
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (ratio !== "free") { const [rw, rh] = ratio.split(":").map(Number); const cur = sw / sh, tgt = rw / rh; if (cur > tgt) { sw = Math.round(sh * tgt); sx = Math.round((img.naturalWidth - sw) / 2); } else { sh = Math.round(sw / tgt); sy = Math.round((img.naturalHeight - sh) / 2); } }
      else { const cx = Number(params.cropX ?? 0) / 100, cy = Number(params.cropY ?? 0) / 100, cw = Number(params.cropW ?? 100) / 100, ch = Number(params.cropH ?? 100) / 100; sx = Math.round(img.naturalWidth * cx); sy = Math.round(img.naturalHeight * cy); sw = Math.min(Math.round(img.naturalWidth * cw), img.naturalWidth - sx); sh = Math.min(Math.round(img.naturalHeight * ch), img.naturalHeight - sy); }
      canvas = document.createElement("canvas"); canvas.width = sw; canvas.height = sh;
      canvas.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    } else if (toolId === "img-rotate") {
      const angle = Number(params.angle ?? 90), flip = String(params.flip ?? "none");
      const rad = (angle * Math.PI) / 180;
      // L-1: 任意角度旋轉時畫布取旋轉後的外接矩形，避免邊角被裁切
      const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
      const iw = img.naturalWidth, ih = img.naturalHeight;
      canvas = document.createElement("canvas");
      canvas.width = Math.ceil(iw * cos + ih * sin); canvas.height = Math.ceil(iw * sin + ih * cos);
      const ctx = canvas.getContext("2d")!;
      ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(rad);
      if (flip === "h") ctx.scale(-1, 1); if (flip === "v") ctx.scale(1, -1);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    } else if (toolId === "img-watermark") {
      canvas = await drawImage(img, params);
      const ctx = canvas.getContext("2d")!;
      const text = String(params.wmText ?? "FLUXKIT"), size = Number(params.wmSize ?? 36), color = String(params.wmColor ?? "#ffffff"), opacity = Number(params.wmOpacity ?? 0.5), ang = Number(params.wmAngle ?? -30), pos = String(params.wmPosition ?? "center"), margin = Number(params.wmMargin ?? 20);
      ctx.globalAlpha = opacity; ctx.fillStyle = color; ctx.font = `bold ${size}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if (pos === "tile") { ctx.save(); ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate((ang * Math.PI) / 180); const stepX = Math.max(200, text.length * size * 0.9), stepY = size * 4; for (let y = -canvas.height; y < canvas.height; y += stepY) for (let x = -canvas.width; x < canvas.width; x += stepX) ctx.fillText(text, x, y); ctx.restore(); }
      else if (pos === "corner") { ctx.textAlign = "right"; ctx.fillText(text, canvas.width - margin, canvas.height - margin); }
      else { ctx.save(); ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate((ang * Math.PI) / 180); ctx.fillText(text, 0, 0); ctx.restore(); }
      ctx.globalAlpha = 1;
    } else if (toolId === "img-effects") {
      canvas = await drawImage(img, params);
      const ctx = canvas.getContext("2d")!;
      const effect = String(params.effect ?? "blur"), intensity = Number(params.intensity ?? 8);
      if (effect === "blur") { ctx.filter = `blur(${intensity}px)`; ctx.drawImage(canvas, 0, 0); ctx.filter = "none"; }
      else {
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height); const d = data.data;
        if (effect === "gray") { for (let p = 0; p < d.length; p += 4) { const g = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; d[p] = d[p + 1] = d[p + 2] = g; } }
        else if (effect === "invert") { for (let p = 0; p < d.length; p += 4) { d[p] = 255 - d[p]; d[p + 1] = 255 - d[p + 1]; d[p + 2] = 255 - d[p + 2]; } }
        else if (effect === "sepia") { for (let p = 0; p < d.length; p += 4) { const r = d[p], g = d[p + 1], b = d[p + 2]; d[p] = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189); d[p + 1] = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168); d[p + 2] = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131); } }
        else if (effect === "mosaic") { const block = Math.max(4, intensity * 2); const small = document.createElement("canvas"); small.width = Math.ceil(canvas.width / block); small.height = Math.ceil(canvas.height / block); small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height); ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, canvas.width, canvas.height); ctx.imageSmoothingEnabled = true; }
        ctx.putImageData(data, 0, 0);
      }
      const br = Number(params.brightness ?? 0), ct = Number(params.contrast ?? 0);
      if (br || ct) { const tmp = document.createElement("canvas"); tmp.width = canvas.width; tmp.height = canvas.height; tmp.getContext("2d")!.drawImage(canvas, 0, 0); const c2 = canvas.getContext("2d")!; c2.filter = `brightness(${100 + br}%) contrast(${100 + ct}%)`; c2.drawImage(tmp, 0, 0); c2.filter = "none"; }
    } else if (toolId === "img-tint") {
      canvas = await drawImage(img, params);
      const ctx = canvas.getContext("2d")!;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = data.data;
      const preset = String(params.preset ?? "cyber");
      // 雙色調色彩對應 (深色階 c1 ➔ 淺色階 c2)
      let c1 = [15, 23, 42], c2 = [0, 240, 255]; // cyber default
      if (preset === "sunset") { c1 = [90, 20, 40]; c2 = [255, 180, 50]; }
      else if (preset === "mint") { c1 = [10, 40, 50]; c2 = [70, 240, 180]; }
      else if (preset === "mono") { c1 = [30, 30, 30]; c2 = [245, 200, 80]; }

      for (let p = 0; p < d.length; p += 4) {
        const lum = (0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]) / 255;
        d[p] = Math.round(c1[0] + lum * (c2[0] - c1[0]));
        d[p + 1] = Math.round(c1[1] + lum * (c2[1] - c1[1]));
        d[p + 2] = Math.round(c1[2] + lum * (c2[2] - c1[2]));
      }
      ctx.putImageData(data, 0, 0);
    } else if (toolId === "img-threshold") {
      canvas = await drawImage(img, params);
      const ctx = canvas.getContext("2d")!;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = data.data;
      const thresh = Number(params.threshold ?? 128);
      for (let p = 0; p < d.length; p += 4) {
        const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
        const v = lum >= thresh ? 255 : 0;
        d[p] = d[p + 1] = d[p + 2] = v;
      }
      ctx.putImageData(data, 0, 0);
    } else {
      canvas = await drawImage(img, params);
    }
    if (regionMask && REGION_EFFECT_TOOLS.has(toolId)) {
      canvas = await applyRegionMask(img, canvas, regionMask, params);
    }
    outs.push(await encode(canvas, f, params));
    onProgress(Math.round(((i + 1) / files.length) * 100), `完成 ${f.name}`);
  }
  return outs;
}
