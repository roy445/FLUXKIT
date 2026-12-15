// 瀏覽器端 AI 呼叫輔助（不含任何金鑰；金鑰只存在伺服器端）。
// AI 模式流程：前端把圖片（base64）送到 /api/ai/run，伺服器端再呼叫 NVIDIA API。
// 注意：AI 模式會把圖片傳到 NVIDIA 雲端運算，與本地模式「檔案不上傳」不同，
// 工具頁在 AI 模式時會明確提示這一點。

export interface AiRunResponse {
  ok: boolean;
  jobId?: string;
  kind?: "image" | "text";
  mime?: string;
  base64?: string;
  text?: string;
  name?: string;
  creditsCharged?: number;
  estimatedPoints?: number;
  balance?: number;
  error?: string;
}

export async function fileToBase64(file: File | Blob): Promise<{ base64: string; mime: string }> {
  const buf = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return { base64: btoa(binary), mime: file.type || "image/png" };
}

export function base64ToBlob(base64: string, mime: string): Blob {
  const clean = base64.replace(/^data:[^;]+;base64,/, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function runAiTool(args: {
  toolId: string;
  imageBase64?: string;
  imageMime?: string;
  prompt?: string;
  /** 工具選項（如風格預設 id、上色模式）；伺服器端白名單驗證後組提示詞 */
  option?: string;
  model?: string;
}): Promise<AiRunResponse> {
  const res = await fetch("/api/ai/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const data = (await res.json().catch(() => ({}))) as AiRunResponse;
  if (!res.ok) throw new Error(data.error ?? "AI 處理失敗");
  return data;
}
