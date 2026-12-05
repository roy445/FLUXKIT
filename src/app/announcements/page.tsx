import { db } from "@/db";
import { announcements } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { ensureSeed } from "@/lib/seed";
import { getScheduledAnnouncements } from "@/lib/schedules-server";
import Link from "next/link";
import { Megaphone, CalendarDays } from "lucide-react";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** 公告一覽：已發布的公告＋排程窗口內上架的公告（時間過了自動下架）。 */
export default async function AnnouncementsPage() {
  await ensureSeed();
  const rows = await db
    .select()
    .from(announcements)
    .where(eq(announcements.isPublished, true))
    .orderBy(desc(announcements.createdAt))
    .limit(20);
  const scheduled = await getScheduledAnnouncements();
  const seen = new Set(rows.map((r) => r.id));
  const merged = [...rows];
  for (const a of scheduled) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    merged.push({ ...a, isPublished: true });
  }
  merged.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0284C7]">
          <Megaphone className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-2xl font-black text-[#0F172A]">公告</h1>
          <p className="mt-0.5 text-sm font-medium text-[#64748B]">
            FLUXKIT 的最新消息、活動與維護通知。
          </p>
        </div>
      </div>

      {merged.length === 0 ? (
        <div className="mt-8 rounded-3xl border-2 border-dashed border-[#CBD5E1] bg-white p-10 text-center">
          <p className="text-sm font-bold text-[#475569]">目前沒有公告</p>
          <p className="mt-1 text-xs font-medium text-[#94A3B8]">有新消息時會顯示在這裡。</p>
          <Link
            href="/tools"
            className="mt-5 inline-block rounded-2xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white hover:bg-[#0369A1]"
          >
            去使用工具
          </Link>
        </div>
      ) : (
        <div className="mt-8 space-y-4">
          {merged.map((a) => (
            <article key={a.id} className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2 text-xs font-bold text-[#64748B]">
                <CalendarDays className="h-3.5 w-3.5" />
                {new Date(a.createdAt).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" })}
              </div>
              <h2 className="mt-2 text-lg font-black text-[#0F172A]">{a.title}</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#334155]">{a.content}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
