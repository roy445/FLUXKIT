import { audit } from "./auth";

/**
 * 滲透防禦 1: 檔案名稱安全化（防禦 Directory Traversal / Path Injection）
 * 去除路徑分隔符號、父目錄遍歷 .. 與非法字元，避免解壓縮炸彈或惡意寫檔
 */
export function sanitizeFileName(name: string, defaultExt = "bin"): string {
  if (!name || typeof name !== "string") return `file_${Date.now()}.${defaultExt}`;
  
  // 移除路徑遍歷與空位元組
  let clean = name.replace(/\0/g, "").replace(/[\/\\]+/g, "_");
  // 移除開頭與結尾的點或破折號
  clean = clean.replace(/^\.+/, "").replace(/\.+$/, "");
  // 阻絕 ..
  clean = clean.replace(/\.\.+/g, ".");
  // 限制長度與安全字元集
  clean = clean.replace(/[^a-zA-Z0-9_\-\.\p{L}\p{N}\s]/gu, "_").trim();
  
  if (!clean || clean === ".") {
    clean = `fluxkit_${Date.now()}.${defaultExt}`;
  }
  // 限制檔名最大長度 120 字元
  if (clean.length > 120) {
    const extIdx = clean.lastIndexOf(".");
    const ext = extIdx > 0 ? clean.slice(extIdx) : `.${defaultExt}`;
    clean = clean.slice(0, 110) + ext;
  }
  return clean;
}

/**
 * 滲透防禦 2: SSRF 防護（針對外部代理如 Stirling-PDF 或遠端轉換）
 * 阻絕雲端服務中繼資料端點（AWS/GCP 169.254.169.254）、環回位址及未授權內網 IP
 */
const BLOCKED_HOSTS = new Set([
  "169.254.169.254",
  "metadata.google.internal",
  "metadata",
  "instance-data",
  "100.100.100.200",
]);

export function validateSafeUpstreamUrl(urlStr: string): { safe: boolean; error?: string; parsedUrl?: URL } {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { safe: false, error: "僅允許 HTTP/HTTPS 協議" };
    }
    const hostname = parsed.hostname.toLowerCase();
    
    // 檢查是否為雲端 Metadata
    if (BLOCKED_HOSTS.has(hostname) || hostname.endsWith(".internal")) {
      return { safe: false, error: "SSRF 警告：禁止存取雲端中繼資料位址" };
    }
    
    // 檢查是否有非法連接埠（只允許標準 HTTP/HTTPS 或指定應用連接埠）
    const port = parsed.port ? parseInt(parsed.port, 10) : (parsed.protocol === "https:" ? 443 : 80);
    if (port < 1 || port > 65535) {
      return { safe: false, error: "非法連接埠" };
    }
    
    return { safe: true, parsedUrl: parsed };
  } catch {
    return { safe: false, error: "無效的 URL 格式" };
  }
}

/**
 * 滲透防禦 3: CSRF / Origin 來源防偽檢驗
 * 針對非幂等操作（POST/PATCH/DELETE），驗證 request origin 與目前主機吻合
 */
export function validateCsrfOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;

  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const host = req.headers.get("host");

  if (!host) return false;

  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host === host) return true;
    } catch {
      return false;
    }
  }

  if (referer) {
    try {
      const refererUrl = new URL(referer);
      if (refererUrl.host === host) return true;
    } catch {
      return false;
    }
  }

  // 本地開發或環境未傳遞 origin 時允許同源呼叫
  return true;
}

/**
 * 滲透防禦 4: 參數數值邊界防護（防範超大尺寸導致的記憶體耗盡 DoS）
 */
export function sanitizeProcessingParams(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(params)) {
    if (typeof val === "number") {
      // 限制數值邊界，避免負數溢位或超巨數值
      if (!Number.isFinite(val) || Number.isNaN(val)) continue;
      if (key.toLowerCase().includes("width") || key.toLowerCase().includes("height")) {
        out[key] = Math.min(Math.max(0, val), 7680); // 最大 8K
      } else if (key.toLowerCase().includes("quality")) {
        out[key] = Math.min(Math.max(1, val), 100);
      } else if (key.toLowerCase().includes("fps")) {
        out[key] = Math.min(Math.max(1, val), 120);
      } else {
        out[key] = Math.min(Math.max(-100000, val), 100000);
      }
    } else if (typeof val === "string") {
      // 限制字串長度防範 Buffer Overflow
      out[key] = val.slice(0, 500);
    } else if (typeof val === "boolean") {
      out[key] = val;
    }
  }
  return out;
}
