-- FLUXKIT 聖誕禮物活動：新增資料表
-- 執行方式（二選一）：
--   1. 在 Supabase SQL Editor 貼上執行（建議）
--   2. 本機跑 npm run db:push（drizzle-kit 會比對 schema.ts 自動建表）
-- 冪等：已建過的表不會重複建立，可重複執行。

CREATE TABLE IF NOT EXISTS "gift_claims" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "event_key" text DEFAULT 'christmas-2026' NOT NULL,
  "choice" text NOT NULL,
  "reward_label" text NOT NULL,
  "points_awarded" integer DEFAULT 0 NOT NULL,
  "plan_slug" text,
  "plan_days" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "uq_gift_claim" UNIQUE ("user_id", "event_key")
);
CREATE INDEX IF NOT EXISTS "idx_gift_claims_created" ON "gift_claims" ("created_at");

CREATE TABLE IF NOT EXISTS "plan_grants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "plan_id" uuid NOT NULL REFERENCES "plans"("id"),
  "source" text DEFAULT 'christmas_gift' NOT NULL,
  "expires_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_plan_grants_user" ON "plan_grants" ("user_id");
