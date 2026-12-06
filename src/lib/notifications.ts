// 通知 API 的請求解析（純函式、不用資料庫，方便測試）。
// PATCH /api/notifications 只接受兩種請求：{ id } 標一則已讀、
// { markAll: true } 全部標為已讀；其他內容一律 400。
export type MarkReadBody = { id?: string; markAll?: boolean };

export function parseMarkReadBody(
  body: unknown,
): { ok: true; value: MarkReadBody } | { ok: false; error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "請求內容格式錯誤" };
  }
  const { id, markAll } = body as Record<string, unknown>;
  if (markAll === true) return { ok: true, value: { markAll: true } };
  if (typeof id === "string" && id.length > 0) return { ok: true, value: { id } };
  return { ok: false, error: "請提供通知 id 或 markAll" };
}
