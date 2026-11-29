import { FluxLogo } from "@/components/Logo";
export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-16">
      <FluxLogo size={64} />
      <h1 className="mt-6 text-3xl font-black">關於 FLUXKIT</h1>
      <p className="mt-4 text-[#64748B]">FLUXKIT — ALL-IN-ONE FILE &amp; MEDIA STUDIO。Everything You Need. One Powerful Workspace.</p>
      <div className="mt-6 space-y-4 text-sm leading-relaxed text-[#64748B]">
        <p>FLUXKIT 讓使用者透過單一網站，完成圖片、影片、PDF、音訊、文件及各種檔案的轉換、編輯、壓縮、合併與批次處理。</p>
        <p>技術架構：Next.js + TypeScript + PostgreSQL（Drizzle ORM）。處理引擎全部在瀏覽器端執行：Canvas 2D（圖片）、FFmpeg.wasm（影片/音訊）、pdf-lib（PDF）、SheetJS（試算表）、JSZip（壓縮）、Web Crypto（雜湊）。此架構避免將使用者私人檔案傳送至未經授權的第三方服務。</p>
        <p>會員制度：Free（每月 50 點）與 Professional（每月 600 點），額度由管理後台調整。點數以資料庫交易記錄，成功才扣點、失敗退款。</p>
        <p>開源授權：FFmpeg（LGPL）、pdf-lib（MIT）、JSZip（MIT）、SheetJS（Apache-2.0）、exifr（MIT）。詳見專案 THIRD_PARTY_NOTICES。</p>
      </div>
    </div>
  );
}
