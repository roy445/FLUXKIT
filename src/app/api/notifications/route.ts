import { NextResponse } from "next/server";
import { db } from "@/db";
import { announcements, notifications } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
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
  const { id, markAll } = await req.json();
  if (markAll) await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, user.id));
  else if (id) await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
  return NextResponse.json({ ok: true });
}
