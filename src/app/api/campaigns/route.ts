import { NextResponse } from "next/server";
import { db } from "@/db";
import { campaigns } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { ensureSeed, getActiveCampaignState } from "@/lib/seed";
import { getFeaturedRedeemCode } from "@/lib/redeem";

export async function GET() {
  await ensureSeed();
  const state = await getActiveCampaignState();
  const activeList = await db.select().from(campaigns).where(eq(campaigns.isActive, true)).orderBy(desc(campaigns.createdAt));
  // 管理員指定的橫幅限時代碼（真的能兌換的才回傳，否則為 null，橫幅隱藏代碼行）。
  const featuredCode = await getFeaturedRedeemCode();
  return NextResponse.json({
    activeCampaigns: activeList,
    state,
    featuredCode,
  });
}
