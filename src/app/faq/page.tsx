import Link from "next/link";
export default function FaqPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-16">
      <h1 className="text-3xl font-black">常見問題 FAQ</h1>
      <div className="mt-8 space-y-3">
        {[["FLUXKIT 支援哪些格式？", "圖片 JPG/PNG/WebP/GIF/BMP、影片 MP4/MOV/WebM、PDF、音訊 MP3/WAV/OGG、文件 XLSX/CSV/JSON/XML/TXT、ZIP。實際支援以各工具頁面標示為準。"], ["需要註冊嗎？", "訪客可試用，登入後可記錄歷史、儲存預設並以點數計費。註冊即贈 50 點。"], ["Professional Mode 有何不同？", "提供更多真正生效的進階參數（如 CRF、位元率、品質、尺寸、浮水印細節），且參數會傳入實際引擎。"], ["如何退款？", "任務失敗自動退回點數。會員退款政策請見使用條款。"], ["檔案安全嗎？", "處理在瀏覽器端完成，不上傳第三方。密碼以 scrypt 雜湊儲存。"]].map(([q, a]) => (
          <details key={q} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><summary className="cursor-pointer font-bold">{q}</summary><p className="mt-2 text-sm text-[#64748B]">{a}</p></details>
        ))}
      </div>
      <Link href="/help" className="mt-6 inline-block text-[#F59E0B] underline">前往幫助中心</Link>
    </div>
  );
}
