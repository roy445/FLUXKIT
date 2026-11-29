import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

// Stirling-PDF 代理：需伺服器設定 STIRLING_PDF_URL（例如 http://localhost:8080）
// 正式部署請以 Docker 部署 Stirling-PDF，並僅允許內網存取
export async function POST(req: Request) {
  await ensureSeed();
  try { await requireUser(); } catch { return NextResponse.json({ error: "請先登入" }, { status: 401 }); }
  const base = process.env.STIRLING_PDF_URL;
  if (!base) return NextResponse.json({ error: "Stirling-PDF 服務未設定（STIRLING_PDF_URL）。請部署 Stirling-PDF 後重試，或使用內建 PDF 工具。" }, { status: 503 });
  
  // 滲透防禦: SSRF 檢驗
  const { validateSafeUpstreamUrl } = await import("@/lib/security");
  const ssrfCheck = validateSafeUpstreamUrl(base);
  if (!ssrfCheck.safe) {
    return NextResponse.json({ error: "伺服器環境安全性設定錯誤：" + ssrfCheck.error }, { status: 500 });
  }
  const form = await req.formData();
  const file = form.get("file") as File | null;
  const password = String(form.get("password") ?? "");
  if (!file || !password) return NextResponse.json({ error: "請提供檔案與密碼" }, { status: 400 });
  // Stirling-PDF 加密端點（依版本可能不同，預設 /api/v1/security/encrypt）
  const upstream = new FormData();
  upstream.append("fileInput", file);
  upstream.append("password", password);
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/api/v1/security/encrypt`, { method: "POST", body: upstream });
    if (!res.ok) return NextResponse.json({ error: `Stirling-PDF 回傳 ${res.status}，請確認服務版本與端點` }, { status: 502 });
    const blob = await res.blob();
    return new Response(blob, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="encrypted.pdf"` } });
  } catch (e) {
    return NextResponse.json({ error: "無法連線 Stirling-PDF 服務：" + (e instanceof Error ? e.message : "未知錯誤") }, { status: 502 });
  }
}
