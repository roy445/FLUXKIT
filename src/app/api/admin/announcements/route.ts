import { NextResponse } from "next/server";
import { db } from "@/db";
import { announcements } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
  return NextResponse.json({ announcements: rows });
}
export async function POST(req: Request) {
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const { title, content, isPublished } = await req.json();
  if (!title || !content) return NextResponse.json({ error: "請填寫標題與內容" }, { status: 400 });
  const [a] = await db.insert(announcements).values({ title, content, isPublished: Boolean(isPublished) }).returning();
  await audit(admin.id, "create_announcement", "announcement", a.id, title);
  return NextResponse.json({ announcement: a });
}
export async function PATCH(req: Request) {
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const { id, isPublished } = await req.json();
  await db.update(announcements).set({ isPublished: Boolean(isPublished) }).where(eq(announcements.id, id));
  await audit(admin.id, "toggle_announcement", "announcement", id, `published=${isPublished}`);
  return NextResponse.json({ ok: true });
}
