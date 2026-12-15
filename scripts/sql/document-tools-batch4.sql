-- 文件工具批次 4 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：system_settings 新增三筆（PDF 加頁碼、Markdown 轉換、AI 文案產生的開關與單價）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入 processing_tools），不需此檔。
-- 計費：PDF 加頁碼每份 8 點、Markdown 轉換每次下載 8 點（預覽免費）、
-- AI 文案產生每次生成 10 點（成功才扣點）；伺服器端以此價計費
-- （會員日／生日特惠與全站活動折扣照常套用）。
-- AI 文案模型與字幕翻譯共用已驗證的文字模型，留空會讓功能停用，請勿填未驗證的模型。

insert into public.system_settings (key, value)
values
  ('feature_pdf_page_num', '{"enabled": true, "pricePoints": 8}'::jsonb),
  ('feature_markdown', '{"enabled": true, "pricePoints": 8}'::jsonb),
  ('feature_ai_copywrite', '{"enabled": true, "pricePoints": 10, "model": "nvidia/nemotron-3.5-bolt-e4b"}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 3 列，enabled 皆為 true、pricePoints 依 key 排序為 10、8、8。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points
from public.system_settings
where key in ('feature_pdf_page_num', 'feature_markdown', 'feature_ai_copywrite')
order by key;
