-- FLUXKIT AI 模型遷移（2026-12-15）
-- 背景：FLUX.1 系列（kontext-dev / schnell / dev）已於 2026-12-06 下架，
-- 託管端點回 410 Gone；qwen/qwen-image-edit 端點不存在（404）；
-- nvidia/nemotron-ocr-v1 不在模型清單。程式已改用：
--   圖片生成＋編輯：black-forest-labs/flux.2-klein-4b
--   AI OCR（視覺模型）：nvidia/nemotron-3.5-super-vl-120b-a12b
--
-- 是否必須執行：不是必須。程式的 getAiConfig 會檢查資料表裡的 model
-- 是否在允許清單內，舊的已下架模型會自動退回新預設，部署後即可使用。
-- 執行本 SQL 只是把資料庫紀錄也清乾淨，讓後台顯示與實際一致。
-- 本 SQL 可重複執行（idempotent），只改 model 欄位，不動
-- enabled / credit_cost（管理員調過的價格與開關保持不變）。
-- 在 Supabase SQL Editor 貼上整段執行即可。

-- 圖片工具（生成＋編輯）→ FLUX.2 Klein 4B
UPDATE ai_model_config
SET model = 'black-forest-labs/flux.2-klein-4b',
    updated_at = now()
WHERE tool_id IN (
        'img-upscale', 'img-repair', 'img-bgremove', 'img-outpaint',
        'img-object-remove', 'img-colorize', 'img-style', 'img-generate'
      )
  AND model <> 'black-forest-labs/flux.2-klein-4b';

-- AI OCR → Nemotron 3.5 Super VL（視覺語言模型）
UPDATE ai_model_config
SET model = 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    updated_at = now()
WHERE tool_id = 'img-ocr'
  AND model <> 'nvidia/nemotron-3.5-super-vl-120b-a12b';

-- 驗證：應看到 9 列，model 皆為上面兩個新模型
SELECT tool_id, model, enabled, credit_cost
FROM ai_model_config
ORDER BY tool_id;
