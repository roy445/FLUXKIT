import { NextResponse } from "next/server";
import { db } from "@/db";
import { creditTransactions, users } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select({ id: creditTransactions.id, userId: creditTransactions.userId, email: users.email, type: creditTransactions.type, amount: creditTransactions.amount, balanceAfter: creditTransactions.balanceAfter, note: creditTransactions.note, createdAt: creditTransactions.createdAt }).from(creditTransactions).leftJoin(users, eq(creditTransactions.userId, users.id)).orderBy(desc(creditTransactions.createdAt)).limit(200);
  return NextResponse.json({ transactions: rows });
}
