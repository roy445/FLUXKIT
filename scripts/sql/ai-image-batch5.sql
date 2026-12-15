-- 警告（2026-12-15）：本檔寫入的 flux.1-kontext-dev 已下架（410），
-- 請勿再執行；模型遷移請用 ai-model-migration-2026-12-15.sql。
-- AI 圖片工具批次 5 管理員設定 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：ai_model_config 新增三筆（AI 物件移除、老照片上色、AI 風格轉換
-- 的開關與單價，皆 50 點）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ON CONFLICT (tool_id) DO NOTHING，已存在時不會覆寫管理員改過的值；
-- 可重複執行。
-- 注意：程式 ensureSeed 部署後也會自動補上同樣預設（只補缺、不覆寫），
-- 此檔只是讓設定先進資料庫、讓 /admin/ai-usage 顯示已儲存的值。
-- 工具本身由登錄檔 src/lib/tools.ts 播種（ensureSeed 時寫入
-- processing_tools），不需此檔。
-- 計費：三個工具每次成功生成 50 點（失敗自動退款）；伺服器端
-- /api/ai/run 以此價計費（會員日／生日特惠與全站活動折扣照常套用）。
-- 價格與開關之後在 /admin/ai-usage 調整，不需再跑 SQL。
-- model 欄位是管理員後台才看得到的內部設定，公開頁面只顯示通用 AI 文案。

insert into public.ai_model_config (tool_id, model, enabled, credit_cost)
values
  ('img-object-remove', 'black-forest-labs/flux.1-kontext-dev', true, 50),
  ('img-colorize', 'black-forest-labs/flux.1-kontext-dev', true, 50),
  ('img-style', 'black-forest-labs/flux.1-kontext-dev', true, 50)
on conflict (tool_id) do nothing;

-- 自我檢查：應回傳 3 列，enabled 皆為 true、credit_cost 皆為 50。
select tool_id, enabled, credit_cost
from public.ai_model_config
where tool_id in ('img-object-remove', 'img-colorize', 'img-style')
order by tool_id;
