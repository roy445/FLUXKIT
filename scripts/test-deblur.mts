// 去模糊（deblur）測試：npx tsx scripts/test-deblur.mts
// 對一張真實的模糊圖片（scripts/fixtures/blurry-test.png，800x600，
// 以 Python PIL 對清晰合成圖做高斯模糊 r=6）跑 deblurImageData，
// 斷言銳利度（Laplacian 變異數）有可量測的提升、像素真的改變；
// 另測清晰圖（只做輕度銳化、不爆炸）與純色圖（deblur 應為 no-op，
// changed=false，讓呼叫端的誠實守門有依據）。
// 內含最小 PNG 解碼器（8-bit、非交錯、色版 RGB/RGBA，PIL 預設輸出），
// 不新增依賴。
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { deblurImageData, detectChange, measureSharpness, assessDeblurOutcome } from "../src/lib/engine/deblur";

function decodePng(buf: Buffer): { width: number; height: number; data: Uint8ClampedArray } {
  assert.equal(buf.readUInt32BE(0), 0x89504e47, "not a PNG");
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idats: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idats.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }
  assert.equal(bitDepth, 8, "only 8-bit PNG supported");
  assert.equal(interlace, 0, "only non-interlaced PNG supported");
  assert.ok(colorType === 0 || colorType === 2 || colorType === 6, `unsupported color type ${colorType}`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idats));
  const stride = width * channels;
  const out = new Uint8ClampedArray(width * height * 4);
  let p = 0;
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    const row = raw.subarray(p, p + stride);
    p += stride;
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let v = row[x];
      if (filter === 1) v = (v + a) & 0xff;
      else if (filter === 2) v = (v + b) & 0xff;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        v = (v + pr) & 0xff;
      }
      cur[x] = v;
    }
    for (let x = 0; x < width; x++) {
      const s = x * channels;
      const d = (y * width + x) * 4;
      out[d] = cur[s];
      out[d + 1] = channels >= 3 ? cur[s + 1] : cur[s];
      out[d + 2] = channels >= 3 ? cur[s + 2] : cur[s];
      out[d + 3] = channels === 4 ? cur[s + 3] : 255;
    }
    prev = cur;
  }
  return { width, height, data: out };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}

// 測試圖：優先讀 scripts/fixtures/*.png（PIL 製）；檔案不存在時
// （例如 GitHub 快照推送不含二進位檔）就地以程式生成等價測試圖，
// 測試不依賴二進位 fixture 也能跑。
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSharpImage(width: number, height: number): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(width * height * 4);
  const rnd = mulberry32(20261203);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      // 天空漸層底
      const t = y / height;
      data[i] = Math.round(90 + 80 * t);
      data[i + 1] = Math.round(140 + 60 * (1 - t));
      data[i + 2] = Math.round(200 - 60 * t);
      data[i + 3] = 255;
    }
  }
  const rect = (x0: number, y0: number, w: number, h: number, r: number, g: number, b: number) => {
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y++)
      for (let x = Math.max(0, x0); x < Math.min(width, x0 + w); x++) {
        const i = (y * width + x) * 4;
        data[i] = r; data[i + 1] = g; data[i + 2] = b;
      }
  };
  // 隨機色塊、圓形（以方塊近似）、高對比黑白橫條（模擬文字行）、斜紋
  for (let k = 0; k < 26; k++) {
    const w = 40 + Math.floor(rnd() * 160), h = 30 + Math.floor(rnd() * 120);
    rect(Math.floor(rnd() * (width - w)), Math.floor(rnd() * (height - h)), w, h,
      Math.floor(rnd() * 256), Math.floor(rnd() * 256), Math.floor(rnd() * 256));
  }
  for (let k = 0; k < 10; k++) {
    const y0 = 30 + k * 52;
    for (let s = 0; s < 14; s++) {
      const black = s % 2 === 0;
      rect(40 + s * 52, y0, 46, 10, black ? 20 : 245, black ? 20 : 245, black ? 20 : 245);
    }
  }
  for (let x = 0; x < width; x++) {
    const y = Math.floor(height * 0.72 + 40 * Math.sin(x / 60));
    for (let d = -2; d <= 2; d++) {
      const yy = y + d;
      if (yy < 0 || yy >= height) continue;
      const i = (yy * width + x) * 4;
      data[i] = 30; data[i + 1] = 30; data[i + 2] = 30;
    }
  }
  return { width, height, data };
}

