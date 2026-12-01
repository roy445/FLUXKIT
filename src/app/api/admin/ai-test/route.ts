import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { testNvidiaConnection, AiError } from "@/lib/ai/nvidia";

// 管理員專用：測試 NVIDIA 連線（POST /api/admin/ai-test）。
// 做一次最輕量的真實呼叫（輕量聊天模型，幾個 token），驗證金鑰有效且服務可達。
// 不生成圖片、不扣點、不寫入 ai_usage；金鑰只在伺服器端讀取，絕不記錄或回傳。
export async function POST() {
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  try {
    const result = await testNvidiaConnection();
    return NextResponse.json({ ok: true, latencyMs: result.latencyMs });
  } catch (e) {
    if (e instanceof AiError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    return NextResponse.json({ error: "連線測試失敗，請稍後再試" }, { status: 500 });
  }
}
