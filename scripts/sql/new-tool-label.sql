-- 新功能標籤管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增一筆（新功能標籤開關與持續天數）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值
-- （enabled=true、windowDays=14）；此檔只是讓設定進資料庫、
-- 讓 /admin/features 第 18 區顯示「已儲存」而非「預設值」。
-- 規則（2026-12-14）：工具上線後 14 天（含）內顯示「新功能」標籤，
-- 第 15 天起自動消失；天數可在 /admin/features 第 18 區調整。

insert into public.system_settings (key, value)
values
  ('feature_new_tool_label', '{"enabled": true, "windowDays": 14}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 1 列，enabled 為 true、window_days 為 14。
select key, value ->> 'enabled' as enabled, value ->> 'windowDays' as window_days
from public.system_settings
where key = 'feature_new_tool_label';
