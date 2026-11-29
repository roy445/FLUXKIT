"use client";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown } from "lucide-react";

const FAQS: [string, string][] = [
  ["FLUXKIT 是什麼？", "FLUXKIT 是 ALL-IN-ONE FILE & MEDIA STUDIO，讓你透過單一網站完成圖片、影片、PDF、音訊與文件的轉換、編輯、壓縮、合併與批次處理。"],
  ["檔案會被上傳到伺服器嗎？", "不會。所有處理引擎（Canvas、FFmpeg.wasm、pdf-lib、SheetJS、JSZip）都在你的瀏覽器中執行，原始檔案不會傳送至第三方伺服器。"],
  ["點數如何計算？", "處理前會顯示預估成本，成功才正式扣點，失敗自動退款。Free 每月 50 點，Professional 每月 600 點。"],
  ["Professional Mode 有什麼不同？", "提供更多真正生效的進階參數（CRF、位元率、品質、尺寸、浮水印細節等），且參數會傳入實際引擎，並支援自訂預設與更大批次。"],
  ["影片處理需要多久？", "FFmpeg.wasm 首次需下載約 30MB 核心，之後依影片長度編碼。建議使用較短片段以獲得更快體驗。"],
  ["如何升級會員？", "至會員方案頁面選擇 Professional，目前由管理員手動開通；正式金流上線後將透過 Stripe Webhook 驗證開通。"],
];

export function FaqAccordion() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="space-y-3">
      {FAQS.map(([q, a], i) => (
        <div key={q} className="overflow-hidden rounded-2xl border border-[#FDE68A] bg-[#FFFFFF]">
          <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between p-5 text-left font-bold">
            {q}
            <motion.span animate={{ rotate: open === i ? 180 : 0 }} transition={{ duration: 0.3 }}><ChevronDown className="h-5 w-5 text-[#F59E0B]" /></motion.span>
          </button>
          <AnimatePresence initial={false}>
            {open === i && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
                <p className="px-5 pb-5 text-sm leading-relaxed text-[#64748B]">{a}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}
