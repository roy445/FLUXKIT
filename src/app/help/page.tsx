import Link from "next/link";
export default function HelpPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-16">
      <h1 className="text-3xl font-black">幫助中心</h1>
      <div className="mt-8 space-y-4">
        {[["如何開始處理？", "進入任一工具分類，拖放檔案，選擇 Basic / Professional 模式，查看點數預估後點擊開始處理。"], ["影片處理很慢？", "FFmpeg.wasm 首次需下載約 30MB 核心，之後依影片長度編碼。建議使用較短片段或較低解析度。"], ["點數不足怎麼辦？", "Free 每月 50 點，Professional 每月 600 點。可至會員中心查看流水，或聯繫管理員手動補點。"], ["檔案會被保存嗎？", "不會。處理在瀏覽器端完成，僅任務元數據記錄於資料庫。"], ["如何儲存預設？", "在工具工作區右側「我的預設」輸入名稱儲存，下次點擊即可套用。"], ["遇到錯誤？", "請至意見回饋中心提交 Bug 回報，並附上工具名稱與錯誤訊息。"]].map(([q, a]) => (
          <details key={q} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><summary className="cursor-pointer font-bold">{q}</summary><p className="mt-2 text-sm text-[#64748B]">{a}</p></details>
        ))}
        <Link href="/dashboard/feedback" className="inline-block rounded-xl bg-[#F59E0B] px-5 py-3 font-bold text-[#FFFDF5]">前往意見回饋</Link>
      </div>
    </div>
  );
}
