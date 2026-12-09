-- 照片拼貼 / 月報管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增 feature_photo_collage 一筆（開關、首張照片點數、每多一張照片點數、22 個拼貼模板開關）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 模板本身寫在程式碼裡（src/lib/photo-collage.ts），不在資料庫；不需建表。
-- 計費：首張照片 12 點，每多一張照片加 2 點（例如 16 張照片 = 12 + 2 × 15 = 42 點）。
-- 畫質不加價：標準 1080 與高畫質 2K 同價，畫質只在瀏覽器端決定，不需資料庫設定。
-- 若 live 曾經執行過舊版（12 個模板）SQL：舊列會被 DO NOTHING 保留，但程式
-- 啟動時會以程式的 22 個模板清單為準合併（資料庫只決定開關），舊名不會殘留、
-- 新模板預設開啟；不需要手動更新舊列。

insert into public.system_settings (key, value)
values (
  'feature_photo_collage',
  '{"enabled": true, "basePricePoints": 12, "perPhotoPoints": 2, "templates": [{"id": "recap-16", "name": "月報 16 宮格", "active": true}, {"id": "recap-12", "name": "月報 12 宮格", "active": true}, {"id": "recap-9", "name": "月報 9 宮格", "active": true}, {"id": "recap-20", "name": "月報 20 宮格", "active": true}, {"id": "recap-6", "name": "月報 6 宮格", "active": true}, {"id": "recap-4", "name": "月報 4 宮格", "active": true}, {"id": "recap-8", "name": "月報 8 宮格", "active": true}, {"id": "grid-4", "name": "四格拼貼", "active": true}, {"id": "grid-6", "name": "六格拼貼", "active": true}, {"id": "grid-9", "name": "九宮格", "active": true}, {"id": "grid-12", "name": "十二格拼貼", "active": true}, {"id": "grid-16", "name": "十六格拼貼", "active": true}, {"id": "grid-8", "name": "八格拼貼", "active": true}, {"id": "grid-10", "name": "十格拼貼", "active": true}, {"id": "duo-2", "name": "雙拼", "active": true}, {"id": "hero-3", "name": "主角 3 張", "active": true}, {"id": "hero-5", "name": "主角 5 張", "active": true}, {"id": "hero-7", "name": "主角 7 張", "active": true}, {"id": "film-6", "name": "底片六格", "active": true}, {"id": "film-8", "name": "底片八格", "active": true}, {"id": "polaroid-4", "name": "拍立得四格", "active": true}, {"id": "polaroid-6", "name": "拍立得六格", "active": true}]}'::jsonb
)
on conflict (key) do nothing;

-- 自我檢查：應回傳 1 列，value.enabled = true、basePricePoints = 12、perPhotoPoints = 2、22 個模板皆 active。
select key, value ->> 'enabled' as enabled, value ->> 'basePricePoints' as base_price_points,
  value ->> 'perPhotoPoints' as per_photo_points,
  jsonb_array_length(value -> 'templates') as template_count
from public.system_settings
where key = 'feature_photo_collage';
