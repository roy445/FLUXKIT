"use client";
import { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { TOOLS, CATEGORY_LABEL, type ToolCategory } from "@/lib/tools";
import { isEarlyAccessActive } from "@/lib/membership";
import { PinButton } from "@/components/PinButton";
import { ArrowRight, Sparkles } from "lucide-react";

const CATS: ToolCategory[] = ["image", "video", "pdf", "audio", "document", "file"];

export function ToolTabs() {
  const [cat, setCat] = useState<ToolCategory>("image");
  const list = TOOLS.filter((t) => t.category === cat);

  return (
    <div>
      <div className="flex flex-wrap justify-center gap-2">
        {CATS.map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={`relative min-h-11 rounded-full px-5 py-2.5 text-sm font-black transition ${
              cat === c
                ? "text-white shadow-md shadow-[#0284C7]/20"
                : "border-2 border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0284C7] hover:text-[#0284C7]"
            }`}
          >
            {cat === c && (
              <motion.span
                layoutId="tab-pill"
                className="absolute inset-0 rounded-full bg-[#0284C7]"
                transition={{ type: "spring", stiffness: 450, damping: 32 }}
              />
            )}
            <span className="relative z-10">{CATEGORY_LABEL[c]}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={cat}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.3 }}
          className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {list.map((t, i) => {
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
                      {isEarlyAccessActive(t.earlyAccessUntil) && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-black tracking-wider text-amber-800">
                          ULTIMATE 搶先體驗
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
                    <>
                      <span className="inline-flex items-center gap-1.5 text-sm font-black text-[#0284C7] group-hover:translate-x-1 transition-transform">
                        開始使用 <ArrowRight className="h-4 w-4" />
                      </span>
                      <PinButton toolId={t.id} />
                    </>
                  )}
                </div>
              </>
            );
            const cardCls =
              "card-hover group relative flex h-full flex-col justify-between rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm transition active:scale-[0.98]";
            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04, duration: 0.35 }}
              >
                {t.comingSoon ? (
                  <div className={cardCls}>{cardBody}</div>
                ) : (
                  <Link href={`/tools/${t.category}/${t.id}`} className={cardCls}>
                    {cardBody}
                  </Link>
                )}
              </motion.div>
            );
          })}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
