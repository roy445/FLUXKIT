import { NextResponse } from "next/server";
import { db } from "@/db";
import { giftClaims } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { getGiftConfig } from "@/lib/gift-server";
import { isGiftOpen } from "@/lib/schedules-server";
import { GIFT_EVENT_KEY } from "@/lib/gift";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** 節慶禮物活動狀態：是否開放、兩段話、使用者是否已領過。
 * 開放與否由 isGiftOpen 決定：沒有禮物排程時沿用管理員手動開關；
 * 有排程時由排程窗口決定（時間到自動開、時間過自動關）。 */
export async function GET() {
  await ensureSeed();
  const config = await getGiftConfig();
  const { open, scheduleControlled } = await isGiftOpen();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({
      active: open,
      scheduleControlled,
      message1: config.message1,
      message2: config.message2,
      loggedIn: false,
      claimed: false,
      claim: null,
    });
  }
  let claim = null;
  try {
    const rows = await db
      .select()
      .from(giftClaims)
      .where(and(eq(giftClaims.userId, user.id), eq(giftClaims.eventKey, GIFT_EVENT_KEY)))
      .limit(1);
    if (rows[0]) {
      claim = {
        choice: rows[0].choice,
        rewardLabel: rows[0].rewardLabel,
        pointsAwarded: rows[0].pointsAwarded,
        planSlug: rows[0].planSlug,
        planDays: rows[0].planDays,
        createdAt: rows[0].createdAt.toISOString(),
      };
    }
  } catch {
    // gift_claims 表尚未建立（舊資料庫未跑 db:push）：當作尚未領取，不讓頁面壞掉
    claim = null;
  }
  return NextResponse.json({
    active: open,
    scheduleControlled,
    message1: config.message1,
    message2: config.message2,
    loggedIn: true,
    claimed: Boolean(claim),
    claim,
  });
}
