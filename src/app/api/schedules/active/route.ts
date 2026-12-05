import { NextResponse } from "next/server";
import { ensureSeed } from "@/lib/seed";
import {
  getActiveSchedules,
  getScheduledAnnouncements,
  getScheduledFeaturedCode,
  getScheduledTheme,
} from "@/lib/schedules-server";
import { activeOfType, parseSchedulePayload } from "@/lib/schedules";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * 目前進行中的排程（公開，給橫幅輪播與主題顯示用）：
 * - banners：進行中的宣傳橫幅排程（文字＋徽章＋連結）
 * - announcements：進行中的公告排程（標題＋內容）
 * - featuredCode：進行中的「橫幅顯示」兌換排程帶的代碼（沒有時沿用手動指定）
 * - themeSchedule：進行中的主題排程主題
 * 沒有任何進行中的排程時，各欄位為空／null；查詢出錯時也一樣，
 * 絕不讓橫幅因為排程壞掉。
 */
export async function GET() {
  await ensureSeed();
  const now = new Date();
  try {
    const [active, scheduledAnnouncements, scheduledCode, scheduledTheme] = await Promise.all([
      getActiveSchedules(now),
      getScheduledAnnouncements(now),
      getScheduledFeaturedCode(now),
      getScheduledTheme(now),
    ]);

    const banners = activeOfType(active, "banner", now)
      .map((s) => {
        const p = parseSchedulePayload("banner", s.payload);
        if (!p || !("text" in p)) return null;
        return {
          id: s.id,
          title: s.title,
          badge: p.badge ?? "活動快訊",
          text: p.text,
          actionText: p.actionText ?? "查看詳情",
          actionHref: p.actionHref ?? "/announcements",
        };
      })
      .filter((b): b is NonNullable<typeof b> => Boolean(b));

    return NextResponse.json({
      banners,
      announcements: scheduledAnnouncements.map((a) => ({
        id: a.id,
        title: a.title,
        content: a.content,
      })),
      featuredCode: scheduledCode,
      themeSchedule: scheduledTheme
        ? { themeKey: scheduledTheme }
        : null,
    });
  } catch {
    return NextResponse.json({
      banners: [],
      announcements: [],
      featuredCode: null,
      themeSchedule: null,
    });
  }
}
