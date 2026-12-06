import { NextResponse } from "next/server";
import { db } from "@/db";
import { announcements, notifications } from "@/db/schema";
import { eq, desc, and } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { parseMarkReadBody } from "@/lib/notifications";
export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const rows = await db.select().from(notifications).where(eq(notifications.userId, user.id)).orderBy(desc(notifications.createdAt)).limit(50);
    const publicAnnouncements = await db.select().from(announcements).where(eq(announcements.isPublished, true)).orderBy(desc(announcements.createdAt)).limit(20);
    return NextResponse.json({ notifications: rows, announcements: publicAnnouncements });
  } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
}
export async function PATCH(req: Request) {
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "請求內容格式錯誤" }, { status: 400 }); }
  const parsed = parseMarkReadBody(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // 單則標已讀必須同時符合 id 與自己的 userId：否則任何登入者都能
  // 把別人的通知標為已讀（舊寫法只比對 id）。不存在／別人的 id 只會
  // 更新 0 筆，不洩漏該通知是否存在。
  if (parsed.value.markAll) await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, user.id));
  else if (parsed.value.id) await db.update(notifications).set({ isRead: true }).where(and(eq(notifications.id, parsed.value.id), eq(notifications.userId, user.id)));
  return NextResponse.json({ ok: true });
}
