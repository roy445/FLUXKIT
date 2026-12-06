import { NextResponse } from "next/server";
import { db } from "@/db";
import { plans } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { getAnnualBillingSettings, getCreditPacksSettings } from "@/lib/feature-settings-server";
import { validateCheckoutInput, resolveAnnualPriceId, activeCreditPacks } from "@/lib/billing";

// 正式金流：Stripe Checkout（需設定 STRIPE_SECRET_KEY 與各方案 Price ID）
// 未設定時回傳 503，僅支援管理員手動開通（不偽造付款成功）
// 支援三種結帳：月繳方案、年繳方案（billingPeriod: "annual"）、
// 單次點數包（packId）。年繳與點數包的 Price ID 由後台功能設定填寫，
// 未設定時回傳 503 誠實錯誤。
export async function POST(req: Request) {
  await ensureSeed();
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "請先登入" }, { status: 401 }); }
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "請求內容格式錯誤" }, { status: 400 }); }
  const validated = validateCheckoutInput(body);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  const input = validated.input;

  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) {
    return NextResponse.json({ error: "正式金流尚未設定（STRIPE_SECRET_KEY）。請管理員在 Render Environment Variables 完成設定。", manual: true }, { status: 503 });
  }
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  // ---- 單次點數包：一次付款、儲值固定點數（點數永久有效） ----
  if (input.kind === "pack") {
    const settings = await getCreditPacksSettings();
    if (!settings.enabled) {
      return NextResponse.json({ error: "點數包目前尚未開放購買" }, { status: 400 });
    }
    const pack = activeCreditPacks(settings.packs).find((p) => p.id === input.packId);
    if (!pack) return NextResponse.json({ error: "未知的點數包" }, { status: 400 });
    const priceId = (pack.stripePriceId ?? "").trim();
    if (!priceId) {
      return NextResponse.json({ error: `點數包尚未設定付款（${pack.points} 點／NT$ ${pack.priceTwd} 的 Stripe Price ID 未設定）。請管理員在後台功能設定完成設定。`, manual: true }, { status: 503 });
    }
    const res = await createCheckoutSession(secret, {
      priceId,
      siteUrl,
      successUrl: `${siteUrl}/dashboard?pack=1`,
      cancelUrl: `${siteUrl}/pricing?cancelled=1`,
      metadata: {
        user_id: user.id,
        pack_id: pack.id,
        pack_points: String(pack.points),
      },
    });
    if (!res.ok) return res.error;
    return NextResponse.json({ url: res.url });
  }

  // ---- 方案：月繳或年繳 ----
  const { planSlug, billingPeriod } = input;
  const planRows = await db.select().from(plans).where(eq(plans.slug, planSlug)).limit(1);
  const plan = planRows[0];
  if (!plan) return NextResponse.json({ error: "未知方案" }, { status: 400 });
  if (plan.price <= 0) return NextResponse.json({ error: "免費方案無需付款" }, { status: 400 });

  let priceId: string;
  let missingName: string;
  if (billingPeriod === "annual") {
    const annual = await getAnnualBillingSettings();
    if (!annual.enabled) {
      return NextResponse.json({ error: "年繳方案目前尚未開放" }, { status: 400 });
    }
    priceId = resolveAnnualPriceId(annual.priceIds, plan.slug, process.env);
    missingName = plan.slug === "ultimate"
      ? "STRIPE_PRICE_ULTIMATE_ANNUAL（或後台年繳設定）"
      : "STRIPE_PRICE_PROFESSIONAL_ANNUAL（或後台年繳設定）";
  } else {
    priceId = plan.slug === "ultimate"
      ? (process.env.STRIPE_PRICE_ULTIMATE ?? "")
      : (process.env.STRIPE_PRICE_PROFESSIONAL ?? "");
    missingName = plan.slug === "ultimate" ? "STRIPE_PRICE_ULTIMATE" : "STRIPE_PRICE_PROFESSIONAL";
  }
  if (!priceId) {
    return NextResponse.json({ error: `正式金流尚未設定（STRIPE_SECRET_KEY / ${missingName}）。請管理員在 Render Environment Variables 完成設定。`, manual: true }, { status: 503 });
  }
  const metadata: Record<string, string> = { user_id: user.id, plan_slug: plan.slug };
  if (billingPeriod === "annual") metadata.billing_period = "annual";
  const res = await createCheckoutSession(secret, {
    priceId,
    siteUrl,
    successUrl: `${siteUrl}/dashboard/subscription?paid=1`,
    cancelUrl: `${siteUrl}/pricing?cancelled=1`,
    metadata,
  });
  if (!res.ok) return res.error;
  return NextResponse.json({ url: res.url });
}

async function createCheckoutSession(
  secret: string,
  opts: {
    priceId: string;
    siteUrl: string;
    successUrl: string;
    cancelUrl: string;
    metadata: Record<string, string>;
  }
): Promise<{ ok: true; url: string } | { ok: false; error: ReturnType<typeof NextResponse.json> }> {
  const params = new URLSearchParams({
    mode: "payment",
    "line_items[0][price]": opts.priceId,
    "line_items[0][quantity]": "1",
    success_url: opts.successUrl,
    cancel_url: opts.cancelUrl,
  });
  for (const [k, v] of Object.entries(opts.metadata)) params.set(`metadata[${k}]`, v);
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  const data = await res.json();
  if (!res.ok) {
    return {
      ok: false,
      error: NextResponse.json(
        { error: "Stripe 建立 Session 失敗：" + (data?.error?.message ?? res.status) },
        { status: 502 }
      ),
    };
  }
  return { ok: true, url: data.url };
}
