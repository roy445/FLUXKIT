-- PDF 工具批次 8 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：systemSettings 新增兩筆（PDF 表格擷取、掃描 PDF 變可搜尋的開關與單價）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (key) DO NOTHING，已存在時不會覆寫管理員改過的值；可重複執行。
-- 注意：程式讀不到此 key 時也會用 src/lib/feature-settings.ts 的同樣預設值；
-- 此檔只是讓設定進資料庫、讓 /admin/features 顯示「已儲存」而非「預設值」。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入 processing_tools），不需此檔。
-- 計費：PDF 表格擷取每次 15 點（預覽免費、下載才扣）、掃描 PDF 變可搜尋每份 20 點
-- （一次最多 20 頁）；伺服器端 /api/jobs 以此價計費（會員日／生日特惠與全站活動折扣照常套用）。

insert into public.system_settings (key, value)
values
  ('feature_pdf_table', '{"enabled": true, "pricePoints": 15}'::jsonb),
  ('feature_pdf_searchable', '{"enabled": true, "pricePoints": 20}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 2 列，enabled 皆為 true、pricePoints 依 key 排序為 20、15。
select key, value ->> 'enabled' as enabled, value ->> 'pricePoints' as price_points
from public.system_settings
where key in ('feature_pdf_table', 'feature_pdf_searchable')
order by key;
