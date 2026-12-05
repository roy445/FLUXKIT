import { NextResponse} from "next/server";
import { db} from "@/db";
import { systemSettings} from "@/db/schema";
import { eq} from "drizzle-orm";
import { requireAdmin, audit} from "@/lib/auth";
import { ensureSeed, getSetting} from "@/lib/seed";
import { getScheduledTheme } from "@/lib/schedules-server";
import {
FESTIVAL_THEMES,
FESTIVAL_SCHEDULE_OVERRIDES_KEY,
dateFromISO,
getFestivalCountdown,
getFestivalSchedule,
getNextScheduleEvent,
parseScheduleOverrides,
resolveFestivalTheme,
taipeiISODate,
type FestivalScheduleOverrides,
type FestivalThemeKey,
} from "@/lib/festival";

export async function GET() {
await ensureSeed();
const themeKey = ((await getSetting("festival_theme", "default")) as FestivalThemeKey) || "default";
const overrides = parseScheduleOverrides(
await getSetting(FESTIVAL_SCHEDULE_OVERRIDES_KEY, {}),
);
// 排程邊界用台北日期算（伺服器在 UTC，訪客在台灣）。
const today = dateFromISO(taipeiISODate());
// 排程管理正在進行中的主題（沒有時為 null，不動既有機制）。
const scheduledTheme = await getScheduledTheme();
const effectiveTheme = resolveFestivalTheme(themeKey, today, overrides, scheduledTheme);
// config 跟著「目前生效」的主題走（不是跟著手動設定值）：自動排程
// 換季時，橫幅漸層與節慶文案也會跟著換。
const currentConfig = FESTIVAL_THEMES[effectiveTheme] || FESTIVAL_THEMES.default;

return NextResponse.json({
currentTheme: themeKey,
effectiveTheme,
scheduledTheme,
config: currentConfig,
availableThemes: FESTIVAL_THEMES,
scheduleOverrides: overrides,
schedule: getFestivalSchedule(overrides, today),
countdown: getFestivalCountdown(today, effectiveTheme, overrides),
nextEvent: getNextScheduleEvent(today, overrides),
});
}

export async function POST(req: Request) {
let admin;
try {
admin = await requireAdmin();
} catch {
return NextResponse.json({ error: "無權限"}, { status: 403});
}

const body = await req.json().catch(() => ({}));

// 恢復自動排程：清掉手動指定（存回 default），之後完全跟日期排程走。
if (body.clearOverride === true) {
await db
.insert(systemSettings)
.values({ key: "festival_theme", value: "default"})
.onConflictDoUpdate({
target: systemSettings.key,
set: { value: "default", updatedAt: new Date()},
});
await audit(admin.id, "clear_festival_theme_override", "system", "theme", "恢復自動排程（清除手動指定的節慶主題）");
return NextResponse.json({
ok: true,
theme: "default",
message: "已恢復自動排程，全站主題將跟隨日期自動切換！",
});
}

// 更新排程窗口：傳完整的覆寫表（只含想自訂的節慶）；傳空物件就是
// 清除全部覆寫、恢復預設窗口。格式錯誤的窗口會被丟棄；如果傳了
// 內容卻全部無效，就拒絕，避免誤清現有排程。
if (body.scheduleOverrides!== undefined) {
const input = body.scheduleOverrides;
const overrides: FestivalScheduleOverrides = parseScheduleOverrides(input);
if (
input &&
typeof input === "object" &&
!Array.isArray(input) &&
Object.keys(input as Record<string, unknown>).length > 0 &&
Object.keys(overrides).length === 0
) {
return NextResponse.json({ error: "排程格式錯誤：請用 YYYY-MM-DD 日期，且開始日不可晚於結束日"}, { status: 400});
}
await db
.insert(systemSettings)
.values({ key: FESTIVAL_SCHEDULE_OVERRIDES_KEY, value: overrides})
.onConflictDoUpdate({
target: systemSettings.key,
set: { value: overrides, updatedAt: new Date()},
});
const today = dateFromISO(taipeiISODate());
await audit(
admin.id,
"update_festival_schedule",
"system",
"theme",
`更新節慶排程：${Object.keys(overrides).length > 0? Object.keys(overrides).join("、"): "恢復全部預設窗口"}`,
);
return NextResponse.json({
ok: true,
scheduleOverrides: overrides,
schedule: getFestivalSchedule(overrides, today),
nextEvent: getNextScheduleEvent(today, overrides),
message:
Object.keys(overrides).length > 0
? "節慶排程已更新，全站主題將依新窗口自動切換！"
: "已恢復全部預設排程窗口！",
});
}

const { theme} = body;
if (!theme ||!FESTIVAL_THEMES[theme as FestivalThemeKey]) {
return NextResponse.json({ error: "未知的節慶主題"}, { status: 400});
}

const cleanTheme = theme as FestivalThemeKey;

await db
.insert(systemSettings)
.values({ key: "festival_theme", value: cleanTheme})
.onConflictDoUpdate({
target: systemSettings.key,
set: { value: cleanTheme, updatedAt: new Date()},
});

const config = FESTIVAL_THEMES[cleanTheme];
await audit(
admin.id,
"change_festival_theme",
"system",
"theme",
`切換全站節慶主題為`
);

return NextResponse.json({
ok: true,
theme: cleanTheme,
config,
message: `全站節慶主題已成功切換為！`,
});
}
