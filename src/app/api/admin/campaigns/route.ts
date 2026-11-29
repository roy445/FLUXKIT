import { NextResponse } from "next/server";
import { db } from "@/db";
import { campaigns, users, creditWallets, creditTransactions, notifications } from "@/db/schema";
import { desc, eq, sql } from "drizzle-orm";
import { requireAdmin, audit, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const rows = await db.select().from(campaigns).orderBy(desc(campaigns.createdAt));
  const totalUsersCount = await db.select({ count: sql<number>`count(*)::int` }).from(users);

  return NextResponse.json({
    campaigns: rows,
    totalUsers: totalUsersCount[0]?.count ?? 0,
  });
}

export async function POST(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const body = await req.json();
  const { action } = body;

  // 1. 全站批量贈送點數
  if (action === "grant_all") {
    const amount = Number(body.amount ?? 0);
    const note = String(body.note ?? "全站營運活動贈送點數");
    const notifyTitle = String(body.notifyTitle ?? "🎁 系統贈送點數到帳通知");
    const notifyContent = String(body.notifyContent ?? `恭喜！系統已向您的帳戶發放 ${amount} 點活動獎勵！`);

    if (amount <= 0 || amount > 10000) {
      return NextResponse.json({ error: "發放點數需介於 1 ~ 10,000 點之間" }, { status: 400 });
    }

    const allUsers = await db.select({ id: users.id, email: users.email }).from(users);
    let successCount = 0;

    for (const u of allUsers) {
      try {
        await grantCredits(u.id, amount, note, "grant");
        await db.insert(notifications).values({
          userId: u.id,
          type: "system",
          title: notifyTitle,
          content: notifyContent,
        });
        successCount++;
      } catch (err) {
        console.error("Failed grant for user:", u.id, err);
      }
    }

    await audit(admin.id, "grant_all_credits", "system", "all_users", `向 ${successCount} 位會員每人發放 ${amount} 點（備註：${note}）`);

    return NextResponse.json({
      ok: true,
      message: `已成功向 ${successCount} 位註冊會員每人發放 ${amount} 點！`,
      count: successCount,
    });
  }

  // 2. 建立新活動
  const { slug, title, description, type, discountPercent, bonusCredits, bannerMessage, isActive } = body;
  if (!slug || !title) {
    return NextResponse.json({ error: "請填寫活動識別代碼 (slug) 與標題" }, { status: 400 });
  }

  const [c] = await db
    .insert(campaigns)
    .values({
      slug: String(slug).toLowerCase().trim(),
      title,
      description: description ?? "",
      type: type ?? "custom",
      discountPercent: Number(discountPercent) || 0,
      bonusCredits: Number(bonusCredits) || 0,
      bannerMessage: bannerMessage || null,
      isActive: Boolean(isActive),
    })
    .returning();

  await audit(admin.id, "create_campaign", "campaign", c.id, `建立活動 ${title} (${slug})`);

  return NextResponse.json({ campaign: c });
}

export async function PATCH(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const { id, isActive, discountPercent, title, description, bannerMessage, type } = await req.json();
  if (!id) return NextResponse.json({ error: "請提供活動 ID" }, { status: 400 });

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (isActive !== undefined) patch.isActive = Boolean(isActive);
  if (discountPercent !== undefined) patch.discountPercent = Number(discountPercent);
  if (title !== undefined) patch.title = title;
  if (description !== undefined) patch.description = description;
  if (bannerMessage !== undefined) patch.bannerMessage = bannerMessage;
  if (type !== undefined) patch.type = type;

  await db.update(campaigns).set(patch).where(eq(campaigns.id, id));
  await audit(admin.id, "update_campaign", "campaign", id, JSON.stringify(patch));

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
  if (!id) return NextResponse.json({ error: "請提供 ID" }, { status: 400 });

  await db.delete(campaigns).where(eq(campaigns.id, id));
  await audit(admin.id, "delete_campaign", "campaign", id, "刪除活動");

  return NextResponse.json({ ok: true });
}
