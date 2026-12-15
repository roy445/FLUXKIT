// AI 圖片工具批次 5（2026-12-15）的純邏輯：AI 物件移除、老照片上色、
// AI 風格轉換。全部不碰 DOM，可在 node 直接單元測試
// （scripts/test-ai-image-batch5.mts）。
//
// 誠實設計（物件移除）：AI 端點只接受「提示詞 + 一張圖片」，沒有遮罩
// 通道。為了讓使用者的選取真的影響結果，流程是：
//   1. 把選取區域以鮮豔洋紅色（照片中極少出現的顏色）實心塗滿，
//      合成一張「標記圖」送給 AI，提示詞明講洋紅色區域是要移除的物件；
//   2. AI 回傳後，只把選取區域（羽化邊緣）的像素取自 AI 結果，
//      未選取像素原樣保留原圖——AI 即使改了其他地方也不會進到成品。
// 因此選取同時影響送出的圖片、提示詞與最終合成，不是假選取。

/** 標記色：鮮豔洋紅。照片裡幾乎不會自然出現，AI 容易辨認要移除的範圍。 */
export const MARKER_RGB: readonly [number, number, number] = [255, 0, 255];

/**
 * 把遮罩（白 = 選取，讀 alpha 或亮度皆可，取 alpha 通道）以標記色
 * 實心塗到原圖上，回傳送給 AI 的標記圖像素。原圖與遮罩須同尺寸。
 * 遮罩 alpha >= threshold 的像素整顆換成標記色（不做半透明混合，
 * 讓 AI 看到的是明確的實心標記）。
 */
export function applyMarker(
  original: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  threshold = 128,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(original);
  const n = Math.min(original.length, mask.length);
  for (let i = 0; i + 3 < n; i += 4) {
    if (mask[i + 3] >= threshold) {
      out[i] = MARKER_RGB[0];
      out[i + 1] = MARKER_RGB[1];
      out[i + 2] = MARKER_RGB[2];
      out[i + 3] = 255;
    }
  }
  return out;
}

/** 遮罩覆蓋率（0–1）：alpha >= threshold 的像素比例。 */
export function maskCoverage(mask: Uint8ClampedArray, threshold = 128): number {
  let total = 0;
  let covered = 0;
  for (let i = 3; i < mask.length; i += 4) {
    total++;
    if (mask[i] >= threshold) covered++;
  }
  return total === 0 ? 0 : covered / total;
}

/**
 * 遮罩 alpha 正規化：選取器以 0.92 alpha 塗遮罩（讓使用者還看得到底圖），
 * 合成前把 alpha 拉回 0–255，否則選取區會透出 8% 原圖殘影。
 */
export function normalizeMaskAlpha(mask: Uint8ClampedArray, paintedAlpha = 0.92): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(mask);
  for (let i = 3; i < out.length; i += 4) {
    out[i] = Math.min(255, Math.round(out[i] / paintedAlpha));
  }
  return out;
}

/**
 * 最終合成：未選取像素 = 原圖（逐像素原樣），選取像素 = AI 結果，
 * 邊緣以 featherAlpha（0–255，來自模糊過的遮罩 alpha）平滑過渡。
 * original / ai / featherAlpha 須同尺寸（ai 先由工作區縮放到原圖尺寸）。
 */
export function compositeMasked(
  original: Uint8ClampedArray,
  ai: Uint8ClampedArray,
  featherAlpha: Uint8ClampedArray,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(original.length);
  const n = Math.min(original.length, ai.length, featherAlpha.length);
  for (let i = 0; i + 3 < n; i += 4) {
    const a = featherAlpha[i + 3] / 255;
    if (a <= 0) {
      out[i] = original[i];
      out[i + 1] = original[i + 1];
      out[i + 2] = original[i + 2];
    } else if (a >= 1) {
      out[i] = ai[i];
      out[i + 1] = ai[i + 1];
      out[i + 2] = ai[i + 2];
    } else {
      out[i] = Math.round(original[i] * (1 - a) + ai[i] * a);
      out[i + 1] = Math.round(original[i + 1] * (1 - a) + ai[i + 1] * a);
      out[i + 2] = Math.round(original[i + 2] * (1 - a) + ai[i + 2] * a);
    }
    out[i + 3] = 255;
  }
  return out;
}

/**
 * 平均彩度（0–1）：取樣像素的 (max-min)/255 平均。接近 0 = 黑白照片，
 * 用於上色工具提醒「這張看起來已經是彩色的」。
 */
