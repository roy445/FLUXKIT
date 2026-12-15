// 圖片取色：median-cut 量化（純函式，可在 node 用合成像素陣列測試）。
// 把像素依 RGB 三通道中範圍最大的通道反覆切分，直到盒子數達到要求的
// 主色數；切分點取該通道排序後的最大間隔（median-cut 的改良：純中位數
// 切分會把兩種純色切進同一盒、平均出不存在的顏色），沒有間隔時退回
// 中位數。每盒取平均色、覆蓋率 = 該盒像素數 / 計入總像素數。
// 透明像素（alpha < 128）不計入——它們在畫面上看不見，不該佔主色。

export interface PaletteColor {
  hex: string;
  r: number;
  g: number;
  b: number;
  /** 覆蓋率百分比（0–100，四捨五入到小數一位；全部加總約 100） */
  percent: number;
  count: number;
}

interface Box {
  pixels: [number, number, number][];
}

function channelRange(pixels: [number, number, number][], ch: 0 | 1 | 2): number {
  let min = 255;
  let max = 0;
  for (const p of pixels) {
    if (p[ch] < min) min = p[ch];
    if (p[ch] > max) max = p[ch];
  }
  return max - min;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

/**
 * 從 RGBA 像素陣列（canvas ImageData.data 形狀）取出 count 個主色。
 * 回傳依覆蓋率由大到小排序；相同平均色（例如純色圖切出多盒）會合併，
 * 所以回傳數量可能少於 count——那是誠實結果，不湊數。
 */
export function extractPalette(
  data: ArrayLike<number>,
  count: number,
): PaletteColor[] {
  const pixels: [number, number, number][] = [];
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }
  if (pixels.length === 0 || count < 1) return [];

  const boxes: Box[] = [{ pixels }];
  while (boxes.length < count) {
    // 找「像素數 × 最大通道範圍」最大的盒子來切（範圍為 0 的純色盒不切）。
    let bestIdx = -1;
    let bestScore = 0;
    let bestChannel: 0 | 1 | 2 = 0;
    for (let i = 0; i < boxes.length; i++) {
      const px = boxes[i].pixels;
      if (px.length < 2) continue;
      let ch: 0 | 1 | 2 = 0;
      let range = channelRange(px, 0);
      for (const c of [1, 2] as const) {
        const r = channelRange(px, c);
        if (r > range) {
          range = r;
          ch = c;
        }
      }
      const score = range * px.length;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
        bestChannel = ch;
      }
    }
    if (bestIdx < 0) break;
    const box = boxes.splice(bestIdx, 1)[0];
    const sorted = [...box.pixels].sort((a, b) => a[bestChannel] - b[bestChannel]);
    // 切分點：該通道的最大間隔處（兩種純色因此不會被切進同一盒）；
    // 漸層圖沒有明顯間隔時退回中位數。
    let splitAt = Math.floor(sorted.length / 2);
    let bestGap = 0;
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i][bestChannel] - sorted[i - 1][bestChannel];
      if (gap > bestGap) {
        bestGap = gap;
        splitAt = i;
      }
    }
    if (bestGap === 0) splitAt = Math.floor(sorted.length / 2);
    boxes.push({ pixels: sorted.slice(0, splitAt) }, { pixels: sorted.slice(splitAt) });
  }

  const total = pixels.length;
  const byHex = new Map<string, PaletteColor>();
  for (const box of boxes) {
    if (box.pixels.length === 0) continue;
    let r = 0;
    let g = 0;
    let b = 0;
    for (const p of box.pixels) {
      r += p[0];
      g += p[1];
      b += p[2];
    }
    r = Math.round(r / box.pixels.length);
    g = Math.round(g / box.pixels.length);
    b = Math.round(b / box.pixels.length);
    const hex = rgbToHex(r, g, b);
    const existing = byHex.get(hex);
    if (existing) {
      existing.count += box.pixels.length;
    } else {
      byHex.set(hex, { hex, r, g, b, percent: 0, count: box.pixels.length });
    }
  }
  const colors = [...byHex.values()];
  for (const c of colors) {
    c.percent = Math.round((c.count / total) * 1000) / 10;
  }
  colors.sort((a, b) => b.count - a.count);
  return colors;
}
