import { NextResponse } from "next/server";
import { db } from "@/db";
import { redeemCodes, userRedemptions, notifications } from "@/db/schema";
import { eq, and, desc, sql } from "drizzle-orm";
import { requireUser, grantCredits } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { isRedeemCodeInWindow } from "@/lib/schedules-server";

export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const history = await db
      .select({
        id: userRedemptions.id,
        code: userRedemptions.code,
        credits: userRedemptions.credits,
        redeemedAt: userRedemptions.redeemedAt,
      })
      .from(userRedemptions)
      .where(eq(userRedemptions.userId, user.id))
      .orderBy(desc(userRedemptions.redeemedAt))
      .limit(50);

    return NextResponse.json({ history });
  } catch {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }
}

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法請求" }, { status: 403 });
  }

  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入會員帳號後再進行兌換" }, { status: 401 });
  }

  const { code } = await req.json();
  if (!code || typeof code !== "string" || !code.trim()) {
    return NextResponse.json({ error: "請輸入兌換代碼" }, { status: 400 });
  }

  const cleanCode = code.trim().toUpperCase();

  // 1. 查找該代碼
  const codeRows = await db
    .select()
    .from(redeemCodes)
    .where(eq(redeemCodes.code, cleanCode))
    .limit(1);

  if (!codeRows.length) {
    return NextResponse.json({ error: `無效的兌換代碼【${cleanCode}】，請確認拼寫` }, { status: 404 });
  }

  const targetCode = codeRows[0];

  // 2. 檢查啟用狀態
  if (!targetCode.isActive) {
    return NextResponse.json({ error: "此兌換代碼目前已暫停使用" }, { status: 400 });
  }

  // 3. 檢查過期時間
  if (targetCode.expiresAt && new Date(targetCode.expiresAt) < new Date()) {
    return NextResponse.json({ error: "此兌換代碼活動已截止過期" }, { status: 400 });
  }

  // 3b. 排程窗口：這個代碼有已啟用的排程時，只能在窗口內兌換
  // （沒有排程的代碼不受影響，沿用原本的規則）。
  if (!(await isRedeemCodeInWindow(targetCode.id))) {
    return NextResponse.json({ error: "此兌換代碼不在活動時間內，請留意活動排程" }, { status: 400 });
  }

  // 4. 檢查使用次數上限
  if (targetCode.maxUses > 0 && targetCode.usedCount >= targetCode.maxUses) {
    return NextResponse.json({ error: "此代碼已達全站兌換次數上限" }, { status: 400 });
  }

  // 5. 檢查此會員是否已兌換過
  const existingRedemption = await db
    .select()
    .from(userRedemptions)
    .where(and(eq(userRedemptions.userId, user.id), eq(userRedemptions.codeId, targetCode.id)))
    .limit(1);

  if (existingRedemption.length) {
    return NextResponse.json(
      { error: `您已兌換過代碼【${cleanCode}】，每位會員限兌換一次` },
      { status: 409 }
    );
  }

  // 6. 原子性更新已使用次數
  await db
    .update(redeemCodes)
    .set({
      usedCount: sql`${redeemCodes.usedCount} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(redeemCodes.id, targetCode.id));

  // 7. 記錄會員兌換明細
  await db.insert(userRedemptions).values({
    userId: user.id,
    codeId: targetCode.id,
    code: targetCode.code,
    credits: targetCode.credits,
  });

  // 8. 實際充值點數（點數永久有效，累積無期限）
  const newBalance = await grantCredits(
    user.id,
    targetCode.credits,
    `代碼兌換【${targetCode.code}】+${targetCode.credits}點（永久累積無期限）`,
    "grant"
  );

  // 9. 寄送站內通知
  await db.insert(notifications).values({
    userId: user.id,
    type: "credit_redeem",
    title: "🎉 兌換成功入帳通知",
    content: `您已成功兌換代碼【${targetCode.code}】，獲得 ${targetCode.credits} 點！目前帳戶餘額：${newBalance} 點。FLUXKIT 點數永久有效不歸零，請安心使用！`,
  });

  return NextResponse.json({
    ok: true,
    code: targetCode.code,
    credits: targetCode.credits,
    balance: newBalance,
    message: `恭喜兌換成功！已入帳 ${targetCode.credits} 點，目前餘額 ${newBalance} 點（永久累積無期限）！`,
  });
}
