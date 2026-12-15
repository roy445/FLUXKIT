-- 音訊工具批次 3 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：system_settings 新增四筆（音檔轉逐字稿、音訊降噪、變聲、波形圖產生的開關與單價）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入 processing_tools），不需此檔。
-- 計費：音檔轉逐字稿每段 30 點、音訊降噪每段 15 點、變聲每段 10 點、波形圖產生每次匯出 8 點；
-- 伺服器端 /api/jobs 以此價計費（會員日／生日特惠與全站活動折扣照常套用）。

insert into public.system_settings (key, value)
values
  ('feature_audio_transcript', '{"enabled": true, "pricePoints": 30}'::jsonb),
  ('feature_audio_denoise', '{"enabled": true, "pricePoints": 15}'::jsonb),
  ('feature_voice_change', '{"enabled": true, "pricePoints": 10}'::jsonb),
  ('feature_audio_waveform', '{"enabled": true, "pricePoints": 8}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 4 列，enabled 皆為 true、pricePoints 依 key 排序為 15、30、8、10。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points
from public.system_settings
where key in ('feature_audio_transcript', 'feature_audio_denoise', 'feature_voice_change', 'feature_audio_waveform')
order by key;
