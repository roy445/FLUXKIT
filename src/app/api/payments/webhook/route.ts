import { NextResponse } from "next/server";
import { createHmac } from "crypto";
import { db } from "@/db";
import { plans, notifications } from "@/db/schema";
import { eq } from "drizzle-orm";
import { assignPlan, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

// Stripe Webhook：以簽名驗證後才開通會員（不可僅依前端成功畫面）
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
    const userId = meta.user_id, planSlug = meta.plan_slug;
    if (userId && planSlug) {
      const planRows = await db.select().from(plans).where(eq(plans.slug, planSlug)).limit(1);
      const plan = planRows[0];
      if (plan) {
        await assignPlan(userId, plan.id);
        await grantCredits(userId, plan.monthlyCredits, `訂閱付款開通 ${plan.name}`, "grant");
        await db.insert(notifications).values({ userId, type: "subscription", title: "訂閱成功", content: `已開通 ${plan.name}，贈送 ${plan.monthlyCredits} 點。` });
      }
    }
  }
  return NextResponse.json({ received: true });
}
