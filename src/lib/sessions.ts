// Session 管理共用邏輯：強制登出全部帳號。
// sessions 表是 DB 備份的登入狀態（7 天到期、httpOnly cookie）；
// 單一登出是刪自己的 token hash（見 auth.ts destroySession），
// 這裡是刪掉全部列——任何舊 cookie 都對不上，下次進站就要重新登入。
import { sessions } from "@/db/schema";
import type { db as Database } from "@/db";

/** 刪除 sessions 表全部列，回傳撤銷的 session 數。 */
export async function revokeAllSessions(database: typeof Database): Promise<number> {
  const result = await database.delete(sessions);
  return result.rowCount ?? 0;
}
