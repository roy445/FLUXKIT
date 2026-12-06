import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { claimQuest, getWeekQuestProgress } from "@/lib/quests";

/** 本週每週任務進度（台北週一～週日）：GET 回傳每題 current/target/done/claimed。 */
export async function GET() {
  await ensureSeed();
  try {
    const user = await requireUser();
    const progress = await getWeekQuestProgress(user.id);
    return NextResponse.json(progress);
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
}

/** POST { questId }：領取該任務本週獎勵（條件未達成或本週已領過會失敗）。 */
export async function POST(req: Request) {
  await ensureSeed();
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const questId = String(body.questId ?? "");
  if (!questId) return NextResponse.json({ error: "缺少 questId" }, { status: 400 });
  const result = await claimQuest(user.id, questId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, points: result.points, balance: result.balance });
}
