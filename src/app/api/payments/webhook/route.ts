import { NextResponse } from "next/server";
import { createHmac } from "crypto";
import { db } from "@/db";
import { plans, notifications } from "@/db/schema";
import { eq } from "drizzle-orm";
import { assignPlan, assignPlanWithDays, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { getCreditPacksSettings } from "@/lib/feature-settings-server";
import { ANNUAL_DAYS } from "@/lib/billing";

// Stripe Webhook：以簽名驗證後才開通會員（不可僅依前端成功畫面）
// 三種結帳：月繳方案（訂閱 30 天）、年繳方案（billing_period=annual，訂閱 365 天）、
// 單次點數包（pack_id：直接儲值點數，點數永久有效）。
export async function POST(req: Request) {
  await ensureSeed();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook 未設定" }, { status: 503 });
  const raw = await req.text();
  const sig = req.headers.get("stripe-signature") ?? "";
  // Stripe 簽名格式：t=timestamp,v1=signature
  const parts = Object.fromEntries(sig.split(",").map((p) => { const [k, v] = p.split("="); return [k, v]; }));
  const expected = createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
  if (parts.v1 !== expected) return NextResponse.json({ error: "簽名驗證失敗" }, { status: 400 });
  const event = JSON.parse(raw) as { type: string; data?: { object?: { metadata?: Record<string, string>; payment_status?: string } } };
  if (event.type === "checkout.session.completed") {
    const meta = event.data?.object?.metadata ?? {};
    const userId = meta.user_id;
    if (!userId) return NextResponse.json({ received: true });

    // ---- 單次點數包：儲值點數（只認啟用中的點數包，金額以設定為準，不信任 metadata 的點數） ----
    if (meta.pack_id) {
      const settings = await getCreditPacksSettings();
      const pack = (settings.packs ?? []).find((p) => p.id === meta.pack_id && p.active);
      if (pack) {
        await grantCredits(userId, pack.points, `購買點數包 ${pack.points} 點`, "grant");
        await db.insert(notifications).values({ userId, type: "credits", title: "點數包購買成功", content: `已儲值 ${pack.points} 點（永久有效，永不歸零）。` });
      }
      return NextResponse.json({ received: true });
    }

    // ---- 方案：月繳 30 天，年繳 365 天 ----
    const planSlug = meta.plan_slug;
    if (planSlug) {
      const planRows = await db.select().from(plans).where(eq(plans.slug, planSlug)).limit(1);
      const plan = planRows[0];
      if (plan) {
        const annual = meta.billing_period === "annual";
        if (annual) {
          await assignPlanWithDays(userId, plan.id, ANNUAL_DAYS);
        } else {
          await assignPlan(userId, plan.id);
        }
        await grantCredits(userId, plan.monthlyCredits, annual ? `年繳訂閱開通 ${plan.name}` : `訂閱付款開通 ${plan.name}`, "grant");
        await db.insert(notifications).values({
          userId,
          type: "subscription",
          title: "訂閱成功",
          content: annual
            ? `已開通 ${plan.name}（年繳，有效期 365 天），贈送 ${plan.monthlyCredits} 點。`
            : `已開通 ${plan.name}，贈送 ${plan.monthlyCredits} 點。`,
        });
      }
    }
  }
  return NextResponse.json({ received: true });
}
