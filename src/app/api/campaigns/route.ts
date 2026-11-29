import { NextResponse } from "next/server";
import { db } from "@/db";
import { campaigns } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { ensureSeed, getActiveCampaignState } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  const state = await getActiveCampaignState();
  const activeList = await db.select().from(campaigns).where(eq(campaigns.isActive, true)).orderBy(desc(campaigns.createdAt));
  return NextResponse.json({
    activeCampaigns: activeList,
    state,
  });
}
