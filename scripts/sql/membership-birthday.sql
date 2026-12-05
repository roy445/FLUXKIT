// 會員制：生日欄位與生日禮領取紀錄（2026-12-05）
//
// 為什麼要跑這支 SQL：本地開發用 `npm run db:push` 就會自動建表，
// 但線上資料庫（Supabase）不會跟著程式碼自動改；這支 SQL 才是讓線上真正生效的步驟。
// 執行方式：Supabase Dashboard → SQL Editor → 貼上整段執行。
// 執行後請跑最後的 SELECT 確認：users 多了 3 個欄位、兩張新表各 1 列（0 列也算建好，重點是表存在）。

-- 1. users 表加生日欄位（月／日，不含年份；birthday_set_at 設好後鎖一年）
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS birth_month integer;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS birth_day integer;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS birthday_set_at timestamptz;

-- 2. 生日月禮物領取紀錄：每帳號每年只能領一次
CREATE TABLE IF NOT EXISTS public.birthday_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  year integer NOT NULL,
  points_awarded integer NOT NULL DEFAULT 0,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_birthday_claim UNIQUE (user_id, year)
);

-- 3. 生日當天特惠使用次數：每帳號每天（台北日期）最多 5 次
CREATE TABLE IF NOT EXISTS public.birthday_day_uses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  birthday_date text NOT NULL,
  use_count integer NOT NULL DEFAULT 0,
  CONSTRAINT uq_birthday_day_use UNIQUE (user_id, birthday_date)
);

-- 驗證：users 應有 birth_month / birth_day / birthday_set_at 三欄；
-- 兩張新表應存在（各 0 列是正常的，表示還沒人領過）。
SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'users'
  AND column_name IN ('birth_month', 'birth_day', 'birthday_set_at')
ORDER BY column_name;
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_name IN ('birthday_claims', 'birthday_day_uses')
ORDER BY table_name;
