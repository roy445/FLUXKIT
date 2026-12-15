// AI 工具設定：哪些工具可用哪個 NVIDIA 模型、是否啟用、收多少點。
// 預設值寫在程式碼（新安裝直接可用）；管理員可在 /admin/ai-usage 覆寫，
// 覆寫值存於 ai_model_config 資料表，db:push 同步後由 seed.ts 寫入預設。

import { db } from "@/db";
import { aiModelConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { NvidiaModelId } from "./nvidia";

export type AiToolId = "img-upscale" | "img-repair" | "img-bgremove" | "img-ocr" | "img-generate" | "img-outpaint" | "img-object-remove" | "img-colorize" | "img-style";

export interface AiToolConfig {
  toolId: AiToolId;
  /** 預設模型（管理員可於後台切換為 allowedModels 內的任一模型） */
  defaultModel: NvidiaModelId;
  allowedModels: NvidiaModelId[];
  enabled: boolean;
  /** 固定價點數；tokenPricing 為 true 時不使用（依實際用量計算） */
  creditCost: number;
  /** 依實際用量計價（AI OCR）：費率在 /admin/features 第 44 區調整 */
  tokenPricing?: boolean;
  /** 給使用者的誠實說明（顯示於工具頁） */
  note: string;
}

export const AI_TOOL_DEFAULTS: Record<AiToolId, AiToolConfig> = {
  "img-upscale": {
    toolId: "img-upscale",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 60,
    note: "AI 增強：由 AI 生成式模型重繪細節後再插值放大。細節是 AI 生成的估算，不是無損還原，也不是真正的超解析度。",
  },
  "img-repair": {
    toolId: "img-repair",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 50,
    note: "AI 修復：由 AI 生成式模型依提示重繪遮罩區域。適合小範圍修復；大範圍或複雜場景可能出現不自然的生成內容。",
  },
  "img-bgremove": {
    toolId: "img-bgremove",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 40,
    note: "AI 輔助去背：由 AI 將主體重繪於純白背景，再以本地色度鍵轉為透明。不是 AI 影像分割去背；複雜背景或毛髮邊緣效果有限。",
  },
  "img-ocr": {
    toolId: "img-ocr",
    defaultModel: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    allowedModels: ["nvidia/nemotron-3.5-super-vl-120b-a12b"],
    enabled: true,
    creditCost: 30,
    tokenPricing: true,
    note: "AI OCR：由 AI 雲端模型辨識圖片文字，繁中與英文皆可，點數依實際用量計算。手寫字或模糊圖片辨識率會下降。",
  },
  "img-outpaint": {
    toolId: "img-outpaint",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 50,
    note: "AI 擴圖：延伸區域由 AI 生成，原圖部分保持原樣；生成內容可能與原場景不完全銜接。照片會傳送至 AI 服務處理。",
  },
  "img-object-remove": {
    toolId: "img-object-remove",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 50,
    note: "AI 物件移除：圈選區域由 AI 生成填補背景，未圈選區域保持原圖。填補內容是 AI 生成的估算，可能與周圍不完全銜接。照片會傳送至 AI 服務處理。",
  },
  "img-colorize": {
    toolId: "img-colorize",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 50,
    note: "AI 上色：色彩由 AI 依場景估算，不是照片原本的顏色；細節可能與原照略有差異。照片會傳送至 AI 服務處理。",
  },
  "img-style": {
    toolId: "img-style",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 50,
    note: "AI 風格轉換：整張照片由 AI 依所選風格重繪，細節與人臉可能與原照不同。照片會傳送至 AI 服務處理。",
  },
  "img-generate": {
    toolId: "img-generate",
    defaultModel: "black-forest-labs/flux.2-klein-4b",
    allowedModels: ["black-forest-labs/flux.2-klein-4b"],
    enabled: true,
    creditCost: 40,
    note: "AI 文生圖：由 AI 依文字描述生成圖片。生成內容由 AI 即時產生，請勿用於冒充真實照片或侵權用途。",
  },
};

export const AI_TOOL_IDS = Object.keys(AI_TOOL_DEFAULTS) as AiToolId[];

export function isAiToolId(id: string): id is AiToolId {
  return (AI_TOOL_IDS as string[]).includes(id);
}

export interface ResolvedAiConfig {
  toolId: AiToolId;
  model: NvidiaModelId;
  enabled: boolean;
  /** 固定價點數；tokenPricing 為 true 時不使用（依實際用量計算） */
  creditCost: number;
  /** 依實際用量計價（AI OCR）：費率在 /admin/features 第 44 區調整 */
  tokenPricing?: boolean;
  note: string;
  allowedModels: NvidiaModelId[];
}

/**
 * 讀取工具的 AI 設定：資料表覆寫優先，否則用程式內預設。
 * 資料表裡的 model 若不在 allowedModels 內（例如已下架的舊模型），
 * 一律退回程式預設——舊設定列不會讓工具繼續呼叫死掉的端點。
 * （2026-12-15 舊圖片模型下架事件即靠此守門，部署後不需先跑 SQL。）
 */
export async function getAiConfig(toolId: AiToolId): Promise<ResolvedAiConfig> {
  const def = AI_TOOL_DEFAULTS[toolId];
  try {
    const rows = await db.select().from(aiModelConfig).where(eq(aiModelConfig.toolId, toolId)).limit(1);
    const row = rows[0];
    if (row) {
      const model = (row.model as NvidiaModelId) || def.defaultModel;
      return {
        toolId,
        model: def.allowedModels.includes(model) ? model : def.defaultModel,
        enabled: row.enabled,
        creditCost: row.creditCost,
        tokenPricing: Boolean(def.tokenPricing),
        note: def.note,
        allowedModels: def.allowedModels,
      };
    }
  } catch {
    // 資料表尚未建立（db:push 前）時直接用預設，不讓工具頁面壞掉
  }
  return {
    toolId,
    model: def.defaultModel,
    enabled: def.enabled,
    creditCost: def.creditCost,
    tokenPricing: Boolean(def.tokenPricing),
    note: def.note,
    allowedModels: def.allowedModels,
  };
}

/** 全部 AI 工具的設定（供管理後台一次讀取）。 */
export async function listAiConfigs(): Promise<ResolvedAiConfig[]> {
  const out: ResolvedAiConfig[] = [];
  for (const id of AI_TOOL_IDS) out.push(await getAiConfig(id));
  return out;
}
