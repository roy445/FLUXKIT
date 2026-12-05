// 活動排程伺服器端解析（碰 DB）：讀取排程表、算出目前進行中的活動。
// 全部 fail-closed：排程表尚未建立（舊資料庫未跑 db:push / SQL）或
// 查詢出錯時，一律當作沒有排程——既有功能（手動主題、自動排程、
// 禮物手動開關、兌換代碼）照常運作，絕不讓排程查詢拖垮頁面。
import { db } from "@/db";
import { announcements, redeemCodes, schedules } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import type { FestivalThemeKey } from "./festival";
import {
  activeOfType,
  hasGiftSchedules,
  isGiftWindowOpen,
  resolveScheduledTheme,
  scheduledAnnouncementIds,
  scheduledFeaturedRedeem,
  type ScheduleRow,
  type ScheduleType,
} from "./schedules";
import { getGiftConfig } from "./gift-server";
import { isRedeemCodeUsable } from "./redeem-rules";

export interface ScheduledFeaturedCode {
  code: string;
  credits: number;
}

export type { ScheduleRow, ScheduleType } from "./schedules";

/** 全部排程（管理後台用；表不存在時回傳 []，由呼叫端顯示建表提示）。 */
export async function getAllSchedules(): Promise<ScheduleRow[]> {
  try {
    const rows = await db.select().from(schedules).orderBy(asc(schedules.startAt));
    return rows as ScheduleRow[];
  } catch {
    return [];
  }
}

/** 全部排程，但不知道表存不存在時先探測（管理後台用來顯示建表提示）。 */
export async function schedulesTableExists(): Promise<boolean> {
  try {
    await db.select({ id: schedules.id }).from(schedules).limit(1);
    return true;
  } catch {
    return false;
  }
}

export async function getEnabledSchedules(): Promise<ScheduleRow[]> {
  try {
    const rows = await db.select().from(schedules).where(eq(schedules.isEnabled, true));
    return rows as ScheduleRow[];
  } catch {
    return [];
  }
}

export async function getActiveSchedules(now: Date = new Date()): Promise<ScheduleRow[]> {
  const rows = await getEnabledSchedules();
  return rows.filter((r) => {
    const start = new Date(r.startAt).getTime();
    const end = new Date(r.endAt).getTime();
    const t = now.getTime();
    return t >= start && t <= end;
  });
}

/** 目前進行中的主題排程主題（沒有時回傳 null，不動既有機制）。 */
export async function getScheduledTheme(now: Date = new Date()): Promise<FestivalThemeKey | null> {
  const rows = await getEnabledSchedules();
  return resolveScheduledTheme(rows, now);
}

/**
 * 禮物活動是否開放領取。規則：
 * - 沒有任何已啟用的禮物排程 → 沿用原本的手動開關（/admin/gift 的 isActive）。
 * - 有禮物排程 → 開放時間由排程決定（手動開關不再管開放，只管禮物內容）。
 * 領取 API 與狀態 API 共用此函式，伺服器端說了算。
 */
export async function isGiftOpen(now: Date = new Date()): Promise<{ open: boolean; scheduleControlled: boolean }> {
  const config = await getGiftConfig();
  const rows = await getEnabledSchedules();
  if (!hasGiftSchedules(rows)) {
    return { open: config.isActive, scheduleControlled: false };
  }
  return { open: isGiftWindowOpen(rows, now), scheduleControlled: true };
}

/** 某個兌換代碼現在能不能兌換（排程窗口是額外條件；沒有排程就不擋）。 */
export async function isRedeemCodeInWindow(codeId: string, now: Date = new Date()): Promise<boolean> {
  const rows = await getEnabledSchedules();
  const scheduled = rows.some((r) => {
    if (r.type !== "redeem") return false;
    const p = r.payload as Record<string, unknown>;
    return p.codeId === codeId;
  });
  if (!scheduled) return true;
  return activeOfType(rows, "redeem", now).some((r) => {
    const p = r.payload as Record<string, unknown>;
    return p.codeId === codeId;
  });
}

/**
 * 橫幅限時代碼：進行中的「橫幅顯示」兌換排程優先（時間到自動換碼、
 * 時間過了自動下架）；沒有進行中的排程時，沿用管理員手動指定的代碼。
 * 回傳的代碼一定是真的能兌換的（沿用既有的可用性檢查）。
 */
export async function getScheduledFeaturedCode(now: Date = new Date()): Promise<ScheduledFeaturedCode | null> {
  try {
    const rows = await getEnabledSchedules();
    const featured = scheduledFeaturedRedeem(rows, now);
    if (!featured) return null;
    const found = await db
      .select()
      .from(redeemCodes)
      .where(eq(redeemCodes.id, featured.codeId))
      .limit(1);
    if (!found.length) return null;
    if (!isRedeemCodeUsable(found[0], now)) return null;
    return { code: found[0].code, credits: found[0].credits };
  } catch {
    return null;
  }
}

/** 進行中的公告排程帶的公告（給 /api/announcements 與橫幅用）。 */
export async function getScheduledAnnouncements(
  now: Date = new Date(),
): Promise<{ id: string; title: string; content: string; createdAt: Date }[]> {
  try {
    const rows = await getEnabledSchedules();
    const ids = scheduledAnnouncementIds(rows, now);
    if (!ids.length) return [];
    const found = await db.select().from(announcements);
    const byId = new Map(found.map((a) => [a.id, a]));
    return ids
      .map((id) => byId.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .map((a) => ({ id: a.id, title: a.title, content: a.content, createdAt: a.createdAt }));
  } catch {
    return [];
  }
}
