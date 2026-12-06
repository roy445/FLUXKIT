import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { claimOnboardingBonus, evaluateOnboarding } from "@/lib/onboarding";

/** 新手導覽進度：GET 回傳每一步是否完成（伺服器端現場驗算）。 */
export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const progress = await evaluateOnboarding(user.id);
    return NextResponse.json(progress);
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
}

/**
 * POST { action: "claim" }：領取完成導覽獎勵（bonusPoints > 0 時才有，每人一次）。
 * POST { action: "mark", step }：重新驗算某一步（伺服器端以實際紀錄為準，
 * 客戶端只說「幫我檢查這一步」，能不能打勾由伺服器決定）。
 */
export async function POST(req: Request) {
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  if (body.action === "claim") {
    const result = await claimOnboardingBonus(user.id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ ok: true, points: result.points, balance: result.balance });
  }
  if (body.action === "mark") {
    const step = String(body.step ?? "");
    const progress = await evaluateOnboarding(user.id);
    const found = progress.steps.find((s) => s.id === step);
    if (!found) return NextResponse.json({ error: "未知的導覽步驟" }, { status: 400 });
    if (!found.done) return NextResponse.json({ error: "這個步驟還沒完成", progress }, { status: 400 });
    return NextResponse.json({ ok: true, progress });
  }
  return NextResponse.json({ error: "未知的操作" }, { status: 400 });
}
