# FLUXKIT — ALL-IN-ONE FILE & MEDIA STUDIO
Everything You Need. One Powerful Workspace.

## 技術架構
- 前端：Next.js (App Router) + TypeScript + Tailwind CSS
- 資料庫：PostgreSQL + Drizzle ORM
- 處理引擎（瀏覽器端，真實運算）：
  - 圖片：Canvas 2D + exifr + 擴散式修復 + Chroma-Key 去背
  - 影片/音訊：FFmpeg.wasm（核心自 unpkg CDN 載入）
  - PDF：pdf-lib + pdf.js（重排/壓縮/轉圖/標註/簽名/OCR）
  - OCR：Tesseract.js（繁中/英文）
  - 文件：SheetJS + JSZip + jsPDF（DOCX/PPTX 轉 PDF）
  - 檔案：JSZip + Web Crypto (SHA-256)

## 本機啟動
1. 設定 DATABASE_URL（見 .env.example）
2. npx drizzle-kit push
3. npm run dev

## 預設帳號（首次啟動自動種子）
- Demo：demo@fluxkit.local / Demo1234!（Professional，600 點）
- Admin：admin@fluxkit.local / Admin1234!（管理員，600 點）

## 已完成
- 50+ 工具、會員/點數/任務/預設/回饋/通知/公告/管理後台、Basic/Pro 雙模式
- 圖片修復（遮罩塗抹/羽化/還原/重做/比對）、去背、OCR
- PDF 重排/壓縮/轉圖片/標註/簽名/OCR；加密透過 Stirling-PDF 代理（需 STIRLING_PDF_URL）
- DOCX/PPTX 轉 PDF、Office 資訊
- Stripe 金流架構：Checkout + Webhook 簽名驗證（需 STRIPE_* 環境變數，未設定時僅手動開通）
- 安全：Rate Limit、維護模式、法律同意紀錄、稽核日誌

## 限制
- DOCX/PPTX 轉 PDF 為文字版（不保留完整版式）；完整版式需 LibreOffice 伺服器端
- PDF 加密需 Stirling-PDF 服務；瀏覽器端 pdf-lib 不支援加密
- AI Inpainting 未整合（需授權模型）；目前為傳統擴散修復，不保證完美
- 影片合併需相同編碼參數（失敗時自動重編碼重試）；AVIF 編碼視瀏覽器支援

## Supabase + Render 部署

1. 在 Supabase 建立新 project，從 **Connect** 複製 PostgreSQL Session pooler connection string，替換 `<password>` 等佔位符。
2. 在 Render 選擇 **New > Blueprint**，連接此 repository，Render 會讀取 `render.yaml`。
3. 在 Render 的 Environment 確認 `DATABASE_URL` 與 `NEXT_PUBLIC_SITE_URL`；`NEXT_PUBLIC_SITE_URL` 填入 Render 實際網址，例如 `https://fluxkit.onrender.com`，不要加結尾斜線。
4. 儲存並部署。啟動指令會先執行 `npm run db:push` 建立 Drizzle schema，再啟動 Next.js。
5. 部署成功後測試 `/api/health`、註冊、登入、檔案工具與管理員頁面。正式環境請立即修改預設 Demo/Admin 密碼，並只在需要 Stripe 或 Stirling-PDF 時設定對應環境變數。

`DATABASE_URL`、Stripe secrets 與其他服務密鑰只能放在 Render Environment，不要提交到 GitHub。Supabase 的 Database Password 只在建立連線字串時使用，不要把密碼貼到 issue、README 或前端環境變數。
