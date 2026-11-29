import { NextResponse } from "next/server";
import { db } from "@/db";
import { userPresets } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { requireUser } from "@/lib/auth";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
  const { id } = await ctx.params;
  await db.delete(userPresets).where(and(eq(userPresets.id, id), eq(userPresets.userId, user.id)));
  return NextResponse.json({ ok: true });
}
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
  const { id } = await ctx.params;
  const { name, params, isDefault } = await req.json();
  const rows = await db.select().from(userPresets).where(and(eq(userPresets.id, id), eq(userPresets.userId, user.id))).limit(1);
  if (!rows.length) return NextResponse.json({ error: "查無預設" }, { status: 404 });
  await db.update(userPresets).set({ ...(name ? { name } : {}), ...(params ? { params } : {}), ...(isDefault !== undefined ? { isDefault } : {}), updatedAt: new Date() }).where(eq(userPresets.id, id));
  return NextResponse.json({ ok: true });
}
