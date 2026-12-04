import { NextResponse } from "next/server";
import { db } from "@/db";
import { processingJobs } from "@/db/schema";
import { sql, eq } from "drizzle-orm";
import { getTool } from "@/lib/tools";
import { ensureSeed } from "@/lib/seed";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * 全站熱門工具（公開、安全）：只回傳已完成任務數最多的工具 id／名稱／
 * 分類／點數／次數，不含任何使用者資料。會員首頁「大家都在用」區使用。
 * 任務數為 0 時回傳空陣列，前端隱藏該區，不顯示假的熱門清單。
 */
export async function GET() {
  await ensureSeed();
  const rows = await db
    .select({ toolId: processingJobs.toolId, n: sql<number>`count(*)::int` })
    .from(processingJobs)
    .where(eq(processingJobs.status, "completed"))
    .groupBy(processingJobs.toolId)
    .orderBy(sql`count(*) desc`)
    .limit(8);
  const tools = rows
    .map((r) => {
      const t = getTool(r.toolId);
      if (!t || t.comingSoon) return null;
      return { id: t.id, name: t.name, category: t.category, creditCost: t.creditCost, count: r.n };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return NextResponse.json(
    { tools },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
