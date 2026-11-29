import { NextResponse } from "next/server";
import { db } from "@/db";
import { userPresets } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const presets = await db.select().from(userPresets).where(eq(userPresets.userId, user.id)).orderBy(desc(userPresets.updatedAt));
    return NextResponse.json({ presets });
  } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
}
export async function POST(req: Request) {
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
  const { name, toolId, category, params } = await req.json();
  if (!name || !toolId) return NextResponse.json({ error: "請提供名稱與工具" }, { status: 400 });
  const [preset] = await db.insert(userPresets).values({ userId: user.id, name, toolId, category: category ?? "image", params: params ?? {} }).returning();
  return NextResponse.json({ preset });
}
