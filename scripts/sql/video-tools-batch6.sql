-- 影片工具批次 6 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增三筆（影片綠幕去背、影片畫面穩定、影片抽幀打包的開關與單價）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入 processing_tools），不需此檔。
-- 計費：影片綠幕去背每支 25 點、影片畫面穩定每支 25 點、影片抽幀打包每次 15 點；
-- 伺服器端 /api/jobs 以此價計費（會員日／生日特惠與全站活動折扣照常套用）。

insert into public.system_settings (key, value)
values
  ('feature_video_chromakey', '{"enabled": true, "pricePoints": 25}'::jsonb),
  ('feature_video_stabilize', '{"enabled": true, "pricePoints": 25}'::jsonb),
  ('feature_video_frames', '{"enabled": true, "pricePoints": 15}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 3 列，enabled 皆為 true、pricePoints 依 key 排序為 25、15、25。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points
from public.system_settings
where key in ('feature_video_chromakey', 'feature_video_stabilize', 'feature_video_frames')
order by key;
