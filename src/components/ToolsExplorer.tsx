"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { TOOLS, CATEGORY_LABEL } from "@/lib/tools";
import { Search, ArrowRight, Sparkles } from "lucide-react";

export function ToolsExplorer({ initialQuery = "" }: { initialQuery?: string }) {
  const [q, setQ] = useState(initialQuery);
  const [cat, setCat] = useState("all");

  const filtered = useMemo(
    () =>
      TOOLS.filter(
        (t) =>
          (cat === "all" || t.category === cat) &&
          (t.name.toLowerCase().includes(q.toLowerCase()) || t.description.toLowerCase().includes(q.toLowerCase()))
      ),
    [q, cat]
  );

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#475569]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜尋需要的工具，例如：格式轉換、壓縮、4K、浮水印…"
            className="w-full rounded-2xl border-2 border-[#E2E8F0] bg-white py-3 pl-10 pr-4 text-sm font-medium text-[#0F172A] outline-none transition focus:border-[#0284C7] focus:ring-4 focus:ring-[#0284C7]/10"
          />
        </div>
        <select
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          className="rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-3 text-sm font-bold text-[#0F172A] outline-none transition focus:border-[#0284C7]"
        >
          <option value="all">全部分類 ({TOOLS.length})</option>
          <option value="image">圖片工具</option>
          <option value="video">影片工具</option>
          <option value="pdf">PDF 工具</option>
          <option value="audio">音訊工具</option>
          <option value="document">文件工具</option>
          <option value="converter">格式轉換</option>
          <option value="file">檔案工具</option>
        </select>
      </div>

      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm font-bold text-[#475569]">
          共 <span className="text-[#0284C7] font-black">{filtered.length}</span> 個工具
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((t) => {
          // 即將推出的工具不給「開始使用」連結：卡片不可點，底部顯示
          // 「即將推出」（P6——未開放的功能不能像可用工具一樣承諾開始使用）。
          const cardBody = (
            <>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-black text-[#0284C7]">
                    <Sparkles className="h-3 w-3" />
                    {CATEGORY_LABEL[t.category]}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {t.isAi && (
                      <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-violet-700">
                        AI
                      </span>
                    )}
                    {t.requiresPro && (
                      <span className="badge-pro rounded-full px-2.5 py-0.5 text-[10px] font-black tracking-wider">
                        PRO 旗艦
                      </span>
                    )}
                    {t.comingSoon && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-amber-700">
                        即將推出
                      </span>
                    )}
                  </span>
                </div>
                <h3 className="mt-2.5 text-base font-black text-[#0F172A] group-hover:text-[#0284C7] transition-colors">
                  {t.name}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#334155] line-clamp-2">
                  {t.description}
                </p>
              </div>

              <div className="mt-5 pt-3 border-t border-[#F1F5F9] flex items-center justify-between">
                {t.comingSoon ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-black text-amber-700">
                    即將推出
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm font-black text-[#0284C7] group-hover:translate-x-1 transition-transform">
                    開始使用 <ArrowRight className="h-4 w-4" />
                  </span>
                )}
              </div>
            </>
          );
          const cardCls =
            "card-hover group relative flex flex-col justify-between rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm transition active:scale-[0.98]";
          return t.comingSoon ? (
            <div key={t.id} className={cardCls}>
              {cardBody}
            </div>
          ) : (
            <Link key={t.id} href={`/tools/${t.category}/${t.id}`} className={cardCls}>
              {cardBody}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
