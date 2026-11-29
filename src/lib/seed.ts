import { db } from "@/db";
import { plans, processingTools, users, creditWallets, creditTransactions, systemSettings, announcements, campaigns, redeemCodes } from "@/db/schema";
import { FESTIVAL_THEMES, type FestivalThemeKey } from "./festival";
import { eq } from "drizzle-orm";
import { hashPassword, grantCredits, assignPlan } from "./auth";
import { TOOLS } from "./tools";

let seeded = false;

async function syncTools() {
  for (const t of TOOLS) {
    await db
      .insert(processingTools)
      .values({
        id: t.id,
        name: t.name,
        category: t.category,
        description: t.description,
        creditCost: t.creditCost,
        isEnabled: true,
        isMaintenance: false,
        isAi: Boolean(t.isAi),
        aiModel: t.aiModel || null,
        maxFileSizeMb: 25,
      })
      .onConflictDoUpdate({
        target: processingTools.id,
        set: {
          creditCost: t.creditCost,
          name: t.name,
          description: t.description,
          isAi: Boolean(t.isAi),
          aiModel: t.aiModel || null,
          updatedAt: new Date(),
        },
      });
  }
}

export async function ensureSeed() {
  await syncTools();
  // 補上第三方案（已種子 DB 亦適用）
  const allPlans = await db.select().from(plans);
  if (!allPlans.some((pl) => pl.slug === "ultimate")) {
    await db.insert(plans).values({ slug: "ultimate", name: "Ultimate", price: 599, monthlyCredits: 2000, dailyLimit: 1000, maxFileSizeMb: 500, maxBatch: 50, canProMode: true, canAdvanced: true, priority: 20, historyDays: 365, isActive: true, sortOrder: 2 }).onConflictDoNothing();
  }

  // 補上初始活動項目 (可在管理後台直接一鍵開啟)
  const existingCampaigns = await db.select().from(campaigns);
  if (!existingCampaigns.length) {
    await db.insert(campaigns).values([
      {
        slug: "free-trial-all",
        title: "全站功能限時免費試用",
        description: "開啟後全站 50+ 工具全部免扣除點數 (0 點)，供會員盡情體驗！",
        type: "free_trial",
        discountPercent: 100,
        bannerMessage: "🎉【限時慶典】全站功能免費試用進行中，所有工具 0 點任您使用！",
        isActive: false,
      },
      {
        slug: "half-price-points",
        title: "全站點數半價優惠活動",
        description: "開啟後所有工作消耗點數一律 5 折結算，激勵創作！",
        type: "discount",
        discountPercent: 50,
        bannerMessage: "🔥【狂歡特惠】全站點數限時半價（50% OFF），創作省更多！",
        isActive: false,
      },
      {
        slug: "welcome-celebration",
        title: "新春大放送 / 節慶公告橫幅",
        description: "在全站首頁與頂部展示活動橫幅與最新營運好康。",
        type: "banner",
        bannerMessage: "✨ 歡迎使用 FLUXKIT，註冊立即送 50 點，點數永久累積不歸零！",
        isActive: true,
      },
    ]).onConflictDoNothing();
  }

  // 預設流通代碼（僅存入資料庫作為管理員流通種子，前端不會公開展示洩漏，只有管理員流通此代碼的使用者才能手動輸入兌換）
  const initialCirculationCodes = [
    { code: "VIP888", credits: 100, description: "管理員官方流通 VIP 特惠碼" },
    { code: "FLUXKIT2026", credits: 50, description: "官方宣傳專屬兌換碼" },
  ];
  for (const c of initialCirculationCodes) {
    await db
      .insert(redeemCodes)
      .values({
        code: c.code,
        credits: c.credits,
        description: c.description,
        isActive: true,
        maxUses: 0,
      })
      .onConflictDoNothing();
  }
  if (seeded) return;
  seeded = true;
  const existing = await db.select().from(plans).limit(1);
  if (!existing.length) {
    const [free] = await db.insert(plans).values({ slug: "free", name: "Free", price: 0, monthlyCredits: 50, dailyLimit: 20, maxFileSizeMb: 25, maxBatch: 3, canProMode: false, canAdvanced: false, priority: 0, historyDays: 7, isActive: true, sortOrder: 0 }).returning();
    const [pro] = await db.insert(plans).values({ slug: "professional", name: "Professional", price: 299, monthlyCredits: 600, dailyLimit: 200, maxFileSizeMb: 200, maxBatch: 20, canProMode: true, canAdvanced: true, priority: 10, historyDays: 365, isActive: true, sortOrder: 1 }).returning();
    await db.insert(plans).values({ slug: "ultimate", name: "Ultimate", price: 599, monthlyCredits: 2000, dailyLimit: 1000, maxFileSizeMb: 500, maxBatch: 50, canProMode: true, canAdvanced: true, priority: 20, historyDays: 365, isActive: true, sortOrder: 2 });
    for (const t of TOOLS) {
      await db.insert(processingTools).values({ id: t.id, name: t.name, category: t.category, description: t.description, creditCost: t.creditCost, isEnabled: true, isMaintenance: false, maxFileSizeMb: 25 }).onConflictDoNothing();
    }
    await db.insert(systemSettings).values([
      { key: "site_name", value: "FLUXKIT" },
      { key: "maintenance_mode", value: false },
      { key: "registration_enabled", value: true },
      { key: "file_retention_days", value: 7 },
    ]).onConflictDoNothing();
    await db.insert(announcements).values({ title: "歡迎使用 FLUXKIT", content: "所有檔案處理均在您的瀏覽器中完成，不會上傳至第三方伺服器。註冊即贈 50 點免費點數。", isPublished: true }).onConflictDoNothing();
    // demo + admin accounts
    const demoHash = hashPassword("Demo1234!");
    const [demo] = await db.insert(users).values({ email: "demo@fluxkit.local", passwordHash: demoHash, name: "Demo 使用者", role: "user", planId: pro.id }).returning();
    await db.insert(creditWallets).values({ userId: demo.id, balance: 600, totalEarned: 600 });
    await db.insert(creditTransactions).values({ userId: demo.id, type: "grant", amount: 600, balanceAfter: 600, note: "Professional 體驗點數" });
    await assignPlan(demo.id, pro.id);
    const adminHash = hashPassword("Admin1234!");
    const [admin] = await db.insert(users).values({ email: "admin@fluxkit.local", passwordHash: adminHash, name: "系統管理員", role: "admin", planId: pro.id }).returning();
    await db.insert(creditWallets).values({ userId: admin.id, balance: 600, totalEarned: 600 });
    await db.insert(creditTransactions).values({ userId: admin.id, type: "grant", amount: 600, balanceAfter: 600, note: "管理員初始點數" });
    await assignPlan(admin.id, pro.id);
    void free;
  }
}

export async function getSetting(key: string, fallback: unknown) {
  const rows = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
  return rows[0] ? (rows[0].value as unknown) : fallback;
}

export async function getActiveCampaignState() {
  const all = await db.select().from(campaigns).where(eq(campaigns.isActive, true));
  const isFreeTrial = all.some((c) => c.type === "free_trial");
  const discountCampaign = all.find((c) => c.type === "discount" && c.discountPercent > 0);
  const bannerCampaign = all.find((c) => c.bannerMessage || c.title);

  // 取得目前設定的節慶主題
  const festivalTheme = (await getSetting("festival_theme", "default")) as FestivalThemeKey;
  const festivalConfig = FESTIVAL_THEMES[festivalTheme] || FESTIVAL_THEMES.default;

  return {
    isFreeTrial,
    discountPercent: discountCampaign ? discountCampaign.discountPercent : 0,
    title: bannerCampaign?.title || festivalConfig.name,
    bannerMessage: bannerCampaign?.bannerMessage || festivalConfig.bannerMessage,
    festivalTheme,
    festivalConfig,
  };
}