export function averageSaturation(pixels: Uint8ClampedArray, sampleStep = 16): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i + 2 < pixels.length; i += 4 * sampleStep) {
    const max = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
    const min = Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
    sum += (max - min) / 255;
    count++;
  }
  return count === 0 ? 0 : sum / count;
}

// ---------- 提示詞（伺服器端組裝，前端只傳選項與選填提示） ----------

/** 物件移除提示詞：明講洋紅標記 = 要移除的物件、其餘保持不變。 */
export function objectRemovePrompt(objectHint?: string): string {
  const base =
    "Remove the unwanted object covered by the solid bright magenta (hot pink) painted area in this photo. " +
    "Completely erase everything under the magenta paint and fill that area with a plausible, seamless continuation of the surrounding background, matching the scene's perspective, lighting, colors and texture, as if the object was never there. " +
    "The magenta paint itself must not appear anywhere in the result. " +
    "Keep every part of the photo outside the magenta area completely unchanged. Photorealistic, no text, no watermark.";
  const hint = objectHint?.trim();
  return hint ? `${base} The marked object is: ${hint}.` : base;
}

export interface ColorizeMode {
  id: string;
  label: string;
  /** 給使用者看的一句說明 */
  blurb: string;
  prompt: string;
}

export const COLORIZE_MODES: ColorizeMode[] = [
  {
    id: "natural",
    label: "自然上色",
    blurb: "依場景推測真實色彩，膚色、天空、植被盡量自然。",
    prompt:
      "Colorize this black-and-white photo with realistic, natural colors: believable skin tones, sky, vegetation, clothing and materials for the scene and era. " +
      "Keep the exact same composition, people, faces, poses and details; only add color. Do not add or remove anything. Photorealistic, no text, no watermark.",
  },
  {
    id: "warm",
    label: "懷舊暖色",
    blurb: "帶一點老照片的暖黃色調，像保存多年的彩色相片。",
    prompt:
      "Colorize this black-and-white photo in a warm, nostalgic vintage color palette, like a well-preserved color photograph from decades ago: gentle warm tones, slightly faded film colors, soft contrast. " +
      "Keep the exact same composition, people, faces, poses and details; only add color. Do not add or remove anything. Photorealistic, no text, no watermark.",
  },
];

export function colorizePrompt(modeId: string, hint?: string): string {
  const mode = COLORIZE_MODES.find((m) => m.id === modeId) ?? COLORIZE_MODES[0];
  const h = hint?.trim();
  return h ? `${mode.prompt} Context about this photo: ${h}.` : mode.prompt;
}

export interface StylePreset {
  id: string;
  label: string;
  /** 給使用者看的一句說明（誠實描述預期效果） */
  blurb: string;
  prompt: string;
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: "anime",
    label: "動畫風",
    blurb: "乾淨線條與平塗色塊，像動畫電影的一格畫面。",
    prompt:
      "Redraw this photo as a high-quality anime film still: clean line art, flat cel-shaded colors with soft gradients, expressive but faithful faces, detailed anime background art. " +
      "Keep the same composition, poses, clothing and scene layout. No text, no watermark, no speech bubbles.",
  },
  {
    id: "watercolor",
    label: "水彩",
    blurb: "透明水彩的暈染與紙紋，邊緣柔和。",
    prompt:
      "Repaint this photo as a delicate transparent watercolor painting on textured paper: soft pigment washes, gentle color bleeding at edges, visible paper grain, light airy tones with white paper showing through in highlights. " +
      "Keep the same composition, poses and scene layout. No text, no watermark, no frame.",
  },
  {
    id: "oil",
    label: "油畫",
    blurb: "厚塗筆觸與濃郁色彩，像古典油畫。",
    prompt:
      "Repaint this photo as a classical oil painting on canvas: visible impasto brushstrokes, rich layered pigments, dramatic chiaroscuro lighting, canvas texture throughout. " +
      "Keep the same composition, poses and scene layout. No text, no watermark, no frame.",
  },
  {
    id: "sketch",
    label: "素描",
    blurb: "黑白鉛筆素描，排線陰影與紙面質感。",
    prompt:
      "Redraw this photo as a detailed black-and-white pencil sketch on white paper: graphite shading with cross-hatching, fine line work, tonal gradation from light gray to deep black, no color at all. " +
      "Keep the same composition, poses and scene layout. No text, no watermark.",
  },
];

export function stylePrompt(presetId: string, hint?: string): string {
  const preset = STYLE_PRESETS.find((p) => p.id === presetId) ?? STYLE_PRESETS[0];
  const h = hint?.trim();
  return h ? `${preset.prompt} Extra direction: ${h}.` : preset.prompt;
}
