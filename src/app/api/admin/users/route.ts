import { NextResponse } from "next/server";
import { db } from "@/db";
import { users, creditWallets, notifications, plans } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { requireAdmin, audit, assignPlan, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select({ id: users.id, email: users.email, name: users.name, role: users.role, status: users.status, planId: users.planId, createdAt: users.createdAt, balance: creditWallets.balance }).from(users).leftJoin(creditWallets, eq(users.id, creditWallets.userId)).orderBy(desc(users.createdAt)).limit(200);
  const planRows = await db.select().from(plans);
  return NextResponse.json({ users: rows, plans: planRows });
}
export async function PATCH(req: Request) {
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const { userId, status, planId, creditAdjust, note } = await req.json();
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!rows.length) return NextResponse.json({ error: "查無使用者" }, { status: 404 });
  const target = rows[0];
  const messages: string[] = [];
  if (status) { await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, userId)); await audit(admin.id, "set_status", "user", userId, `status=${status}`); }
  if (planId) {
    const selectedPlan = (await db.select({ id: plans.id, name: plans.name, slug: plans.slug }).from(plans).where(eq(plans.id, String(planId))).limit(1))[0];
    if (!selectedPlan) return NextResponse.json({ error: "查無此會員方案" }, { status: 400 });
    await assignPlan(userId, selectedPlan.id);
    await db.insert(notifications).values({ userId, type: "membership", title: `🎉 恭喜 ${target.name}！`, content: `管理員已贈送您 ${selectedPlan.name} 會員方案，立即前往會員中心享用專屬功能。` });
    messages.push(`已贈送 ${selectedPlan.name} 會員給 ${target.email}`);
    await audit(admin.id, "gift_membership", "user", userId, `plan=${selectedPlan.slug}`);
  }
  if (creditAdjust !== undefined && Number(creditAdjust) !== 0) {
    const amount = Number(creditAdjust);
    if (!Number.isInteger(amount) || Math.abs(amount) > 100000) return NextResponse.json({ error: "點數調整需為整數，且不可超過 100,000 點" }, { status: 400 });
    const balance = await grantCredits(userId, amount, note ?? "管理員手動調整", amount > 0 ? "grant" : "adjust");
    const title = amount > 0 ? `🎉 恭喜 ${target.name}，點數已到帳！` : "點數帳戶異動通知";
    const content = amount > 0 ? `管理員送給您 ${amount} 點，已立即加入帳戶；目前餘額為 ${balance} 點。` : `管理員調整您的點數 ${amount} 點，目前餘額為 ${balance} 點。`;
    await db.insert(notifications).values({ userId, type: "reward", title, content });
    messages.push(amount > 0 ? `已贈送 ${amount} 點給 ${target.email}` : `已調整 ${target.email} 點數 ${amount} 點`);
    await audit(admin.id, "gift_credits", "user", userId, `amount=${amount} note=${note ?? ""}`);
  }
  if (status) messages.push(`已更新 ${target.email} 帳號狀態`);
  return NextResponse.json({ ok: true, message: messages.join("；") || "已完成操作" });
}
