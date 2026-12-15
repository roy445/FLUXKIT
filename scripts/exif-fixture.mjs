// 測試用 EXIF 產生器：把含 GPS／相機／拍攝時間的 APP1 段插入 JPEG，
// 供單元測試與 CDP 驗證「去 EXIF」真的讀得到、也真的去得掉。
// 純位元組組裝，無外部相依。

function buildTiff(orientation = null) {
  // Little-endian TIFF：IFD0(Make/Model/DateTime/ExifIFD/GPSIFD)
  // + ExifIFD(DateTimeOriginal) + GPSIFD(lat/lng) + 字串/有理數資料區
  const chunks = [];
  let offset = 0;
  const push = (buf) => {
    chunks.push(buf);
    const at = offset;
    offset += buf.length;
    return at;
  };
  const u16 = (v) => Buffer.from([v & 0xff, (v >> 8) & 0xff]);
  const u32 = (v) => Buffer.from([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff]);

  // 版面規劃（offset 自 TIFF 開頭起算）：
  // 0: header(8)  8: IFD0(2+5*12+4=66)  74: ExifIFD(2+1*12+4=18)
  // 92: GPSIFD(2+4*12+4=54)  146: 資料區
  const ifd0Count = orientation ? 6 : 5;
  const IFD0 = 8;
  const EXIF_IFD = IFD0 + 2 + ifd0Count * 12 + 4;
  const GPS_IFD = EXIF_IFD + 18;
  const DATA = GPS_IFD + 54;

  const make = Buffer.from("TestCam\0", "ascii");
  const model = Buffer.from("TestCam X100\0", "ascii");
  const datetime = Buffer.from("2026:12:01 10:20:30\0", "ascii");
  const latRef = Buffer.from("N\0", "ascii");
  const lngRef = Buffer.from("E\0", "ascii");
  // 台北 25.0330, 121.5654 → 度/分/秒有理數
  const lat = [[25, 1], [1, 1], [588, 10]]; // 25° 1' 58.8"
  const lng = [[121, 1], [33, 1], [5544, 100]]; // 121° 33' 55.44"
  const rationals = (arr) => Buffer.concat(arr.flatMap(([n, d]) => [u32(n), u32(d)]));

  const dataParts = [make, model, datetime, latRef, lngRef, rationals(lat), rationals(lng)];
  const dataOffsets = [];
  {
    let at = DATA;
    for (const part of dataParts) {
      dataOffsets.push(at);
      at += part.length;
      if (at % 2) at += 1; // 對齊偶數
    }
  }
  const [makeOff, modelOff, dtOff, latRefOff, lngRefOff, latOff, lngOff] = dataOffsets;

  const entry = (tag, type, count, valueBuf) => {
    const value = Buffer.alloc(4);
    valueBuf.copy(value, 0, 0, Math.min(4, valueBuf.length));
    return Buffer.concat([u16(tag), u16(type), u32(count), value]);
  };
  const asciiEntry = (tag, str, off) =>
    str.length <= 4 ? entry(tag, 2, str.length, str) : entry(tag, 2, str.length, u32(off));

  push(Buffer.concat([Buffer.from("II", "ascii"), u16(42), u32(IFD0)]));
  // IFD0
  push(u16(ifd0Count));
  if (orientation) push(entry(0x0112, 3, 1, u16(orientation))); // Orientation
  push(asciiEntry(0x010f, make, makeOff)); // Make
  push(asciiEntry(0x0110, model, modelOff)); // Model
  push(asciiEntry(0x0132, datetime, dtOff)); // DateTime
  push(entry(0x8769, 4, 1, u32(EXIF_IFD))); // ExifIFD pointer
  push(entry(0x8825, 4, 1, u32(GPS_IFD))); // GPSIFD pointer
  push(u32(0));
  // ExifIFD
  push(u16(1));
  push(asciiEntry(0x9003, datetime, dtOff)); // DateTimeOriginal
  push(u32(0));
  // GPSIFD
  push(u16(4));
  push(asciiEntry(1, latRef, latRefOff)); // GPSLatitudeRef
  push(entry(2, 5, 3, u32(latOff))); // GPSLatitude
  push(asciiEntry(3, lngRef, lngRefOff)); // GPSLongitudeRef
  push(entry(4, 5, 3, u32(lngOff))); // GPSLongitude
  push(u32(0));
  // 資料區（偶數對齊）
  for (const part of dataParts) {
    push(part);
    if (offset % 2) push(Buffer.from([0]));
  }
  return Buffer.concat(chunks);
}

/** 回傳 JPEG APP1 EXIF 段（含 marker 與長度）。 */
export function exifApp1Segment(orientation = null) {
  const tiff = buildTiff(orientation);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "ascii"), tiff]);
  const len = payload.length + 2;
  return Buffer.concat([Buffer.from([0xff, 0xe1, (len >> 8) & 0xff, len & 0xff]), payload]);
}

/** 把 EXIF 段插入 JPEG（SOI 之後）。輸入須為 JPEG bytes。 */
export function injectExif(jpegBytes, orientation = null) {
  const buf = Buffer.from(jpegBytes);
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error("injectExif 需要 JPEG bytes");
  return Buffer.concat([buf.subarray(0, 2), exifApp1Segment(orientation), buf.subarray(2)]);
}
