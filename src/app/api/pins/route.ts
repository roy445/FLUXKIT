import { NextResponse } from "next/server";
import { db } from "@/db";
import { pinnedTools } from "@/db/schema";
import { eq, and, count } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { getPinnedToolsSettings } from "@/lib/feature-settings-server";
import { getTool } from "@/lib/tools";
import { canPin, pinLimitMessage } from "@/lib/personalization";

export async function GET() {
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
  const settings = await getPinnedToolsSettings();
  if (!settings.enabled) {
    return NextResponse.json({ enabled: false, maxPins: settings.maxPins, pins: [] });
  }
  const rows = await db
    .select()
    .from(pinnedTools)
    .where(eq(pinnedTools.userId, user.id))
    .orderBy(pinnedTools.pinnedAt);
  const pins = rows
    .map((r) => r.toolId)
    .filter((id) => {
      const t = getTool(id);
      return !!t && !t.comingSoon;
    });
  return NextResponse.json({ enabled: true, maxPins: settings.maxPins, pins });
}

export async function POST(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
  const settings = await getPinnedToolsSettings();
  if (!settings.enabled) {
    return NextResponse.json({ error: "收藏功能目前未開放" }, { status: 403 });
  }
  const { toolId } = await req.json().catch(() => ({}));
  const tool = typeof toolId === "string" ? getTool(toolId) : undefined;
  if (!tool || tool.comingSoon) {
    return NextResponse.json({ error: "找不到這個工具" }, { status: 400 });
  }
  const existing = await db
    .select()
    .from(pinnedTools)
    .where(and(eq(pinnedTools.userId, user.id), eq(pinnedTools.toolId, toolId)))
    .limit(1);
  if (existing.length > 0) {
    return NextResponse.json({ pinned: true, alreadyPinned: true });
  }
  const [{ value: pinnedCount }] = await db
    .select({ value: count() })
    .from(pinnedTools)
    .where(eq(pinnedTools.userId, user.id));
  if (!canPin(pinnedCount, settings.maxPins)) {
    return NextResponse.json({ error: pinLimitMessage(settings.maxPins) }, { status: 400 });
  }
  await db.insert(pinnedTools).values({ userId: user.id, toolId });
  return NextResponse.json({ pinned: true });
}

export async function DELETE(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
  const { toolId } = await req.json().catch(() => ({}));
  if (typeof toolId !== "string" || !toolId) {
    return NextResponse.json({ error: "請指定要取消收藏的工具" }, { status: 400 });
  }
  await db
    .delete(pinnedTools)
    .where(and(eq(pinnedTools.userId, user.id), eq(pinnedTools.toolId, toolId)));
  return NextResponse.json({ pinned: false });
}
