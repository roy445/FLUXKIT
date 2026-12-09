-- 照片拼貼 / Retro 月報管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增 feature_photo_collage 一筆（開關、首張照片點數、每多一張照片點數、12 個拼貼模板開關）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 模板本身寫在程式碼裡（src/lib/photo-collage.ts），不在資料庫；不需建表。
-- 計費：首張照片 12 點，每多一張照片加 2 點（例如 16 張照片 = 12 + 2 × 15 = 42 點）。

insert into public.system_settings (key, value)
values (
  'feature_photo_collage',
  '{"enabled": true, "basePricePoints": 12, "perPhotoPoints": 2, "templates": [{"id": "recap-16", "name": "月報 16 宮格", "active": true}, {"id": "recap-12", "name": "月報 12 宮格", "active": true}, {"id": "recap-9", "name": "月報 9 宮格", "active": true}, {"id": "recap-20", "name": "月報 20 宮格", "active": true}, {"id": "recap-6", "name": "月報 6 宮格", "active": true}, {"id": "grid-4", "name": "復古四格", "active": true}, {"id": "grid-6", "name": "復古六格", "active": true}, {"id": "grid-9", "name": "復古九宮格", "active": true}, {"id": "grid-12", "name": "復古十二格", "active": true}, {"id": "grid-16", "name": "復古十六格", "active": true}, {"id": "film-6", "name": "底片六格", "active": true}, {"id": "polaroid-4", "name": "拍立得四格", "active": true}]}'::jsonb
)
on conflict (key) do nothing;

-- 自我檢查：應回傳 1 列，value.enabled = true、basePricePoints = 12、perPhotoPoints = 2、12 個模板皆 active。
select key, value ->> 'enabled' as enabled, value ->> 'basePricePoints' as base_price_points,
  value ->> 'perPhotoPoints' as per_photo_points,
  jsonb_array_length(value -> 'templates') as template_count
from public.system_settings
where key = 'feature_photo_collage';
