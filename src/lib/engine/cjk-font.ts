// 中文字體載入器（H-4 / M-9 共用）
// pdf-lib 內建字體（Helvetica）沒有 CJK 字形，中文會變成亂碼或拋錯。
// 做法：文字含中文時，從 CDN 載入 Noto Sans TC（OFL 授權）並以 fontkit 完整嵌入；
// 只有純 ASCII 文字時沿用內建 Helvetica（零下載）。字體下載失敗時明確拋錯，
// 絕不輸出亂碼 PDF。
import { PDFDocument, PDFFont, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

// Noto Sans TC 400 Regular（靜態 TTF，約 7MB；@expo-google-fonts/noto-sans-tc@0.4.4，OFL）
// 僅在文字含中文時才下載一次，之後快取於記憶體。
const FONT_URLS = [
  "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-tc@0.4.4/400Regular/NotoSansTC_400Regular.ttf",
  "https://unpkg.com/@expo-google-fonts/noto-sans-tc@0.4.4/400Regular/NotoSansTC_400Regular.ttf",
];

let fontBytesPromise: Promise<ArrayBuffer> | null = null;

/** 供 FFmpeg 字幕燒錄使用：取得 Noto Sans TC 400 的原始位元組（會快取）。 */
export async function fetchCjkFontBytes(): Promise<Uint8Array> {
  const buf = await loadCjkFontBytes();
  return new Uint8Array(buf);
}

/** Helvetica（WinAnsi）編得出的字元範圍；超出就必須用完整嵌入字體。 */
export function isWinAnsiEncodable(text: string): boolean {
  return /^[\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2026]*$/.test(text);
}

export function hasCjk(text: string): boolean {
  return /[㐀-䶿一-鿿豈-﫿]/.test(text);
}

async function loadCjkFontBytes(): Promise<ArrayBuffer> {
  if (!fontBytesPromise) {
    fontBytesPromise = (async () => {
      for (const url of FONT_URLS) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 1_000_000) return buf;
        } catch {
          // 換下一個 CDN
        }
      }
      throw new Error("中文字體下載失敗");
    })();
  }
  return fontBytesPromise;
}

/**
 * 依文字內容選擇字體：
 * - 無中文：內建 Helvetica / HelveticaBold（免下載）
 * - 有中文：下載 Noto Sans TC 並完整嵌入（子集會缺字形，見下方說明）
 * 字體下載失敗時拋出明確錯誤（呼叫端會顯示給使用者），不輸出亂碼。
 */
export async function resolveTextFont(doc: PDFDocument, text: string, bold: boolean): Promise<PDFFont> {
  if (!hasCjk(text) && isWinAnsiEncodable(text)) {
    return doc.embedFont(bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
  }
  const bytes = await loadCjkFontBytes().catch(() => null);
  if (!bytes) {
    throw new Error("此文字含有中文，需要下載中文字體（Noto Sans TC），但字體下載失敗，請檢查網路後重試");
  }
  // registerFontkit 是實例方法（pdf-lib）：每個文件嵌入自訂字體前都要註冊一次
  doc.registerFontkit(fontkit);
  // 不可 subset：@pdf-lib/fontkit 的子集字型在常見 PDF 閱讀器（poppler 實測）
  // 會缺字形——文字抽取得到、畫面卻只剩少數字（2026-12-15 以 pdftoppm 驗證，
  // 「第 1 頁」只畫得出「第」）。完整嵌入檔案會大約 4MB，但每個字都畫得出來；
  // 誠實優先於檔案大小，絕不輸出看不見字的 PDF。
  return doc.embedFont(bytes, { subset: false });
}
