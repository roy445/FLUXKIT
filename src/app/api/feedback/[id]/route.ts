import { NextResponse } from "next/server";
import { db } from "@/db";
import { feedbackTickets } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未登入" }, { status: 401 });
  const { id } = await ctx.params;
  const { isPublic } = await req.json();
  const rows = await db.select().from(feedbackTickets).where(eq(feedbackTickets.id, id)).limit(1);
  if (!rows.length || rows[0].userId !== user.id) return NextResponse.json({ error: "查無回饋" }, { status: 404 });
  await db.update(feedbackTickets).set({ isPublic: Boolean(isPublic), updatedAt: new Date() }).where(eq(feedbackTickets.id, id));
  return NextResponse.json({ ok: true });
}
