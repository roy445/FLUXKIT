export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-16">
      <h1 className="text-3xl font-black">隱私政策 Privacy Policy</h1>
      <div className="mt-6 space-y-4 text-sm leading-relaxed text-[#64748B]">
        <p>收集資料：帳號 Email、名稱、密碼雜湊、任務元數據（工具、檔名、大小、狀態、點數）、預設、回饋、通知。</p>
        <p>上傳檔案處理：所有處理引擎在瀏覽器端執行，原始檔案不會傳送至第三方伺服器，亦不存入公開靜態目錄。</p>
        <p>儲存位置：PostgreSQL 資料庫（任務元數據）。檔案內容不持久化儲存。</p>
        <p>保留期間：Free 歷史 7 天，Professional 365 天（可由管理後台調整）。</p>
        <p>刪除資料：使用者可至設定要求刪除帳號資料；管理員可停權帳號。</p>
        <p>第三方服務：FFmpeg.wasm 核心自 unpkg CDN 載入（僅程式碼，不傳輸使用者檔案）。</p>
      </div>
    </div>
  );
}
