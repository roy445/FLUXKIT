import type { OutFile, ProgressFn } from "./image";
import { compositeRegionCanvases, loadMaskCanvas } from "./region";

// 授權素材修復：擴散式影像修復（Diffusion Inpainting）
// 演算法：邊界 BFS 擴散填補 + 羽化遮罩，適用於使用者擁有處理權限之素材的小範圍瑕疵修復
export async function inpaintImage(imageFile: File, maskFile: File, params: Record<string, unknown>, onProgress: ProgressFn): Promise<OutFile> {
  const imgUrl = URL.createObjectURL(imageFile);
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = imgUrl; });
  const maskUrl = URL.createObjectURL(maskFile);
  const maskImg = new Image();
  await new Promise<void>((res, rej) => { maskImg.onload = () => res(); maskImg.onerror = rej; maskImg.src = maskUrl; });

  const W = img.naturalWidth, H = img.naturalHeight;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const maskCanvas = document.createElement("canvas"); maskCanvas.width = W; maskCanvas.height = H;
  const mctx = maskCanvas.getContext("2d")!;
  mctx.drawImage(maskImg, 0, 0, W, H);

  const feather = Number(params.feather ?? 2);
  if (feather > 0) {
    const blurred = document.createElement("canvas"); blurred.width = W; blurred.height = H;
    const bctx = blurred.getContext("2d")!;
    bctx.filter = `blur(${feather}px)`;
    bctx.drawImage(maskCanvas, 0, 0);
    mctx.clearRect(0, 0, W, H); mctx.drawImage(blurred, 0, 0);
  }

  const imgData = ctx.getImageData(0, 0, W, H);
  const maskData = mctx.getImageData(0, 0, W, H);
  const d = imgData.data, m = maskData.data;
  const N = W * H;
  const mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) mask[i] = m[i * 4] > 128 ? 1 : 0;
  const maskedCount = mask.reduce((a, b) => a + b, 0);
  if (maskedCount === 0) throw new Error("遮罩為空，請先在修復工作區塗抹要修復的區域");
  if (maskedCount > N * 0.5) throw new Error("修復區域超過 50%，擴散修復品質會明顯下降，請縮小選取範圍");

  onProgress(20, `修復區域 ${maskedCount} 像素，開始擴散填補…`);
  // BFS 擴散：從邊界向內逐層填補
  const filled = new Uint8Array(N);
  for (let i = 0; i < N; i++) filled[i] = mask[i] ? 0 : 1;
  const queue: number[] = [];
  const inQueue = new Uint8Array(N);
  const neighbors = (idx: number) => {
    const x = idx % W, y = Math.floor(idx / W);
    const out: number[] = [];
    if (x > 0) out.push(idx - 1); if (x < W - 1) out.push(idx + 1);
    if (y > 0) out.push(idx - W); if (y < H - 1) out.push(idx + W);
    return out;
  };
  for (let i = 0; i < N; i++) if (mask[i]) {
    for (const nb of neighbors(i)) if (!mask[nb]) { queue.push(i); inQueue[i] = 1; break; }
  }
  let processed = 0;
  const total = maskedCount;
  // H-2: queue.shift() 是 O(n)，大遮罩會讓修復越來越慢；改用索引指標 O(1) 取出
  let qhead = 0;
  while (qhead < queue.length) {
    const idx = queue[qhead++]!;
    let r = 0, g = 0, b = 0, a = 0, cnt = 0;
    for (const nb of neighbors(idx)) {
      if (filled[nb]) { r += d[nb * 4]; g += d[nb * 4 + 1]; b += d[nb * 4 + 2]; a += d[nb * 4 + 3]; cnt++; }
    }
    if (cnt > 0) { d[idx * 4] = r / cnt; d[idx * 4 + 1] = g / cnt; d[idx * 4 + 2] = b / cnt; d[idx * 4 + 3] = a / cnt; filled[idx] = 1; processed++; }
    for (const nb of neighbors(idx)) if (mask[nb] && !filled[nb] && !inQueue[nb]) { queue.push(nb); inQueue[nb] = 1; }
    if (processed % 5000 === 0) onProgress(20 + Math.round((processed / total) * 70), `修復中 ${Math.round((processed / total) * 100)}%`);
  }
  // 平滑迭代：對修復區做數次模糊以消除塊狀感
  const smoothPasses = Number(params.smooth ?? 3);
  for (let pass = 0; pass < smoothPasses; pass++) {
    const copy = new Uint8ClampedArray(d);
    for (let i = 0; i < N; i++) if (mask[i]) {
      let r = 0, g = 0, b = 0, cnt = 0;
      for (const nb of neighbors(i)) { r += copy[nb * 4]; g += copy[nb * 4 + 1]; b += copy[nb * 4 + 2]; cnt++; }
      d[i * 4] = r / cnt; d[i * 4 + 1] = g / cnt; d[i * 4 + 2] = b / cnt;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  onProgress(95, "修復完成");
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), "image/png"));
  return { name: imageFile.name.replace(/\.[^.]+$/, "") + "_repaired.png", blob };
}

export async function removeBackground(imageFile: File, params: Record<string, unknown>, onProgress: ProgressFn, regionMask?: File | null): Promise<OutFile> {
  const url = URL.createObjectURL(imageFile);
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = url; });
  const W = img.naturalWidth, H = img.naturalHeight;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, W, H);
  const d = imgData.data;
  const tolerance = Number(params.tolerance ?? 40);
  const mode = String(params.mode ?? "corner");
  // 取樣角落顏色
  const samples: [number, number, number][] = [];
  const corners = [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]];
  for (const [x, y] of corners) { const i = (y * W + x) * 4; samples.push([d[i], d[i + 1], d[i + 2]]); }
  if (mode === "white") samples.push([255, 255, 255]);
  onProgress(30, "分析背景顏色…");
  const dist = (r: number, g: number, b: number, s: [number, number, number]) => Math.sqrt((r - s[0]) ** 2 + (g - s[1]) ** 2 + (b - s[2]) ** 2);
  for (let i = 0; i < W * H; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    let minD = Infinity;
    for (const s of samples) minD = Math.min(minD, dist(r, g, b, s));
    if (minD < tolerance) d[i * 4 + 3] = 0;
    else if (minD < tolerance * 1.6) d[i * 4 + 3] = Math.round(255 * ((minD - tolerance) / (tolerance * 0.6)));
  }
  ctx.putImageData(imgData, 0, 0);
  onProgress(90, "去背完成");
  let finalCanvas = canvas;
  if (regionMask) {
    // 區域去背：以原圖為底，只在遮罩範圍內貼上透明結果。
    const base = document.createElement("canvas");
    base.width = W; base.height = H;
    base.getContext("2d")!.drawImage(img, 0, 0);
    finalCanvas = compositeRegionCanvases(base, canvas, await loadMaskCanvas(regionMask), 2);
  }
  const blob = await new Promise<Blob>((res, rej) => finalCanvas.toBlob((b) => (b ? res(b) : rej(new Error("編碼失敗"))), "image/png"));
  return { name: imageFile.name.replace(/\.[^.]+$/, "") + "_nobg.png", blob };
}
