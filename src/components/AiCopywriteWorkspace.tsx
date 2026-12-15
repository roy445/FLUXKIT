// AI 文案產生工作區（專用）：主題 + 類型 + 語氣 + 長度 → AI 生成文案。
// 生成在伺服器端（/api/ai/copywrite），成功才扣點、失敗不扣點；
// 結果可編輯、複製、下載 TXT，不滿意可重新生成（每次生成各扣一次）。
// 主題文字會傳送至 AI 服務處理，介面上明講。
"use client";
import { useState } from "react";
import { PenLine, Copy, Check, Download, RefreshCw, Sparkles } from "lucide-react";
import { getTool } from "@/lib/tools";
import {
  COPYWRITE_TYPES,
  COPYWRITE_TONES,
  COPYWRITE_LENGTHS,
  COPYWRITE_MAX_TOPIC_CHARS,
  type CopywriteType,
  type CopywriteTone,
  type CopywriteLength,
} from "@/lib/document-tools";
import { downloadBlob } from "@/lib/download";
import {
  useToolPricing,
  ErrorBox,
  DisabledBox,
  RunButton,
  ChipGroup,
  inputCls,
  labelCls,
} from "./image-tool-shared";
import {
  useTokenEstimate,
  useAiTokenMinPoints,
  TokenEstimateLine,
  ActualPointsLine,
} from "./token-pricing-ui";

const TOOL = getTool("doc-ai-copy")!;

