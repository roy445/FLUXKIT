import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { ensureSeed } from "@/lib/seed";
import { getSocialPresetsSettings } from "@/lib/feature-settings-server";
import { filterActivePresets } from "@/lib/personalization";

/** 社群尺寸預設：只回傳管理員開啟的預設，照管理員設定的清單原樣回傳。 */
export async function GET() {
  await ensureSeed();
  try {
    await requireUser();
  } catch {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }
  const settings = await getSocialPresetsSettings();
  if (!settings.enabled) {
    return NextResponse.json({ enabled: false, presets: [] });
  }
  return NextResponse.json({ enabled: true, presets: filterActivePresets(settings.presets) });
}
