import { NextResponse } from "next/server";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireAdmin, audit } from "@/lib/auth";
import { ensureSeed, getSetting } from "@/lib/seed";
import { FESTIVAL_THEMES, type FestivalThemeKey } from "@/lib/festival";

export async function GET() {
  await ensureSeed();
  const themeKey = ((await getSetting("festival_theme", "default")) as FestivalThemeKey) || "default";
  const currentConfig = FESTIVAL_THEMES[themeKey] || FESTIVAL_THEMES.default;

  return NextResponse.json({
    currentTheme: themeKey,
    config: currentConfig,
    availableThemes: FESTIVAL_THEMES,
  });
}

export async function POST(req: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch {
    return NextResponse.json({ error: "無權限" }, { status: 403 });
  }

  const { theme } = await req.json();
  if (!theme || !FESTIVAL_THEMES[theme as FestivalThemeKey]) {
    return NextResponse.json({ error: "未知的節慶主題" }, { status: 400 });
  }

  const cleanTheme = theme as FestivalThemeKey;

  await db
    .insert(systemSettings)
    .values({ key: "festival_theme", value: cleanTheme })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: cleanTheme, updatedAt: new Date() },
    });

  const config = FESTIVAL_THEMES[cleanTheme];
  await audit(
    admin.id,
    "change_festival_theme",
    "system",
    "theme",
    `切換全站節慶主題為【${config.name}】`
  );

  return NextResponse.json({
    ok: true,
    theme: cleanTheme,
    config,
    message: `全站節慶主題已成功切換為【${config.name}】！`,
  });
}
