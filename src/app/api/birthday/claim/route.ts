import { NextResponse } from "next/server";
import { db } from "@/db";
import { birthdayClaims, creditTransactions, creditWallets } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { birthdayMonthPointsForPlan, isBirthdayMonth, taipeiYear } from "@/lib/membership";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * 領取生日月禮物（須登入，每帳號每年一次）。
 * 領取紀錄＋點數包在同一筆交易內：唯一索引＋onConflictDoNothing 保證
 * 並發也只領一次；失敗則全部不寫入。
 * 點數依方案：免費 50／PRO 100／ULTIMATE 200。
 */
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF 防禦已攔截)" }, { status: 403 });
  }
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入才能領取生日禮物" }, { status: 401 });
  }

  if (!user.birthMonth) {
    return NextResponse.json({ error: "請先設定生日" }, { status: 400 });
  }
  if (!isBirthdayMonth(user.birthMonth)) {
    return NextResponse.json({ error: "現在不是你的生日月" }, { status: 400 });
  }

  // 生日月點數與 getBirthdayStatus 同一份來源（membership.ts）
  const points = birthdayMonthPointsForPlan(user.planSlug);
  const year = taipeiYear();

  try {
    const result = await db.transaction(async (tx) => {
      // 先寫領取紀錄：唯一索引＋onConflictDoNothing 保證並發也只領一次
      const inserted = await tx
        .insert(birthdayClaims)
        .values({ userId: user.id, year, pointsAwarded: points })
        .onConflictDoNothing()
        .returning();
      if (!inserted.length) return null; // 今年已領過
      // 點數發放寫在同一筆交易內（grantCredits 走全域 db，無法包進交易，
      // 這裡沿用簽到路由同一套寫法：錢包＋流水一次寫完）
      const walletRows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, user.id)).limit(1);
      let wallet = walletRows[0];
      if (!wallet) {
        const created = await tx.insert(creditWallets).values({ userId: user.id, balance: 0 }).returning();
        wallet = created[0];
      }
      const newBalance = wallet.balance + points;
      await tx
        .update(creditWallets)
        .set({ balance: newBalance, totalEarned: wallet.totalEarned + points, updatedAt: new Date() })
        .where(eq(creditWallets.userId, user.id));
      await tx
        .insert(creditTransactions)
        .values({ userId: user.id, type: "grant", amount: points, balanceAfter: newBalance, note: "生日月禮物" });
      return { balance: newBalance };
    });
    if (!result) {
      return NextResponse.json({ error: "今年已領過生日禮物" }, { status: 409 });
    }
    return NextResponse.json({ ok: true, points, balance: result.balance });
  } catch (e) {
    console.error("[birthday/claim]", e);
    return NextResponse.json({ error: "領取失敗，請稍後再試" }, { status: 500 });
  }
}
