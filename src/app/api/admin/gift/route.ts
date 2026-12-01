import { NextResponse } from "next/server";
import { db } from "@/db";
import { giftClaims, systemSettings, users } from "@/db/schema";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { audit, requireAdmin } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { getGiftConfig } from "@/lib/gift-server";
import { GIFT_SETTING_KEY, type GiftConfig } from "@/lib/gift";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/admin/gift — 後台設定＋詳細中獎名單。
 * 查詢參數：choice=全部|fixed|chance、q=搜尋姓名或 Email、limit（預設 200，上限 1000）。
 */
export async function GET(req: Request) {
  await ensureSeed();
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  const config = await getGiftConfig();
  const url = new URL(req.url);
  const choice = url.searchParams.get("choice") ?? "全部";
  const q = (url.searchParams.get("q") ?? "").trim();
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 200) || 200, 1), 1000);

  try {
    const conditions = [];
    if (choice === "fixed" || choice === "chance") conditions.push(eq(giftClaims.choice, choice));
    if (q) conditions.push(or(ilike(users.name, `%${q}%`), ilike(users.email, `%${q}%`)));
    const rows = await db
      .select({
        id: giftClaims.id,
        userName: users.name,
        userEmail: users.email,
        choice: giftClaims.choice,
        rewardLabel: giftClaims.rewardLabel,
        pointsAwarded: giftClaims.pointsAwarded,
        planSlug: giftClaims.planSlug,
        planDays: giftClaims.planDays,
        createdAt: giftClaims.createdAt,
      })
      .from(giftClaims)
      .innerJoin(users, eq(giftClaims.userId, users.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(giftClaims.createdAt))
      .limit(limit);
    const totalRows = await db.select({ n: sql<number>`count(*)::int` }).from(giftClaims);
    const fixedRows = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(giftClaims)
      .where(eq(giftClaims.choice, "fixed"));
    const chanceRows = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(giftClaims)
      .where(eq(giftClaims.choice, "chance"));
    return NextResponse.json({
      config,
      claims: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      stats: { total: totalRows[0]?.n ?? 0, fixed: fixedRows[0]?.n ?? 0, chance: chanceRows[0]?.n ?? 0 },
    });
  } catch (e) {
    // gift_claims 表尚未建立（舊資料庫未跑 db:push）：回設定＋空名單，不讓後台壞掉
    console.error("[admin/gift] claims 查詢失敗", e);
    return NextResponse.json({ config, claims: [], stats: { total: 0, fixed: 0, chance: 0 }, tableMissing: true });
  }
}

/** POST /api/admin/gift — 儲存兩段話與發送開關（發送 = isActive true，立即對使用者開放） */
export async function POST(req: Request) {
  await ensureSeed();
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  let body: Partial<GiftConfig>;
  try {
    body = (await req.json()) as Partial<GiftConfig>;
  } catch {
    return NextResponse.json({ error: "請求格式錯誤" }, { status: 400 });
  }
  const message1 = typeof body.message1 === "string" ? body.message1.trim() : "";
  const message2 = typeof body.message2 === "string" ? body.message2.trim() : "";
  if (!message1 || !message2) {
    return NextResponse.json({ error: "兩段話都要填寫" }, { status: 400 });
  }
  if (message1.length > 200 || message2.length > 200) {
    return NextResponse.json({ error: "每段話最多 200 字" }, { status: 400 });
  }
  const config: GiftConfig = {
    message1,
    message2,
    isActive: body.isActive === true,
  };
  await db
    .insert(systemSettings)
    .values({ key: GIFT_SETTING_KEY, value: config })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: config, updatedAt: new Date() },
    });
  await audit(
    admin.id,
    config.isActive ? "send_christmas_gift" : "update_christmas_gift",
    "system",
    "christmas-gift",
    config.isActive
      ? `發送聖誕禮物給大家（兩段話已更新）`
      : `更新聖誕禮物內容（未發送）`,
  );
  return NextResponse.json({ ok: true, config, message: config.isActive ? "聖誕禮物已發送，大家可以開始領取了！" : "已儲存，尚未發送。" });
}
