import { NextResponse } from "next/server";
import { db } from "@/db";
import { feedbackTickets, feedbackVotes, users } from "@/db/schema";
import { desc, eq, sql } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select({ id: feedbackTickets.id, ticketNo: feedbackTickets.ticketNo, title: feedbackTickets.title, category: feedbackTickets.category, content: feedbackTickets.content, status: feedbackTickets.status, priority: feedbackTickets.priority, isAnonymous: feedbackTickets.isAnonymous, isPublic: feedbackTickets.isPublic, isImportant: feedbackTickets.isImportant, adminReply: feedbackTickets.adminReply, assignee: feedbackTickets.assignee, tags: feedbackTickets.tags, internalNote: feedbackTickets.internalNote, email: users.email, createdAt: feedbackTickets.createdAt, updatedAt: feedbackTickets.updatedAt }).from(feedbackTickets).leftJoin(users, eq(feedbackTickets.userId, users.id)).orderBy(desc(feedbackTickets.createdAt)).limit(200);
  const votes = await db.select({ ticketId: feedbackVotes.ticketId, count: sql<number>`count(*)::int` }).from(feedbackVotes).groupBy(feedbackVotes.ticketId);
  return NextResponse.json({ tickets: rows, votes });
}
export async function PATCH(req: Request) {
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const { id, status, priority, adminReply, assignee, isImportant, isPublic, tags, internalNote } = await req.json();
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (status) patch.status = status;
  if (priority) patch.priority = priority;
  if (adminReply !== undefined) patch.adminReply = adminReply;
  if (assignee !== undefined) patch.assignee = assignee;
  if (isImportant !== undefined) patch.isImportant = isImportant;
  if (isPublic !== undefined) patch.isPublic = isPublic;
  if (tags) patch.tags = tags;
  if (internalNote !== undefined) patch.internalNote = internalNote;
  await db.update(feedbackTickets).set(patch).where(eq(feedbackTickets.id, id));
  await audit(admin.id, "update_feedback", "feedback", id, JSON.stringify(patch));
  return NextResponse.json({ ok: true });
}
