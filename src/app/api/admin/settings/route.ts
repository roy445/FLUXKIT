import { NextResponse } from "next/server";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
export async function GET() {
  await ensureSeed();
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const rows = await db.select().from(systemSettings);
  const map: Record<string, unknown> = {};
  rows.forEach((r) => { map[r.key] = r.value; });
  return NextResponse.json({ settings: map });
}
export async function PATCH(req: Request) {
  let admin;
  try { admin = await requireAdmin(); } catch { return NextResponse.json({ error: "無權限" }, { status: 403 }); }
  const { key, value } = await req.json();
  if (!key) return NextResponse.json({ error: "請提供 key" }, { status: 400 });
  await db.insert(systemSettings).values({ key, value }).onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: new Date() } });
  await audit(admin.id, "update_setting", "setting", key, JSON.stringify(value));
  return NextResponse.json({ ok: true });
}
