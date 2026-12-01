import { NextResponse } from "next/server";
import { db } from "@/db";
import { redeemCodes, systemSettings, userRedemptions, users } from "@/db/schema";
import { desc, eq, sql } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { FEATURED_REDEEM_CODE_SETTING_KEY } from "@/lib/redeem";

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

  const featuredRows = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, FEATURED_REDEEM_CODE_SETTING_KEY))
    .limit(1);
  const featuredCodeId = typeof featuredRows[0]?.value === "string" ? featuredRows[0].value : null;

  return NextResponse.json({
    codes,
    featuredCodeId,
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

  const { id, isActive, credits, maxUses, description, featured } = await req.json();
  if (!id) return NextResponse.json({ error: "缺少 ID" }, { status: 400 });

  // 設為 / 取消「橫幅限時代碼」：全站同時只有一個（存在 systemSettings，
  // 不動 redeem_codes 表結構）。設為顯示時先確認代碼存在。
  if (featured !== undefined) {
    const rows = await db.select().from(redeemCodes).where(eq(redeemCodes.id, id)).limit(1);
    if (!rows.length) return NextResponse.json({ error: "找不到此兌換代碼" }, { status: 404 });
    if (featured === true) {
      await db
        .insert(systemSettings)
        .values({ key: FEATURED_REDEEM_CODE_SETTING_KEY, value: id })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: { value: id, updatedAt: new Date() },
        });
      await audit(admin.id, "feature_redeem_code", "redeem_code", id, `設代碼【${rows[0].code}】為橫幅限時代碼`);
      return NextResponse.json({ ok: true, featuredCodeId: id });
    }
    const current = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, FEATURED_REDEEM_CODE_SETTING_KEY))
      .limit(1);
    if (current[0]?.value === id) {
      await db.delete(systemSettings).where(eq(systemSettings.key, FEATURED_REDEEM_CODE_SETTING_KEY));
    }
    await audit(admin.id, "unfeature_redeem_code", "redeem_code", id, `取消代碼【${rows[0].code}】的橫幅限時代碼顯示`);
    return NextResponse.json({ ok: true, featuredCodeId: null });
  }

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
