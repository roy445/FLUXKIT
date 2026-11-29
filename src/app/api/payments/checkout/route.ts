import { NextResponse } from "next/server";
import { db } from "@/db";
import { plans } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

// 正式金流：Stripe Checkout（需設定 STRIPE_SECRET_KEY 與各方案 Price ID）
// 未設定時回傳 503，僅支援管理員手動開通（不偽造付款成功）
export async function POST(req: Request) {
  await ensureSeed();
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "請先登入" }, { status: 401 }); }
  const { planSlug } = await req.json();
  const planRows = await db.select().from(plans).where(eq(plans.slug, String(planSlug ?? "professional"))).limit(1);
  const plan = planRows[0];
  if (!plan) return NextResponse.json({ error: "未知方案" }, { status: 400 });
  if (plan.price <= 0) return NextResponse.json({ error: "免費方案無需付款" }, { status: 400 });
  const secret = process.env.STRIPE_SECRET_KEY;
  const priceId = plan.slug === "ultimate"
    ? process.env.STRIPE_PRICE_ULTIMATE
    : process.env.STRIPE_PRICE_PROFESSIONAL;
  if (!secret || !priceId) {
    const required = plan.slug === "ultimate" ? "STRIPE_PRICE_ULTIMATE" : "STRIPE_PRICE_PROFESSIONAL";
    return NextResponse.json({ error: `正式金流尚未設定（STRIPE_SECRET_KEY / ${required}）。請管理員在 Render Environment Variables 完成設定。`, manual: true }, { status: 503 });
  }
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const body = new URLSearchParams({
    "mode": "payment",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    "success_url": `${siteUrl}/dashboard/subscription?paid=1`,
    "cancel_url": `${siteUrl}/pricing?cancelled=1`,
    "metadata[user_id]": user.id,
    "metadata[plan_slug]": plan.slug,
  });
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const data = await res.json();
  if (!res.ok) return NextResponse.json({ error: "Stripe 建立 Session 失敗：" + (data?.error?.message ?? res.status) }, { status: 502 });
  return NextResponse.json({ url: data.url });
}
