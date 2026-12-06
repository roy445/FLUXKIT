-- FLUXKIT 12 項新功能（2026-12-06）：釘選工具、品牌包、每週任務、新手導覽的資料表 + 管理員設定預設值
-- 目標：Supabase（FLUXKIT 專案）SQL Editor → 貼上整段執行。
-- 本機開發跑 npm run db:push 也會建表（schema.ts 已同步），但線上資料庫不會自動跟著改，這支 SQL 才是線上生效的步驟。
-- 冪等：表和設定都用 IF NOT EXISTS / ON CONFLICT DO NOTHING，重複執行不會報錯、不會蓋掉管理員改過的值。
-- 執行後請跑最後的 SELECT 確認：4 張新表 + 12 個 feature_ 開頭的設定都存在。

-- 1. 釘選工具：每帳號每工具只能釘一次
CREATE TABLE IF NOT EXISTS public.pinned_tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  tool_id text NOT NULL,
  pinned_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_pinned_tool UNIQUE (user_id, tool_id)
);

-- 2. 品牌包：每帳號一組（logo 連結、浮水印文字／位置／透明度）
CREATE TABLE IF NOT EXISTS public.brand_kits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  logo_url text,
  watermark_text text,
  watermark_position text NOT NULL DEFAULT 'bottom-right',
  watermark_opacity integer NOT NULL DEFAULT 50,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. 每週任務完成紀錄：每帳號每任務每週只能領一次
CREATE TABLE IF NOT EXISTS public.quest_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  quest_id text NOT NULL,
  week_key text NOT NULL,
  points_awarded integer NOT NULL DEFAULT 0,
  completed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_quest_completion UNIQUE (user_id, quest_id, week_key)
);

-- 4. 新手導覽進度：每帳號一列（已完成的步驟、獎勵是否領過）
CREATE TABLE IF NOT EXISTS public.onboarding_progress (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  completed_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  bonus_claimed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. 12 項功能的管理員設定預設值（已存在的不會被蓋掉）
INSERT INTO public.system_settings (key, value) VALUES
  ('feature_quick_search', '{"enabled": true}'::jsonb),
  ('feature_mobile_points_chip', '{"enabled": true}'::jsonb),
  ('feature_jobs_list', '{"enabled": true, "retentionDays": 30}'::jsonb),
  ('feature_onboarding', '{"enabled": true, "bonusPoints": 0, "steps": ["upload", "checkin", "ai_tool"]}'::jsonb),
  ('feature_pinned_tools', '{"enabled": true, "maxPins": 8}'::jsonb),
  ('feature_social_presets', '{"enabled": true, "presets": [{"id": "ig_post", "name": "IG 貼文", "width": 1080, "height": 1080, "active": true}, {"id": "ig_story", "name": "IG 限時動態", "width": 1080, "height": 1920, "active": true}, {"id": "yt_cover", "name": "YouTube 封面", "width": 1280, "height": 720, "active": true}, {"id": "yt_shorts", "name": "YouTube Shorts", "width": 1080, "height": 1920, "active": true}]}'::jsonb),
  ('feature_subtitle_translation', '{"enabled": true, "pricePoints": 10, "model": "nvidia/nemotron-3.5-bolt-e4b"}'::jsonb),
  ('feature_quests', '{"enabled": true, "quests": [{"id": "quest_tools_3", "title": "多才多藝", "description": "本週使用 3 種不同工具", "condition": {"type": "distinct_tools", "count": 3}, "rewardPoints": 20, "active": true}, {"id": "quest_checkin_3", "title": "天天報到", "description": "本週簽到 3 天", "condition": {"type": "checkin_days", "count": 3}, "rewardPoints": 20, "active": true}, {"id": "quest_jobs_5", "title": "效率達人", "description": "本週完成 5 個任務", "condition": {"type": "jobs_completed", "count": 5}, "rewardPoints": 30, "active": true}]}'::jsonb),
  ('feature_job_notifications', '{"enabled": true}'::jsonb),
  ('feature_brand_kit', '{"enabled": true}'::jsonb),
  ('feature_annual_billing', '{"enabled": true, "monthsCharged": 10, "priceIds": {"professional": "", "ultimate": ""}}'::jsonb),
  ('feature_credit_packs', '{"enabled": true, "packs": [{"id": "pack_100", "points": 100, "priceTwd": 49, "stripePriceId": "", "active": true}, {"id": "pack_500", "points": 500, "priceTwd": 199, "stripePriceId": "", "active": true}, {"id": "pack_1000", "points": 1000, "priceTwd": 349, "stripePriceId": "", "active": true}]}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 驗證：4 張新表應存在；12 個設定應存在（各 1 列）。
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('pinned_tools', 'brand_kits', 'quest_completions', 'onboarding_progress')
ORDER BY table_name;
SELECT key FROM public.system_settings
WHERE key LIKE 'feature\_%' ORDER BY key;
