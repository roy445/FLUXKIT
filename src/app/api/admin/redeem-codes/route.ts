import { NextResponse } from "next/server";
import { db } from "@/db";
import { redeemCodes, userRedemptions, users } from "@/db/schema";
import { desc, eq, sql } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const codes = await db
    .select()
    .from(redeemCodes)
    .orderBy(desc(redeemCodes.createdAt));

  const totalRedeemed = await db
    .select({ total: sql<number>`count(*)::int`, sumCredits: sql<number>`coalesce(sum(credits),0)::int` })
    .from(userRedemptions);

  return NextResponse.json({
    codes,
    stats: {
      totalRedeemedCount: totalRedeemed[0]?.total ?? 0,
      totalCreditsGranted: totalRedeemed[0]?.sumCredits ?? 0,
    },
  });
}

export async function POST(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const { code, credits, maxUses, description, expiresAt } = await req.json();
  if (!code || !credits) {
    return NextResponse.json({ error: "請填寫兌換代碼與贈送點數" }, { status: 400 });
  }

  const cleanCode = String(code).trim().toUpperCase();

  const [created] = await db
    .insert(redeemCodes)
    .values({
      code: cleanCode,
      credits: Number(credits) || 50,
      maxUses: Number(maxUses) || 0,
      description: description ?? "",
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      isActive: true,
    })
    .returning();

  await audit(
    admin.id,
    "create_redeem_code",
    "redeem_code",
    created.id,
    `建立代碼【${cleanCode}】，點數 ${credits}，上限 ${maxUses || "無限制"}`
  );

  return NextResponse.json({ ok: true, code: created });
}

export async function PATCH(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const { id, isActive, credits, maxUses, description } = await req.json();
  if (!id) return NextResponse.json({ error: "缺少 ID" }, { status: 400 });

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (isActive !== undefined) patch.isActive = Boolean(isActive);
  if (credits !== undefined) patch.credits = Number(credits);
  if (maxUses !== undefined) patch.maxUses = Number(maxUses);
  if (description !== undefined) patch.description = description;

  await db.update(redeemCodes).set(patch).where(eq(redeemCodes.id, id));
  await audit(admin.id, "update_redeem_code", "redeem_code", id, JSON.stringify(patch));

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "缺少 ID" }, { status: 400 });

  await db.delete(redeemCodes).where(eq(redeemCodes.id, id));
  await audit(admin.id, "delete_redeem_code", "redeem_code", id, "刪除兌換代碼");

  return NextResponse.json({ ok: true });
}
