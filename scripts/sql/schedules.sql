-- 活動排程表（2026-12-05）
-- 管理員在「排程管理」自訂的活動時間表：主題切換、宣傳橫幅、禮物活動、
-- 兌換代碼、公告上架。執行模型是「看時間自動算」——沒有背景程式，
-- 每次載入時由伺服器對照現在時間算出哪些排程正在進行中。
-- start_at / end_at 存 UTC；管理員輸入的是台北牆上時間（UTC+8）。
--
-- 執行方式：Supabase Dashboard → SQL Editor → 貼上整段執行。
-- （本機開發跑 npm run db:push 也會建立此表。）
-- 執行後請跑最後的 SELECT 確認表已建立。

CREATE TABLE IF NOT EXISTS public.schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL,
  title text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_schedules_type ON public.schedules (type);
CREATE INDEX IF NOT EXISTS idx_schedules_window ON public.schedules (start_at, end_at);

SELECT 'schedules table ready' AS result, count(*) AS rows FROM public.schedules;
