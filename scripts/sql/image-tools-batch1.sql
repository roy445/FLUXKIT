-- 圖片工具批次 1 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增四筆（證件照製作、QR Code、圖片取色、圖片加字的開關與單價）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入 processing_tools），不需此檔。
-- AI 圖片擴圖的價格不在此檔：由 /admin/ai-usage 的 AI 設定管理（ai_model_config，
-- ensureSeed 會自動補上 img-outpaint 預設 50 點）。
-- 計費：證件照每次匯出 15 點、QR Code 每次 5 點、圖片取色每次 5 點、圖片加字每次匯出 8 點；
-- 伺服器端 /api/jobs 以此價計費（會員日／生日特惠與全站活動折扣照常套用）。

insert into public.system_settings (key, value)
values
  ('feature_id_photo', '{"enabled": true, "pricePoints": 15}'::jsonb),
  ('feature_qr_code', '{"enabled": true, "pricePoints": 5}'::jsonb),
  ('feature_palette', '{"enabled": true, "pricePoints": 5}'::jsonb),
  ('feature_image_text', '{"enabled": true, "pricePoints": 8}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 4 列，enabled 皆為 true、pricePoints 依序為 15、5、5、8（依 key 排序）。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points
from public.system_settings
where key in ('feature_id_photo', 'feature_qr_code', 'feature_palette', 'feature_image_text')
order by key;
