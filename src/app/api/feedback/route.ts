import { NextResponse } from "next/server";
import { db } from "@/db";
import { feedbackTickets, feedbackVotes } from "@/db/schema";
import { eq, desc, sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";

export async function GET() {
  await ensureSeed();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未登入" }, { status: 401 });
  const mine = await db.select().from(feedbackTickets).where(eq(feedbackTickets.userId, user.id)).orderBy(desc(feedbackTickets.createdAt)).limit(50);
  const publicRows = await db.select().from(feedbackTickets).where(eq(feedbackTickets.isPublic, true)).orderBy(desc(feedbackTickets.createdAt)).limit(50);
  const votes = await db.select({ ticketId: feedbackVotes.ticketId, count: sql<number>`count(*)::int` }).from(feedbackVotes).groupBy(feedbackVotes.ticketId);
  const voteMap: Record<string, number> = {};
  votes.forEach((v) => { voteMap[v.ticketId] = v.count; });
  const myVotes = await db.select().from(feedbackVotes).where(eq(feedbackVotes.userId, user.id));
  return NextResponse.json({ mine, publicTickets: publicRows, voteMap, myVotes: myVotes.map((v) => v.ticketId) });
}

export async function POST(req: Request) {
  await ensureSeed();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
  const { title, category, content, toolId, isAnonymous, allowContact, isPublic } = await req.json();
  if (!title || !category || !content) return NextResponse.json({ error: "請填寫標題、類別與內容" }, { status: 400 });
  const ticketNo = "FB-" + Date.now().toString(36).toUpperCase();
  const [ticket] = await db.insert(feedbackTickets).values({ userId: isAnonymous ? null : user.id, ticketNo, title, category, content, toolId: toolId || null, isAnonymous: Boolean(isAnonymous), allowContact: Boolean(allowContact), isPublic: Boolean(isPublic) }).returning();
  return NextResponse.json({ ticket });
}
