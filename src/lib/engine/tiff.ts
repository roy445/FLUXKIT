// 最小 baseline TIFF 編碼器（純位元組操作，不依賴 DOM，可在 Node 測試）。
// 輸出為標準 TIFF 6.0：little-endian、RGB、每樣本 8 bit、無壓縮（Compression=1）、
// chunky 平面、單一 strip。任何符合 TIFF 6.0 的讀取器（Pillow、ImageMagick、
// Photoshop、Windows 相片檢視器）都能開啟；代價是檔案較大（未壓縮）。
// 不做 LZW 壓縮：保持編碼器短小可驗證，且避免專利/相容性疑慮。
// rgb 為 w*h*3 位元組（已去除 alpha；呼叫端需先把透明像素合成在白底上）。
export function encodeTiffFromRgb(rgb: Uint8Array, width: number, height: number): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error("TIFF 尺寸無效");
  }
  if (rgb.length !== width * height * 3) throw new Error("TIFF RGB 資料長度與尺寸不符");
  const ENTRY_COUNT = 10;
  const ifdOffset = 8;
  const ifdSize = 2 + ENTRY_COUNT * 12 + 4; // count + entries + next-IFD
  const bitsOffset = ifdOffset + ifdSize; // BitsPerSample 陣列位置（3 個 SHORT = 6 bytes）
  const dataOffset = bitsOffset + 6; // 像素資料位置（140，偶數對齊）
  const total = dataOffset + rgb.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  // --- 檔頭 ---
  out[0] = 0x49; out[1] = 0x49; // "II" little-endian
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifdOffset, true);
  // --- IFD ---
  dv.setUint16(ifdOffset, ENTRY_COUNT, true);
  const setEntry = (i: number, tag: number, type: number, count: number, value: number) => {
    const o = ifdOffset + 2 + i * 12;
    dv.setUint16(o, tag, true);
    dv.setUint16(o + 2, type, true);
    dv.setUint32(o + 4, count, true);
    dv.setUint32(o + 8, value, true);
  };
  const SHORT = 3, LONG = 4;
  setEntry(0, 256, LONG, 1, width); // ImageWidth
  setEntry(1, 257, LONG, 1, height); // ImageLength
  setEntry(2, 258, SHORT, 3, bitsOffset); // BitsPerSample -> [8,8,8]
  setEntry(3, 259, SHORT, 1, 1); // Compression：1 = 無壓縮
  setEntry(4, 262, SHORT, 1, 2); // Photometric：2 = RGB
  setEntry(5, 273, LONG, 1, dataOffset); // StripOffsets
  setEntry(6, 277, SHORT, 1, 3); // SamplesPerPixel
  setEntry(7, 278, LONG, 1, height); // RowsPerStrip（整張一個 strip）
  setEntry(8, 279, LONG, 1, rgb.length); // StripByteCounts
  setEntry(9, 284, SHORT, 1, 1); // PlanarConfiguration：1 = chunky
  dv.setUint32(ifdOffset + 2 + ENTRY_COUNT * 12, 0, true); // next IFD = 0
  dv.setUint16(bitsOffset, 8, true);
  dv.setUint16(bitsOffset + 2, 8, true);
  dv.setUint16(bitsOffset + 4, 8, true);
  out.set(rgb, dataOffset);
  return out;
}
