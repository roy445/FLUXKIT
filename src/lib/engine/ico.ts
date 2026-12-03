// 最小 ICO 編碼器（純位元組操作，不依賴 DOM，可在 Node 測試）。
// ICO 容器格式：ICONDIR（6 bytes）+ ICONDIRENTRY（16 bytes）+ 影像資料。
// 依 ICO 規格（Vista 起），影像資料可直接存放完整的 PNG 檔案，
// 因此這裡不做 BMP/DIB 編碼，而是把 Canvas 產生的 PNG 原封不動包進 ICO。
// 尺寸上限 256（ICO 以 1 byte 記錄寬/高，0 代表 256）。
export function encodeIcoFromPng(png: Uint8Array, width: number, height: number): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || width > 256 || height < 1 || height > 256) {
    throw new Error("ICO 尺寸需為 1–256 px");
  }
  if (png.length < 8 || png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) {
    throw new Error("ICO 需要有效的 PNG 資料");
  }
  const out = new Uint8Array(6 + 16 + png.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true); // reserved，必須為 0
  dv.setUint16(2, 1, true); // type：1 = icon（2 = cursor）
  dv.setUint16(4, 1, true); // count：1 張影像
  out[6] = width === 256 ? 0 : width;
  out[7] = height === 256 ? 0 : height;
  out[8] = 0; // 調色盤顏色數（PNG 不使用）
  out[9] = 0; // reserved
  dv.setUint16(10, 1, true); // color planes
  dv.setUint16(12, 32, true); // bits per pixel
  dv.setUint32(14, png.length, true); // 影像資料大小
  dv.setUint32(18, 22, true); // 影像資料偏移
  out.set(png, 22);
  return out;
}

// 驗證 ICO 檔頭（供測試與除錯用）：回傳 entry 資訊，格式錯誤時 throw。
export function parseIcoHeader(ico: Uint8Array): { width: number; height: number; imageSize: number; imageOffset: number } {
  if (ico.length < 22) throw new Error("ICO 檔案過小");
  const dv = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
  if (dv.getUint16(0, true) !== 0 || dv.getUint16(2, true) !== 1 || dv.getUint16(4, true) !== 1) {
    throw new Error("不是有效的 ICO 檔（reserved/type/count 不符）");
  }
  const width = ico[6] === 0 ? 256 : ico[6];
  const height = ico[7] === 0 ? 256 : ico[7];
  const imageSize = dv.getUint32(14, true);
  const imageOffset = dv.getUint32(18, true);
  if (imageOffset + imageSize !== ico.length) throw new Error("ICO 影像資料長度與檔頭不符");
  if (ico[imageOffset] !== 0x89 || ico[imageOffset + 1] !== 0x50) throw new Error("ICO 內嵌影像不是 PNG");
  return { width, height, imageSize, imageOffset };
}
