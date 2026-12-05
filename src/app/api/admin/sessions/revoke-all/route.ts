import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { revokeAllSessions } from "@/lib/sessions";

/**
 * 強制登出全部帳號（管理員手動操作，沒有自動／定時撤銷）。
 * 刪掉 sessions 表全部列：任何舊 cookie 都對不上，下次進站都要
 * 重新輸入帳密登入——包含按下按鈕的管理員自己。
 * 非管理員一律 403。
 */
export async function POST() {
  await ensureSeed();
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  const revoked = await revokeAllSessions(db);
  await audit(
    admin.id,
    "revoke_all_sessions",
    "system",
    "sessions",
    `強制登出全部帳號，撤銷 ${revoked} 個 session`,
  );
  return NextResponse.json({ ok: true, revoked });
}
