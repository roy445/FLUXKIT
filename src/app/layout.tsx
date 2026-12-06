import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import "./globals.css";
import { Header } from "@/components/Header";
import { NavigationProgress } from "@/components/NavigationProgress";
import { Footer } from "@/components/Footer";
import { PwaRegister } from "@/components/PwaRegister";
import { INSTALL_PROMPT_CAPTURE_SCRIPT } from "@/lib/pwa-install";
import { CampaignBanner } from "@/components/CampaignBanner";
import { FestivalBelowHeader } from "@/components/FestivalBelowHeader";
import { FestivalDecorations } from "@/components/FestivalDecorations";
import { FestivalThemeProvider } from "@/components/FestivalThemeProvider";
import { JobRunnerProvider } from "@/components/JobRunner";
import { CommandPalette } from "@/components/CommandPalette";

export const metadata: Metadata = {
  title: "FLUXKIT — Everything You Need. One Powerful Workspace.",
  description: "圖片、影片、文件與音訊，一個平台完成所有處理。ALL-IN-ONE FILE & MEDIA STUDIO",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/favicon.svg", apple: "/icons/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: "#0284C7",
  width: "device-width",
  initialScale: 1,
  // 讓內容延伸進瀏海/手勢列區域，頁首/橫幅/浮動按鈕/彈窗再用
  // env(safe-area-inset-*) 把自己墊回安全區；桌機 env() 為 0，不影響。
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body className="min-h-screen bg-[#F8FAFC] text-[#0F172A] antialiased">
        {/* Capture beforeinstallprompt before React hydrates — otherwise
            the event can fire before InstallButton mounts its listener
            and the install button would never appear on that visit. */}
        <Script id="pwa-install-capture" strategy="beforeInteractive">
          {INSTALL_PROMPT_CAPTURE_SCRIPT}
        </Script>
        <PwaRegister />
        <NavigationProgress />
        {/* Ctrl+K 快速搜尋掛在 layout：元件內部讀 /api/discovery-settings，
            feature_quick_search 關閉時不掛載、不監聽、不顯示。 */}
        <CommandPalette />
        <FestivalThemeProvider>
          <FestivalDecorations />
          {/* Announcement strip (its own relative wrapper; the banner is
              relative z-40 with an opaque gradient, so the z-30 decor
              layer can never paint over its text). */}
          <div className="relative">
            <CampaignBanner />
          </div>
          <Header />
          {/* 節慶燈串掛在頁首下方（零高度包裝，不佔版面、不碰橫幅與頁首；
              限時神秘代碼已於 2026-12-01 移除，改由橫幅顯示真的兌換碼）。 */}
          <FestivalBelowHeader />
          {/* 背景工作執行器掛在 layout：站內換頁時 provider 不卸載，
              進行中的工作會繼續跑，右下角迷你指示器可隨時點回來看。
              整頁重新整理仍會結束工作（FFmpeg／檔案都在本頁）。 */}
          <JobRunnerProvider>
            <main>{children}</main>
            <Footer />
          </JobRunnerProvider>
        </FestivalThemeProvider>
      </body>
    </html>
  );
}
