import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export async function GET() {
  const user = await getCurrentUser();
  const headers = { "Cache-Control": "no-store, max-age=0" };
  if (!user) return NextResponse.json({ user: null }, { status: 401, headers });
  return NextResponse.json({ user }, { headers });
}
