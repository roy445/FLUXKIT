-- 文字 AI 用量計價 — FLUXKIT / Supabase Postgres（live 資料庫）
-- 目標：ai_usage 新增 token 用量欄位（後台查看），system_settings 新增
-- 用量計價費率設定（功能管理第 44 區）。
-- 執行位置：Supabase Dashboard → SQL Editor → 選 live 專案 → 貼上執行。
-- 冪等：ADD COLUMN IF NOT EXISTS + ON CONFLICT DO NOTHING，可重複執行，
-- 不會覆寫管理員在後台改過的費率。
-- 注意：程式在欄位補上之前也能運作（用量紀錄自動退回不寫 token 欄位，
-- 費率讀不到設定時用程式預設：每 1000 token 10 點、最低 10 點、
-- 單次上限 150 點）；跑完這份 SQL 後，後台 /admin/ai-usage 才看得到
-- 每筆呼叫的 token 數，功能管理第 44 區才會顯示「已儲存」而非「預設值」。
-- 計費公式：點數 = clamp(ceil(總 token / 1000 * ratePer1000Tokens),
-- minPoints, capPoints)，之後再套用全站活動與會員日／生日折扣。
-- 適用工具：AI 文案產生、字幕翻譯、字幕檔翻譯、AI OCR。
-- 圖片 AI 工具維持固定價，不受影響。

alter table public.ai_usage
  add column if not exists prompt_tokens integer not null default 0,
  add column if not exists completion_tokens integer not null default 0,
  add column if not exists total_tokens integer not null default 0,
  add column if not exists usage_estimated boolean not null default false;

insert into public.system_settings (key, value)
values
  ('feature_ai_token_pricing', '{"ratePer1000Tokens": 10, "minPoints": 10, "capPoints": 150}'::jsonb)
on conflict (key) do nothing;

-- 自我檢查：應回傳 1 列，費率為 10 / 10 / 150（或管理員改過的值）。
select key,
       value ->> 'ratePer1000Tokens' as rate_per_1000_tokens,
       value ->> 'minPoints' as min_points,
       value ->> 'capPoints' as cap_points
from public.system_settings
where key = 'feature_ai_token_pricing';
