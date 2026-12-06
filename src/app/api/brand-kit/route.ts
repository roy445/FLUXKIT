import { NextResponse } from "next/server";
import { db } from "@/db";
import { brandKits } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { getBrandKitSettings } from "@/lib/feature-settings-server";
import { validateBrandKitInput, normalizeBrandKitInput } from "@/lib/personalization";

export async function GET() {
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
  const settings = await getBrandKitSettings();
  if (!settings.enabled) {
    return NextResponse.json({ enabled: false, kit: null });
  }
  const rows = await db.select().from(brandKits).where(eq(brandKits.userId, user.id)).limit(1);
  const kit = rows[0] ?? null;
  return NextResponse.json({
    enabled: true,
    kit: kit
      ? {
          logoUrl: kit.logoUrl,
          watermarkText: kit.watermarkText,
          watermarkPosition: kit.watermarkPosition,
          watermarkOpacity: kit.watermarkOpacity,
        }
      : null,
  });
}

export async function PUT(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
  const settings = await getBrandKitSettings();
  if (!settings.enabled) {
    return NextResponse.json({ error: "品牌工具箱目前未開放" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const error = validateBrandKitInput(body);
  if (error) return NextResponse.json({ error }, { status: 400 });
  const kit = normalizeBrandKitInput(body);
  const existing = await db.select().from(brandKits).where(eq(brandKits.userId, user.id)).limit(1);
  if (existing.length > 0) {
    await db
      .update(brandKits)
      .set({ ...kit, updatedAt: new Date() })
      .where(eq(brandKits.userId, user.id));
  } else {
    await db.insert(brandKits).values({ userId: user.id, ...kit });
  }
  return NextResponse.json({ kit });
}
