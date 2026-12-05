import { NextResponse } from "next/server";
import { db } from "@/db";
import { announcements } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { ensureSeed } from "@/lib/seed";
import { getScheduledAnnouncements } from "@/lib/schedules-server";

export async function GET() {
  await ensureSeed();
  const rows = await db.select().from(announcements).where(eq(announcements.isPublished, true)).orderBy(desc(announcements.createdAt)).limit(5);
  // 排程上架的公告：就算 isPublished 是關的，在窗口內也顯示；
  // 時間過了自動下架。去重（同一則公告不重複出現）。
  const scheduled = await getScheduledAnnouncements();
  const seen = new Set(rows.map((r) => r.id));
  const merged = [...rows];
  for (const a of scheduled) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    merged.push({ ...a, isPublished: true });
  }
  merged.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return NextResponse.json({ announcements: merged.slice(0, 5) });
}
