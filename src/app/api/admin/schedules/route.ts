import { NextResponse } from "next/server";
import { db } from "@/db";
import { schedules } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import {
  getAllSchedules,
  schedulesTableExists,
} from "@/lib/schedules-server";
import {
  isScheduleType,
  parseSchedulePayload,
  taipeiWallToDate,
  type ScheduleType,
} from "@/lib/schedules";

const TABLE_MISSING_ERROR =
  "排程表尚未建立，請先在 Supabase SQL Editor 執行 scripts/sql/schedules.sql（或在本機跑 npm run db:push）";

function scheduleToJson(s: {
  id: string;
  type: string;
  title: string;
  payload: Record<string, unknown>;
  startAt: Date | string;
  endAt: Date | string;
  isEnabled: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}) {
  return {
    id: s.id,
    type: s.type,
    title: s.title,
    payload: s.payload,
    startAt: new Date(s.startAt).toISOString(),
    endAt: new Date(s.endAt).toISOString(),
    isEnabled: s.isEnabled,
    createdAt: new Date(s.createdAt).toISOString(),
    updatedAt: new Date(s.updatedAt).toISOString(),
  };
}

export async function GET() {
  await ensureSeed();
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  const exists = await schedulesTableExists();
  if (!exists) {
    return NextResponse.json({ schedules: [], tableMissing: true, error: TABLE_MISSING_ERROR });
  }
  const rows = await getAllSchedules();
  return NextResponse.json({ schedules: rows.map(scheduleToJson), tableMissing: false });
}

interface ScheduleInput {
  type?: unknown;
  title?: unknown;
  payload?: unknown;
  startAt?: unknown;
  endAt?: unknown;
  isEnabled?: unknown;
}

/** 驗證建立／更新的輸入：型別、標題、payload、開始＜結束（台北牆上時間）。 */
function validateInput(body: ScheduleInput): {
  ok: true;
  type: ScheduleType;
  title: string;
  payload: Record<string, unknown>;
  startAt: Date;
  endAt: Date;
  isEnabled: boolean;
} | { ok: false; error: string } {
  if (!isScheduleType(body.type)) return { ok: false, error: "未知的排程類型" };
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 60) return { ok: false, error: "請填寫排程標題（1–60 字）" };
  const payload = parseSchedulePayload(body.type, body.payload ?? {});
  if (!payload) return { ok: false, error: "排程內容格式錯誤，請檢查各欄位" };
  const startAt = taipeiWallToDate(body.startAt);
  const endAt = taipeiWallToDate(body.endAt);
  if (!startAt || !endAt) return { ok: false, error: "請填寫正確的開始與結束時間（台北時間）" };
  if (startAt.getTime() >= endAt.getTime()) return { ok: false, error: "開始時間必須早於結束時間" };
  return {
    ok: true,
    type: body.type,
    title,
    payload: payload as Record<string, unknown>,
    startAt,
    endAt,
    isEnabled: body.isEnabled !== false,
  };
}

export async function POST(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as ScheduleInput;
  const validated = validateInput(body);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  try {
    const [row] = await db
      .insert(schedules)
      .values({
        type: validated.type,
        title: validated.title,
        payload: validated.payload,
        startAt: validated.startAt,
        endAt: validated.endAt,
        isEnabled: validated.isEnabled,
      })
      .returning();
    await audit(admin.id, "create_schedule", "schedule", row.id, `${validated.title}（${validated.type}）`);
    return NextResponse.json({ schedule: scheduleToJson(row) });
  } catch {
    return NextResponse.json({ error: TABLE_MISSING_ERROR }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as ScheduleInput & { id?: unknown };
  if (typeof body.id !== "string" || !body.id) {
    return NextResponse.json({ error: "缺少排程 id" }, { status: 400 });
  }
  // 啟用／停用是單獨的輕量操作：只改 isEnabled，不用重傳整份排程。
  if (
    body.isEnabled !== undefined &&
    body.type === undefined &&
    body.title === undefined &&
    body.payload === undefined &&
    body.startAt === undefined &&
    body.endAt === undefined
  ) {
    try {
      await db
        .update(schedules)
        .set({ isEnabled: body.isEnabled === true, updatedAt: new Date() })
        .where(eq(schedules.id, body.id));
      await audit(admin.id, "toggle_schedule", "schedule", body.id, `enabled=${body.isEnabled === true}`);
      return NextResponse.json({ ok: true });
    } catch {
      return NextResponse.json({ error: TABLE_MISSING_ERROR }, { status: 500 });
    }
  }
  const validated = validateInput(body);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  try {
    const [row] = await db
      .update(schedules)
      .set({
        type: validated.type,
        title: validated.title,
        payload: validated.payload,
        startAt: validated.startAt,
        endAt: validated.endAt,
        isEnabled: validated.isEnabled,
        updatedAt: new Date(),
      })
      .where(eq(schedules.id, body.id))
      .returning();
    if (!row) return NextResponse.json({ error: "找不到這筆排程" }, { status: 404 });
    await audit(admin.id, "update_schedule", "schedule", row.id, validated.title);
    return NextResponse.json({ schedule: scheduleToJson(row) });
  } catch {
    return NextResponse.json({ error: TABLE_MISSING_ERROR }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "缺少排程 id" }, { status: 400 });
  try {
    await db.delete(schedules).where(eq(schedules.id, id));
    await audit(admin.id, "delete_schedule", "schedule", id, "刪除排程");
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: TABLE_MISSING_ERROR }, { status: 500 });
  }
}