function boxBlurOnce(src: Uint8ClampedArray, width: number, height: number, radius: number): Uint8ClampedArray {
  const tmp = new Float32Array(width * height * 4);
  const out = new Uint8ClampedArray(width * height * 4);
  const win = radius * 2 + 1;
  for (let y = 0; y < height; y++) {
    let acc = [0, 0, 0, 0];
    for (let x = -radius; x <= radius; x++) {
      const xx = Math.min(width - 1, Math.max(0, x));
      const i = (y * width + xx) * 4;
      for (let c = 0; c < 4; c++) acc[c] += src[i + c];
    }
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) tmp[i + c] = acc[c] / win;
      const xa = Math.min(width - 1, Math.max(0, x - radius));
      const xb = Math.min(width - 1, Math.max(0, x + radius + 1));
      const ia = (y * width + xa) * 4, ib = (y * width + xb) * 4;
      for (let c = 0; c < 4; c++) acc[c] += src[ib + c] - src[ia + c];
    }
  }
  for (let x = 0; x < width; x++) {
    let acc = [0, 0, 0, 0];
    for (let y = -radius; y <= radius; y++) {
      const yy = Math.min(height - 1, Math.max(0, y));
      const i = (yy * width + x) * 4;
      for (let c = 0; c < 4; c++) acc[c] += tmp[i + c];
    }
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) out[i + c] = acc[c] / win;
      const ya = Math.min(height - 1, Math.max(0, y - radius));
      const yb = Math.min(height - 1, Math.max(0, y + radius + 1));
      const ia = (ya * width + x) * 4, ib = (yb * width + x) * 4;
      for (let c = 0; c < 4; c++) acc[c] += tmp[ib + c] - tmp[ia + c];
    }
  }
  return out;
}

function generateFixtures(): Record<string, { width: number; height: number; data: Uint8ClampedArray }> {
  const sharp = makeSharpImage(800, 600);
  let blurred: Uint8ClampedArray = sharp.data;
  for (let p = 0; p < 3; p++) blurred = boxBlurOnce(blurred, 800, 600, 6);
  const blurry = { width: 800, height: 600, data: blurred };
  const flatData = new Uint8ClampedArray(800 * 600 * 4);
  for (let i = 0; i < flatData.length; i += 4) { flatData[i] = 120; flatData[i + 1] = 180; flatData[i + 2] = 90; flatData[i + 3] = 255; }
  const flat = { width: 800, height: 600, data: flatData };
  return { "blurry-test.png": blurry, "sharp-test.png": sharp, "flat-test.png": flat };
}

const generated = generateFixtures();
function loadFixture(name: keyof typeof generated) {
  const p = `scripts/fixtures/${name}`;
  if (existsSync(p)) return decodePng(readFileSync(p));
  return generated[name];
}

const blurry = loadFixture("blurry-test.png");
const sharp = loadFixture("sharp-test.png");
const flat = loadFixture("flat-test.png");

check("模糊圖判定為 blurry（LapVar < 50），清晰圖不是", () => {
  const b = measureSharpness(blurry.data, blurry.width, blurry.height);
  const s = measureSharpness(sharp.data, sharp.width, sharp.height);
  console.log(`      blurry LapVar=${b.laplacianVariance.toFixed(2)} edgeEnergy=${b.edgeEnergy.toFixed(2)}`);
  console.log(`      sharp  LapVar=${s.laplacianVariance.toFixed(2)} edgeEnergy=${s.edgeEnergy.toFixed(2)}`);
  assert.ok(b.laplacianVariance < 50, `blurry fixture must measure < 50, got ${b.laplacianVariance}`);
  assert.ok(s.laplacianVariance > 500, `sharp fixture must measure > 500, got ${s.laplacianVariance}`);
});

