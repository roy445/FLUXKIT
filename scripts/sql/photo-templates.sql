-- 照片套版（IG 生活風格）管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增 feature_photo_templates 一筆（開關、單價、5 個套版開關）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 套版本身寫在程式碼裡（src/lib/photo-templates.ts），不在資料庫；不需建表。

insert into public.system_settings (key, value)
values (
  'feature_photo_templates',
  '{"enabled": true, "pricePoints": 12, "templates": [{"id": "minimal", "name": "極簡留白", "active": true}, {"id": "travel", "name": "旅途記事", "active": true}, {"id": "food", "name": "美食食記", "active": true}, {"id": "daily", "name": "日常手寫", "active": true}, {"id": "film", "name": "底片時光", "active": true}]}'::jsonb
)
on conflict (key) do nothing;

-- 自我檢查：應回傳 1 列，value.enabled = true、pricePoints = 12、5 個套版皆 active。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points,
  jsonb_array_length(value -> 'templates') as template_count
from public.system_settings
where key = 'feature_photo_templates';
