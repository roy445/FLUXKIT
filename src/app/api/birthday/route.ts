import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { getBirthdayStatus } from "@/lib/birthday";
import { isBirthdayEditable } from "@/lib/membership";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** 各月最多天數：2 月以 29 天計（2 月 29 日出生者允許設定） */
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function validBirthday(birthMonth: unknown, birthDay: unknown): boolean {
  if (!Number.isInteger(birthMonth) || !Number.isInteger(birthDay)) return false;
  const m = birthMonth as number;
  const d = birthDay as number;
  if (m < 1 || m > 12) return false;
  return d >= 1 && d <= DAYS_IN_MONTH[m - 1];
}

/** 生日狀態：是否生日月／生日當天、今年是否已領生日月禮物、還剩幾次生日特惠 */
export async function GET() {
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }
  const status = await getBirthdayStatus(user.id, user.planSlug);
  return NextResponse.json(status);
}

/**
 * 設定生日（月／日，不含年份）。
 * 設好之後鎖一年（防每月改生日洗點數）；未滿一年再次設定回 403。
 */
export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF 防禦已攔截)" }, { status: 403 });
  }
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  let body: { birthMonth?: unknown; birthDay?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "請求格式錯誤" }, { status: 400 });
  }
  if (!validBirthday(body.birthMonth, body.birthDay)) {
    return NextResponse.json({ error: "請選擇有效的生日月日" }, { status: 400 });
  }

  const current = await getBirthdayStatus(user.id, user.planSlug);
  if (!isBirthdayEditable(user.birthdaySetAt, new Date())) {
    return NextResponse.json(
      { error: "生日設定後一年內不能更改", nextEditableAt: current.nextEditableAt },
      { status: 403 },
    );
  }

  await db
    .update(users)
    .set({
      birthMonth: body.birthMonth as number,
      birthDay: body.birthDay as number,
      birthdaySetAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id));

  const status = await getBirthdayStatus(user.id, user.planSlug);
  return NextResponse.json({ ok: true, ...status });
}