export function AiCopywriteWorkspace() {
  const pricing = useToolPricing("aiCopywrite", 10);
  const minPoints = useAiTokenMinPoints();

  const [topic, setTopic] = useState("");
  const [type, setType] = useState<CopywriteType>("social");
  const [tone, setTone] = useState<CopywriteTone>("lively");
  const [length, setLength] = useState<CopywriteLength>("medium");
  const [customInstruction, setCustomInstruction] = useState("");
  const [result, setResult] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [generatedCount, setGeneratedCount] = useState(0);
  const [actualPoints, setActualPoints] = useState<number | null>(null);
  const estimate = useTokenEstimate(
    topic.trim()
      ? { kind: "copywrite", topic, customInstruction, type, length }
      : null,
  );
  const estimateLabel = estimate ? `預估約 ${estimate.estimatedPoints} 點` : `${minPoints} 點起`;

  async function onGenerate() {
    if (!pricing.me) {
      setError("請先登入帳號再使用這個工具");
      return;
    }
    if (!topic.trim()) {
      setError("請先輸入文案主題，例如「新開的咖啡店」");
      return;
    }
    if (type === "custom" && !customInstruction.trim()) {
      setError("自訂類型請填寫需求，例如「寫一封邀請函開頭」");
      return;
    }
    if (estimate && pricing.me.balance < estimate.estimatedPoints) {
      setError(`點數不足：預估約 ${estimate.estimatedPoints} 點，目前餘額 ${pricing.me.balance} 點`);
      return;
    }
    setError("");
    setCopied(false);
    setGenerating(true);
    try {
      const res = await fetch("/api/ai/copywrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, type, tone, length, customInstruction }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        text?: string;
        error?: string;
        creditsCharged?: number;
        balance?: number;
      };
      if (!res.ok || !data.text) {
        throw new Error(data.error ?? "AI 文案產生失敗，請稍後再試（沒有扣點）");
      }
      setResult(data.text);
      setActualPoints(typeof data.creditsCharged === "number" ? data.creditsCharged : null);
      setGeneratedCount((c) => c + 1);
      if (typeof data.balance === "number") {
        pricing.setMe((m) => (m ? { ...m, balance: data.balance as number } : m));
      } else if (typeof data.creditsCharged === "number") {
        pricing.setMe((m) => (m ? { ...m, balance: m.balance - (data.creditsCharged as number) } : m));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI 文案產生失敗，請稍後再試（沒有扣點）");
    } finally {
      setGenerating(false);
    }
  }

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("複製失敗，請手動選取文字複製");
    }
  }

  if (pricing.disabled) return <DisabledBox toolName={TOOL.name} />;

  return (
    <div className="space-y-5">
      <div className="flex gap-2.5 rounded-2xl border-2 border-sky-200 bg-sky-50 p-4 text-sm font-medium text-sky-900">
        <Sparkles className="h-5 w-5 shrink-0 text-sky-600" />
        <p>
          這是 AI 生成工具：主題文字會傳送至 AI 服務生成文案，成功才扣點、失敗不扣點。
          生成內容請檢查正確性後再使用。
        </p>
      </div>

      <div>
        <label className={labelCls} htmlFor="copywrite-topic">文案主題</label>
        <input
          id="copywrite-topic"
          data-testid="copywrite-topic"
          type="text"
          value={topic}
          maxLength={COPYWRITE_MAX_TOPIC_CHARS}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="例如：新開的咖啡店、手工皂禮盒、畢業典禮"
          className={`${inputCls} mt-2`}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <span className={labelCls}>文案類型</span>
          <div className="mt-2">
            <ChipGroup options={COPYWRITE_TYPES} value={type} onChange={setType} />
          </div>
        </div>
        <div>
          <span className={labelCls}>語氣</span>
          <div className="mt-2">
            <ChipGroup options={COPYWRITE_TONES} value={tone} onChange={setTone} />
          </div>
        </div>
        <div>
          <span className={labelCls}>長度</span>
          <div className="mt-2">
            <ChipGroup options={COPYWRITE_LENGTHS} value={length} onChange={setLength} />
          </div>
          {type === "title" && (
            <p className="mt-1.5 text-xs text-[#64748B]">標題固定給 5 個選項，不受長度影響。</p>
          )}
        </div>
      </div>

      {type === "custom" && (
        <div>
          <label className={labelCls} htmlFor="copywrite-custom">自訂需求</label>
          <textarea
            id="copywrite-custom"
            data-testid="copywrite-custom"
            value={customInstruction}
            onChange={(e) => setCustomInstruction(e.target.value)}
            rows={3}
            placeholder="例如：寫一封邀請函開頭，邀請朋友參加週六的開幕茶會"
            className="mt-2 w-full resize-y rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-3 text-sm leading-relaxed text-[#0F172A] outline-none focus:border-[#0284C7]"
          />
        </div>
      )}

      <ErrorBox message={error} />
      <TokenEstimateLine estimate={estimate} minPoints={minPoints} balance={pricing.me?.balance ?? null} />
      <RunButton running={generating} disabled={!topic.trim()} onClick={onGenerate}>
        <PenLine className="h-4 w-4" />
        {generating
          ? "AI 生成中…"
          : generatedCount > 0
            ? `重新生成（${estimateLabel}）`
            : `產生文案（${estimateLabel}）`}
      </RunButton>

      {result && (
        <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/50 p-5">
          <label className="text-sm font-black text-emerald-700" htmlFor="copywrite-result">
            生成結果（可直接編輯）
          </label>
          <textarea
            id="copywrite-result"
            data-testid="copywrite-result"
            value={result}
            onChange={(e) => setResult(e.target.value)}
            rows={8}
            className="mt-3 w-full resize-y rounded-2xl border-2 border-emerald-200 bg-white px-4 py-3 text-sm leading-relaxed text-[#0F172A] outline-none focus:border-emerald-500"
          />
          <p className="mt-1.5 text-xs text-[#64748B]">共 {result.length} 字</p>
          {actualPoints !== null && (
            <div className="mt-1.5">
              <ActualPointsLine points={actualPoints} />
            </div>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onCopy}
              className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white transition hover:bg-emerald-700"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "已複製" : "複製文案"}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBlob(new Blob([result], { type: "text/plain;charset=utf-8" }), "ai文案.txt")
              }
              className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border-2 border-emerald-600 bg-white px-4 py-2.5 text-sm font-black text-emerald-700 transition hover:bg-emerald-50"
            >
              <Download className="h-4 w-4" />
              下載 TXT
            </button>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={onGenerate}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-black text-[#334155] transition hover:border-[#0284C7] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${generating ? "animate-spin" : ""}`} />
            不滿意，重新生成（{estimateLabel}）
          </button>
        </div>
      )}
    </div>
  );
}
