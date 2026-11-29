import { NextResponse } from "next/server";
import { db } from "@/db";
import { announcements } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  const rows = await db.select().from(announcements).where(eq(announcements.isPublished, true)).orderBy(desc(announcements.createdAt)).limit(5);
  return NextResponse.json({ announcements: rows });
}
