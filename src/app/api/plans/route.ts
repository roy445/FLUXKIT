import { NextResponse } from "next/server";
import { db } from "@/db";
import { plans } from "@/db/schema";
import { asc } from "drizzle-orm";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  const rows = await db.select().from(plans).orderBy(asc(plans.sortOrder));
  return NextResponse.json({ plans: rows });
}
