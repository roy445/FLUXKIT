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
- 100 工具（含字幕檔翻譯、響度正規化）、會員/點數/任務/預設/回饋/通知/公告/管理後台、Basic/Pro 雙模式
- 圖片修復（遮罩塗抹/羽化/還原/重做/比對）、去背、OCR
- PDF 重排/壓縮/轉圖片/標註/簽名/OCR；加密透過 Stirling-PDF 代理（需 STIRLING_PDF_URL）
- DOCX/PPTX 轉 PDF、Office 資訊
- Stripe 金流架構：Checkout + Webhook 簽名驗證（需 STRIPE_* 環境變數，未設定時僅手動開通）
- 安全：Rate Limit、維護模式、法律同意紀錄、稽核日誌
- 真實 AI 運算（NVIDIA 託管 API，見下方「真實 AI 運算」一節）：AI 增強、AI 修復、AI 輔助去背、AI OCR、AI 文生圖，後台 /admin/ai-usage 可看用量與設定模型

## 真實 AI 運算（NVIDIA 託管 API）

本站的 AI 模式是**真正的雲端模型運算**（不是本地演算法假裝 AI）：

| 工具 | 模型 | 用途 |
|---|---|---|
| AI 增強（img-upscale） | FLUX.2 Klein 4B | 生成式重繪細節後再插值放大；細節為 AI 生成，非無損、非真正超解析度 |
| AI 修復（img-repair） | FLUX.2 Klein 4B | 依提示重繪遮罩區域 |
| AI 輔助去背（img-bgremove） | FLUX.2 Klein 4B | 主體重繪於純白背景，再以本地色度鍵轉透明；不是 RMBG |
| AI OCR（img-ocr） | NVIDIA Nemotron 3.5 Super VL | 圖片文字辨識（繁中／英文） |
| AI 文生圖（img-generate） | FLUX.2 Klein 4B | 文字描述生成圖片 |

圖片生成與編輯共用同一模型（FLUX.2 Klein 4B，mode 區分）；舊 FLUX.1 系列已於 2026-12-06 下架（410），2026-12-15 緊急更換，勿再選用。資料庫舊模型設定列會被程式自動退回新預設；可另外執行 `scripts/sql/ai-model-migration-2026-12-15.sql` 清理紀錄（非必要）。本地模式永遠保留為免費備援；AI 模式僅限登入使用者，失敗自動退回點數。

**取得金鑰（免費，僅供原型驗證）：**
1. 到 https://build.nvidia.com 註冊並點「Generate API Key」產生一組金鑰。
2. 本機：寫入 `.env.local` 的 `NVIDIA_API_KEY`；Render：加入 Environment 變數 `NVIDIA_API_KEY`。
3. 金鑰只能放環境變數，**絕對不要寫進程式碼、不要提交到 Git、不要貼進聊天室或 issue**。未設定時 AI 模式會明確提示停用，本地模式不受影響。

**正式量產注意：**免費金鑰有速率限制（約 40 RPM）且不保證服務等級，僅供原型驗證。正式對外服務請改用 NVIDIA AI Enterprise 或合作夥伴端點——以 `NVIDIA_API_BASE_URL` / `NVIDIA_INTEGRATE_BASE_URL` 覆寫端點即可，不需改程式碼。

**用量與設定：**管理後台「AI 使用情況」（/admin/ai-usage）可看總呼叫數、成功率、平均耗時、依模型／工具統計、近 14 日趨勢、最近 50 次呼叫（含文字 AI 的 token 用量），並可逐工具開關 AI 模式、切換模型、設定點數。每次呼叫都會寫入 `ai_usage` 資料表。

**文字 AI 用量計價（2026-12-15）：**AI 文案產生、字幕翻譯、字幕檔翻譯、AI OCR 依實際消耗的 token 計價（用越多越貴）：點數 = clamp(ceil(總 token / 1000 × 每千 token 點數), 最低點數, 單次上限)，預設每千 10 點、最低 10 點、單次上限 150 點，費率在後台功能管理第 44 區調整。執行前預扣預估點數（顯示的預估即預扣額，餘額 ≥ 預估即可執行，免費使用者 50 點也能用），成功後依真實用量多退少補（補扣以剩餘餘額為上限、補不滿的差額免除並記錄在後台 AI 用量頁，餘額永不扣成負數），失敗全額退款；全站活動與會員日／生日折扣照常套用。使用者介面只顯示點數（預估／實際、列表「10 點起」），不顯示費率。上線前請執行 `scripts/sql/ai-token-pricing.sql`（冪等）補 `ai_usage` token 欄位與費率設定；未執行時程式以預設費率運作、用量紀錄暫不寫 token 數。圖片 AI 工具維持固定價。

## 限制
- DOCX/PPTX 轉 PDF 為文字版（不保留完整版式）；完整版式需 LibreOffice 伺服器端
- PDF 加密需 Stirling-PDF 服務；瀏覽器端 pdf-lib 不支援加密
- AI Inpainting：已整合 NVIDIA FLUX.2 Klein 生成式修復（AI 模式）；本地模式仍為傳統擴散修復，不保證完美
- 影片合併需相同編碼參數（失敗時自動重編碼重試）；AVIF 編碼視瀏覽器支援

## Supabase + Render 部署

1. 在 Supabase 建立新 project，從 **Connect** 複製 PostgreSQL Session pooler connection string，替換 `<password>` 等佔位符。
2. 在 Render 選擇 **New > Blueprint**，連接此 repository，Render 會讀取 `render.yaml`。
3. 在 Render 的 Environment 確認 `DATABASE_URL` 與 `NEXT_PUBLIC_SITE_URL`；`NEXT_PUBLIC_SITE_URL` 填入 Render 實際網址，例如 `https://fluxkit.onrender.com`，不要加結尾斜線。
4. 儲存並部署。啟動指令會先執行 `npm run db:push` 建立 Drizzle schema，再啟動 Next.js。
5. 部署成功後測試 `/api/health`、註冊、登入、檔案工具與管理員頁面。正式環境請立即修改預設 Demo/Admin 密碼，並只在需要 Stripe 或 Stirling-PDF 時設定對應環境變數。

`DATABASE_URL`、Stripe secrets 與其他服務密鑰只能放在 Render Environment，不要提交到 GitHub。Supabase 的 Database Password 只在建立連線字串時使用，不要把密碼貼到 issue、README 或前端環境變數。
