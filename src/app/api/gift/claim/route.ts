import { randomInt } from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { FIXED_GIFT, TOTAL_WEIGHT_BP, drawChanceTier } from "@/lib/gift";
import { applyGiftRewardTx, insertGiftClaimTx } from "@/lib/gift-server";
import { isGiftOpen } from "@/lib/schedules-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * 領取節慶禮物（須登入，每帳號限領一次）。
 * 抽獎在伺服器端進行：crypto.randomInt 產生 [0, 10000)，權重與顯示的機率同一份。
 * 領取紀錄＋點數＋會員授權包在同一筆交易內，失敗則全部不寫入。
 */
export async function POST(req: Request) {
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入才能領取節慶禮物" }, { status: 401 });
  }

  let choice: string;
  try {
    choice = (await req.json()).choice as string;
  } catch {
    return NextResponse.json({ error: "請求格式錯誤" }, { status: 400 });
  }
  if (choice !== "fixed" && choice !== "chance") {
    return NextResponse.json({ error: "請選擇固定禮物或拚機率" }, { status: 400 });
  }

  // 開放與否由排程決定（有禮物排程時只看窗口，否則看手動開關）：
  // 伺服器端說了算，前端顯示什麼都不影響。
  const { open } = await isGiftOpen();
  if (!open) {
    return NextResponse.json({ error: "節慶禮物活動尚未開始" }, { status: 403 });
  }

  // 伺服器端抽獎（固定禮物不需要抽）
  const reward = choice === "fixed" ? FIXED_GIFT : drawChanceTier(randomInt(0, TOTAL_WEIGHT_BP));

  try {
    const result = await db.transaction(async (tx) => {
      // 先寫領取紀錄：唯一索引＋onConflictDoNothing 保證並發也只領一次
      const claim = await insertGiftClaimTx(tx, user.id, choice, reward);
      if (!claim) return null; // 已領過
      const granted = await applyGiftRewardTx(
        tx,
        user.id,
        reward,
        choice === "fixed" ? `節慶禮物（固定）：${reward.label}` : `節慶禮物（拚機率）：${reward.label}`,
      );
      return { claim, balance: granted.balance, planExpiresAt: granted.planExpiresAt?.toISOString() ?? null };
    });

    if (!result) {
      return NextResponse.json({ error: "你已經領過節慶禮物了，每個帳號只能領一次" }, { status: 409 });
    }

    return NextResponse.json({
      ok: true,
      choice,
      reward: {
        label: reward.label,
        points: reward.points,
        planSlug: reward.planSlug,
        planDays: reward.planDays,
      },
      balance: result.balance,
      planExpiresAt: result.planExpiresAt,
      claimedAt: result.claim.createdAt.toISOString(),
    });
  } catch (e) {
    console.error("[gift/claim]", e);
    return NextResponse.json({ error: "領取失敗，請稍後再試" }, { status: 500 });
  }
}
