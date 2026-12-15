-- 影片工具批次 2 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增四筆（影片畫面裁切、影片倒放、字幕燒錄、影片封面製作的開關與單價）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入 processing_tools），不需此檔。
-- 計費：影片畫面裁切每支 20 點、影片倒放每支 20 點、字幕燒錄每支 25 點、影片封面製作每次匯出 10 點；
-- 伺服器端 /api/jobs 以此價計費（會員日／生日特惠與全站活動折扣照常套用）。

insert into public.system_settings (key, value)
values
  ('feature_video_crop', '{"enabled": true, "pricePoints": 20}'::jsonb),
  ('feature_video_reverse', '{"enabled": true, "pricePoints": 20}'::jsonb),
  ('feature_subtitle_burn', '{"enabled": true, "pricePoints": 25}'::jsonb),
  ('feature_video_thumbnail', '{"enabled": true, "pricePoints": 10}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 4 列，enabled 皆為 true、pricePoints 依 key 排序為 25、20、20、10。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points
from public.system_settings
where key in ('feature_video_crop', 'feature_video_reverse', 'feature_subtitle_burn', 'feature_video_thumbnail')
order by key;
