import { NextResponse } from "next/server";
import { db } from "@/db";
import { feedbackTickets, feedbackVotes } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { requireUser } from "@/lib/auth";

export async function POST(req: Request) {
  let user;
  try { user = await requireUser(); } catch { return NextResponse.json({ error: "未登入" }, { status: 401 }); }
  const { ticketId } = await req.json();
  const rows = await db.select().from(feedbackTickets).where(eq(feedbackTickets.id, ticketId)).limit(1);
  if (!rows.length || !rows[0].isPublic) return NextResponse.json({ error: "此需求未公開" }, { status: 404 });
  const existing = await db.select().from(feedbackVotes).where(and(eq(feedbackVotes.ticketId, ticketId), eq(feedbackVotes.userId, user.id))).limit(1);
  if (existing.length) {
    await db.delete(feedbackVotes).where(and(eq(feedbackVotes.ticketId, ticketId), eq(feedbackVotes.userId, user.id)));
    return NextResponse.json({ voted: false });
  }
  await db.insert(feedbackVotes).values({ ticketId, userId: user.id });
  return NextResponse.json({ voted: true });
}