check("模糊圖去模糊後銳利度明顯提升（>= 2x），像素真的改變", () => {
  const r = deblurImageData(blurry);
  console.log(`      LapVar ${r.sharpnessBefore.laplacianVariance.toFixed(2)} -> ${r.sharpnessAfter.laplacianVariance.toFixed(2)} (${r.improvementRatio.toFixed(2)}x), meanAbsDiff=${r.meanAbsDiff.toFixed(2)}, changedPixels=${(r.changedPixelRatio * 100).toFixed(1)}%, strength=${r.strength.toFixed(2)}`);
  assert.ok(r.blurry, "blurry fixture must be classified blurry");
  assert.ok(r.improvementRatio >= 2, `improvement must be >= 2x, got ${r.improvementRatio.toFixed(2)}x`);
  assert.ok(r.meanAbsDiff >= 1, `meanAbsDiff must be >= 1, got ${r.meanAbsDiff}`);
  assert.ok(r.changed, "deblur must report changed=true on the blurry fixture");
  assert.ok(r.changedPixelRatio >= 0.05, `changedPixelRatio must be >= 5%, got ${r.changedPixelRatio}`);
});

check("去模糊結果通過誠實守門（assessDeblurOutcome improved=true）", () => {
  const r = deblurImageData(blurry);
  // 模擬升頻後縮回原尺寸的比較：直接以去模糊輸出當作「縮回後」的圖。
  const change = detectChange(blurry.data, r.data);
  const verdict = assessDeblurOutcome(r.sharpnessBefore, r.sharpnessAfter, change.meanAbsDiff);
  console.log(`      ${verdict.reason}`);
  assert.ok(verdict.improved, "deblurred blurry image must pass the honesty gate");
});

check("清晰圖只做輕度銳化（提升 < 3x，不過度）", () => {
  const r = deblurImageData(sharp);
  console.log(`      LapVar ${r.sharpnessBefore.laplacianVariance.toFixed(2)} -> ${r.sharpnessAfter.laplacianVariance.toFixed(2)} (${r.improvementRatio.toFixed(2)}x), strength=${r.strength.toFixed(2)}`);
  assert.ok(!r.blurry, "sharp fixture must not be classified blurry");
  assert.ok(r.improvementRatio < 3, `sharp image must not be over-sharpened, got ${r.improvementRatio.toFixed(2)}x`);
  assert.ok(r.strength < 0.5, `sharp image must use mild strength, got ${r.strength}`);
});

check("誠實守門：模糊圖若幾乎沒改善，assessDeblurOutcome 必須判 improved=false（呼叫端據此丟錯、不扣點）", () => {
  const before = measureSharpness(blurry.data, blurry.width, blurry.height);
  const noChange = assessDeblurOutcome(before, before, 0);
  console.log(`      no-change verdict: improved=${noChange.improved} (${noChange.reason})`);
  assert.ok(!noChange.improved, "identical output must fail the honesty gate");
  const flatStats = measureSharpness(flat.data, flat.width, flat.height);
  const flatVerdict = assessDeblurOutcome(flatStats, flatStats, 0);
  assert.ok(flatVerdict.improved, "flat image must NOT be blocked (nothing to repair, resize is still legitimate)");
});

check("純色圖去模糊為 no-op（changed=false），供守門判斷", () => {
  const r = deblurImageData(flat);
  console.log(`      LapVar=${r.sharpnessBefore.laplacianVariance.toFixed(2)}, meanAbsDiff=${r.meanAbsDiff.toFixed(2)}, changed=${r.changed}`);
  assert.ok(!r.changed, "flat image deblur must report changed=false");
  assert.ok(r.meanAbsDiff < 0.5, "flat image must barely change");
});

console.log(`\ntest-deblur: ${passed} checks passed`);
