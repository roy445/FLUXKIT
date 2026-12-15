import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { ensureSeed, getActiveCampaignState } from "@/lib/seed";
import { validateCsrfOrigin } from "@/lib/security";
import { getAiTokenPricingSettings } from "@/lib/feature-settings-server";
import { calculateTokenFinalPrice } from "@/lib/pricing";
import { estimateRunTokens, estimateSubtitleTokens, estimateOcrTokens } from "@/lib/token-pricing";
import { COPYWRITE_LENGTHS } from "@/lib/document-tools";

// 文字 AI 執行前預估點數（伺服器端計算）：費率只存在後台設定，
// 前端只拿到預估點數與最低點數，不接觸費率數字。
// 預估已套用全站活動與會員日／生日折扣，與結算同一條折扣鏈；
// 此預估點數即執行前預扣額（餘額 ≥ 預估即可執行），實際扣點以
// 執行完成後的真實用量多退少補。估算輸入與執行路由完全相同
// （同一份文字、同一估算函式），顯示數字與預扣額不會不一致。
const MAX_ESTIMATE_TEXT_CHARS = 70000;

export async function POST(req: Request) {
  if (!validateCsrfOrigin(req)) {
    return NextResponse.json({ error: "非法跨站請求 (CSRF 防禦已攔截)" }, { status: 403 });
  }
  await ensureSeed();
  let user: Awaited<ReturnType<typeof requireUser>>;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "請求內容格式錯誤" }, { status: 400 });
  }

  const kind = String(body.kind ?? "");
  let estimatedTokens: number;
  if (kind === "copywrite") {
    const topic = typeof body.topic === "string" ? body.topic.trim().slice(0, 500) : "";
    const custom = typeof body.customInstruction === "string" ? body.customInstruction.trim().slice(0, 500) : "";
    const outputChars =
      body.type === "title"
        ? 120
        : (COPYWRITE_LENGTHS.find((l) => l.value === body.length)?.chars ?? 150);
    estimatedTokens = estimateRunTokens(`${topic}\n${custom}`, outputChars);
  } else if (kind === "subtitle-translate" || kind === "subtitle-file") {
    const text = typeof body.text === "string" ? body.text.slice(0, MAX_ESTIMATE_TEXT_CHARS) : "";
    estimatedTokens = estimateSubtitleTokens(text, kind === "subtitle-file");
  } else if (kind === "ocr") {
    const imageBytes = Number(body.imageBytes ?? 0);
    estimatedTokens = estimateOcrTokens(Number.isFinite(imageBytes) ? imageBytes : 0);
  } else {
    return NextResponse.json({ error: "未知工具" }, { status: 400 });
  }

  const settings = await getAiTokenPricingSettings();
  const campaignState = await getActiveCampaignState();
  const priced = calculateTokenFinalPrice({
    totalTokens: estimatedTokens,
    settings,
    campaignState: {
      isFreeTrial: Boolean(campaignState.isFreeTrial),
      discountPercent: campaignState.discountPercent || 0,
    },
    planSlug: user.planSlug,
    birthdayToday: user.isBirthdayToday,
    birthdayUsesLeft: user.birthdayUsesLeft,
  });
  return NextResponse.json({
    estimatedPoints: priced.finalPoints,
    minPoints: settings.minPoints,
    memberNote: priced.member.note || null,
  });
}
