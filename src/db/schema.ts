import { pgTable, uuid, text, integer, boolean, timestamp, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("user"),
  status: text("status").notNull().default("active"),
  planId: uuid("plan_id"),
  /** 生日（月／日，不含年份；設好之後鎖一年，防每月改生日洗點數） */
  birthMonth: integer("birth_month"),
  birthDay: integer("birth_day"),
  birthdaySetAt: timestamp("birthday_set_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const plans = pgTable("plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  price: integer("price").notNull().default(0),
  monthlyCredits: integer("monthly_credits").notNull().default(50),
  dailyLimit: integer("daily_limit").notNull().default(20),
  maxFileSizeMb: integer("max_file_size_mb").notNull().default(50),
  maxBatch: integer("max_batch").notNull().default(3),
  canProMode: boolean("can_pro_mode").notNull().default(false),
  canAdvanced: boolean("can_advanced").notNull().default(false),
  priority: integer("priority").notNull().default(0),
  historyDays: integer("history_days").notNull().default(7),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  planId: uuid("plan_id").notNull().references(() => plans.id),
  status: text("status").notNull().default("active"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const creditWallets = pgTable("credit_wallets", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  balance: integer("balance").notNull().default(0),
  totalEarned: integer("total_earned").notNull().default(0),
  totalSpent: integer("total_spent").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const creditTransactions = pgTable("credit_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  amount: integer("amount").notNull(),
  balanceAfter: integer("balance_after").notNull(),
  jobId: uuid("job_id"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("idx_credit_tx_user").on(t.userId), index("idx_credit_tx_created").on(t.createdAt)]);

export const processingJobs = pgTable("processing_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  toolId: text("tool_id").notNull(),
  toolName: text("tool_name").notNull(),
  category: text("category").notNull(),
  status: text("status").notNull().default("queued"),
  inputNames: jsonb("input_names").$type<string[]>().notNull().default([]),
  outputNames: jsonb("output_names").$type<string[]>().notNull().default([]),
  inputSize: integer("input_size").notNull().default(0),
  outputSize: integer("output_size").notNull().default(0),
  creditsCharged: integer("credits_charged").notNull().default(0),
  progress: integer("progress").notNull().default(0),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  engine: text("engine").notNull().default("browser"),
  params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (t) => [index("idx_jobs_user").on(t.userId), index("idx_jobs_status").on(t.status), index("idx_jobs_created").on(t.createdAt)]);

export const aiUsage = pgTable("ai_usage", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  toolId: text("tool_id").notNull(),
  model: text("model").notNull(),
  status: text("status").notNull().default("success"), // success | failed | rate_limited | error
  latencyMs: integer("latency_ms").notNull().default(0),
  inputBytes: integer("input_bytes").notNull().default(0),
  outputBytes: integer("output_bytes").notNull().default(0),
  creditsCharged: integer("credits_charged").notNull().default(0),
  // 文字 AI 用量計價（2026-12-15）：token 數只供後台查看，使用者介面不顯示。
  // 舊資料庫需跑 scripts/sql/ai-token-pricing.sql 補欄位；補上之前
  // logAiUsage 會自動退回不寫 token 欄位的 insert，主流程不受影響。
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  totalTokens: integer("total_tokens").notNull().default(0),
  usageEstimated: boolean("usage_estimated").notNull().default(false),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("idx_ai_usage_tool").on(t.toolId), index("idx_ai_usage_model").on(t.model), index("idx_ai_usage_created").on(t.createdAt), index("idx_ai_usage_user").on(t.userId)]);

export const aiModelConfig = pgTable("ai_model_config", {
  toolId: text("tool_id").primaryKey(),
  model: text("model").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  creditCost: integer("credit_cost").notNull().default(40),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userPresets = pgTable("user_presets", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  toolId: text("tool_id").notNull(),
  category: text("category").notNull(),
  params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const feedbackTickets = pgTable("feedback_tickets", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  ticketNo: text("ticket_no").notNull().unique(),
  title: text("title").notNull(),
  category: text("category").notNull(),
  content: text("content").notNull(),
  toolId: text("tool_id"),
  status: text("status").notNull().default("Received"),
  priority: text("priority").notNull().default("一般"),
  isAnonymous: boolean("is_anonymous").notNull().default(false),
  allowContact: boolean("allow_contact").notNull().default(true),
  adminReply: text("admin_reply"),
  assignee: text("assignee"),
  isImportant: boolean("is_important").notNull().default(false),
  isPublic: boolean("is_public").notNull().default(false),
  tags: text("tags").array().notNull().default([]),
  internalNote: text("internal_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const feedbackVotes = pgTable("feedback_votes", {
  id: uuid("id").defaultRandom().primaryKey(),
  ticketId: uuid("ticket_id").notNull().references(() => feedbackTickets.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("uq_feedback_vote").on(t.ticketId, t.userId)]);

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull().default("system"),
  title: text("title").notNull(),
  content: text("content").notNull(),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const announcements = pgTable("announcements", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  isPublished: boolean("is_published").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** 12 項新功能共用表（2026-12-06）：釘選工具、品牌包、每週任務完成紀錄、新手導覽進度。 */
export const pinnedTools = pgTable("pinned_tools", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  toolId: text("tool_id").notNull(),
  pinnedAt: timestamp("pinned_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("uq_pinned_tool").on(t.userId, t.toolId)]);

export const brandKits = pgTable("brand_kits", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  logoUrl: text("logo_url"),
  watermarkText: text("watermark_text"),
  watermarkPosition: text("watermark_position").notNull().default("bottom-right"),
  watermarkOpacity: integer("watermark_opacity").notNull().default(50),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const questCompletions = pgTable("quest_completions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  questId: text("quest_id").notNull(),
  weekKey: text("week_key").notNull(),
  pointsAwarded: integer("points_awarded").notNull().default(0),
  completedAt: timestamp("completed_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("uq_quest_completion").on(t.userId, t.questId, t.weekKey)]);

export const onboardingProgress = pgTable("onboarding_progress", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  completedSteps: jsonb("completed_steps").$type<string[]>().notNull().default([]),
  bonusClaimed: boolean("bonus_claimed").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  adminId: uuid("admin_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id"),
  details: text("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const processingTools = pgTable("processing_tools", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull().default(""),
  creditCost: integer("credit_cost").notNull().default(1),
  isEnabled: boolean("is_enabled").notNull().default(true),
  isMaintenance: boolean("is_maintenance").notNull().default(false),
  isAi: boolean("is_ai").notNull().default(false), // 標記是否為 AI 功能
  aiModel: text("ai_model").default("super-resolution-v1"), // 指定使用的 AI 模型
  maxFileSizeMb: integer("max_file_size_mb").notNull().default(25),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const legalAcceptances = pgTable("legal_acceptances", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  docType: text("doc_type").notNull(),
  version: text("version").notNull().default("1.0"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).defaultNow().notNull(),
});

export const dailyCheckins = pgTable("daily_checkins", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  checkinDate: text("checkin_date").notNull(),
  pointsAwarded: integer("points_awarded").notNull().default(10),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("uq_daily_checkin").on(t.userId, t.checkinDate)]);

/** 生日月禮物領取紀錄：每帳號每年只能領一次（uq_birthday_claim 強制） */
export const birthdayClaims = pgTable("birthday_claims", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  year: integer("year").notNull(),
  pointsAwarded: integer("points_awarded").notNull().default(0),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("uq_birthday_claim").on(t.userId, t.year)]);

/** 生日當天特惠使用次數：每帳號每天（台北日期）最多 5 次，全站工具上限 10 點 */
export const birthdayDayUses = pgTable("birthday_day_uses", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  birthdayDate: text("birthday_date").notNull(),
  useCount: integer("use_count").notNull().default(0),
}, (t) => [uniqueIndex("uq_birthday_day_use").on(t.userId, t.birthdayDate)]);

/** 節慶禮物領取紀錄：每帳號每活動只能領一次（uq_gift_claim 強制） */
export const giftClaims = pgTable("gift_claims", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  eventKey: text("event_key").notNull().default("christmas-2026"),
  choice: text("choice").notNull(), // fixed | chance
  rewardLabel: text("reward_label").notNull(),
  pointsAwarded: integer("points_awarded").notNull().default(0),
  planSlug: text("plan_slug"), // professional | ultimate（null = 未送會員）
  planDays: integer("plan_days"), // null = 永久
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("uq_gift_claim").on(t.userId, t.eventKey), index("idx_gift_claims_created").on(t.createdAt)]);

/**
 * 限時會員授權：禮物贈送的 PRO / ULTIMATE 以此表疊加在 users.planId 之上，
 * getCurrentUser 只採計未到期的授權（expiresAt 為 NULL = 永久），到期自動失效，
 * 不影響使用者原本付費方案。優先順序以 plans.priority 取最高者。
 */
export const planGrants = pgTable("plan_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  planId: uuid("plan_id").notNull().references(() => plans.id),
  source: text("source").notNull().default("christmas_gift"),
  expiresAt: timestamp("expires_at", { withTimezone: true }), // NULL = 永久
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("idx_plan_grants_user").on(t.userId)]);

export const referrals = pgTable("referrals", {
  id: uuid("id").defaultRandom().primaryKey(),
  inviterId: uuid("inviter_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  inviteeId: uuid("invitee_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  inviteCode: text("invite_code").notNull(),
  status: text("status").notNull().default("completed"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  type: text("type").notNull().default("custom"), // free_trial | discount | bonus_grant | banner
  discountPercent: integer("discount_percent").notNull().default(0), // 0-100
  bonusCredits: integer("bonus_credits").notNull().default(0),
  bannerMessage: text("banner_message"),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const redeemCodes = pgTable("redeem_codes", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  credits: integer("credits").notNull().default(50),
  maxUses: integer("max_uses").notNull().default(0), // 0 = unlimited
  usedCount: integer("used_count").notNull().default(0),
  description: text("description").notNull().default(""),
  isActive: boolean("is_active").notNull().default(true),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userRedemptions = pgTable("user_redemptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeId: uuid("code_id").notNull().references(() => redeemCodes.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  credits: integer("credits").notNull(),
  redeemedAt: timestamp("redeemed_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("uq_user_code_redemption").on(t.userId, t.codeId)]);

/**
 * 活動排程（2026-12-05）：管理員在「排程管理」自訂的活動時間表。
 * 執行模型是「看時間自動算」——沒有背景程式：每次載入時由伺服器
 * 對照現在時間算出哪些排程正在進行中（Render 免費版會睡覺，真的
 * 背景排程跑不起來，這個模型才可靠）。startAt / endAt 存 UTC，
 * 管理員輸入的是台北牆上時間（UTC+8，台灣無日光節約）。
 * type: theme（主題切換）| banner（宣傳橫幅）| gift（禮物活動窗口）
 *       | redeem（兌換代碼啟用窗口）| announcement（公告上架窗口）。
 * payload 依 type 而定，見 src/lib/schedules.ts 的 parseSchedulePayload。
 */
export const schedules = pgTable("schedules", {
  id: uuid("id").defaultRandom().primaryKey(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  startAt: timestamp("start_at", { withTimezone: true }).notNull(),
  endAt: timestamp("end_at", { withTimezone: true }).notNull(),
  isEnabled: boolean("is_enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("idx_schedules_type").on(t.type), index("idx_schedules_window").on(t.startAt, t.endAt)]);
