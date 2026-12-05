-- 方案單檔上限調整（2026-12-04）
-- 舊：免費 25MB / PRO 200MB / ULTIMATE 500MB
-- 新：免費 50MB / PRO 500MB / ULTIMATE 1000MB
--
-- 為什麼要跑這支 SQL：seed.ts 的方案 insert 用 onConflictDoNothing，
-- 線上既有方案列不會自動跟著改；這支 UPDATE 才是讓線上真正生效的步驟。
-- （也可以在後台 /admin/plans 手動改，效果相同。）
--
-- 依據：手機照片約 5–15MB，手機 4K 短片輕鬆 100–400MB；瀏覽器端
-- FFmpeg.wasm／Canvas 實際可處理上限約 500MB–1GB（手機更低）。
-- 檔案內容全在瀏覽器端處理、不進資料庫，所以上限不受資料庫容量綁定，
-- 真正的限制是瀏覽器記憶體與方案公平性。
-- 執行方式：Supabase Dashboard → SQL Editor → 貼上整段執行。
-- 執行後請跑最後的 SELECT 確認三列都是新數字；/pricing、儀表板、
-- 訂閱頁顯示的上限都是從 plans 表讀的，會自動跟著變。

UPDATE public.plans SET max_file_size_mb = 50 WHERE slug = 'free';
UPDATE public.plans SET max_file_size_mb = 500 WHERE slug = 'professional';
UPDATE public.plans SET max_file_size_mb = 1000 WHERE slug = 'ultimate';

-- 驗證：應回傳三列 free=50、professional=500、ultimate=1000。
SELECT slug, name, max_file_size_mb FROM public.plans ORDER BY sort_order;
