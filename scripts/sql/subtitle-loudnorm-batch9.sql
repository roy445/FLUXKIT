-- 批次 9 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增兩筆（字幕檔翻譯、響度正規化的開關與單價）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入 processing_tools），不需此檔。
-- 計費：字幕檔翻譯每份 15 點（一次最多 1000 條，伺服器端 AI 翻譯路由計費，
-- 成功才扣、失敗退款）；響度正規化每段 10 點（伺服器端 /api/jobs 計費）。
-- 會員日／生日特惠與全站活動折扣照常套用。
-- 字幕檔翻譯的 model 與字幕翻譯、AI 文案共用已驗證的文字模型
-- （2026-12-06 對 NVIDIA live /v1/models 確認在列）；請勿改成未驗證的模型，
-- 留空會讓功能自動停用。

insert into public.system_settings (key, value)
values
  ('feature_subtitle_file_translate', '{"enabled": true, "pricePoints": 15, "model": "nvidia/nemotron-3.5-bolt-e4b"}'::jsonb),
  ('feature_audio_loudnorm', '{"enabled": true, "pricePoints": 10}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 2 列，enabled 皆為 true、pricePoints 依 key 排序為 10、15。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points
from public.system_settings
where key in ('feature_subtitle_file_translate', 'feature_audio_loudnorm')
order by key;
