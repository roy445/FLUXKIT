import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { CampaignBanner } from "@/components/CampaignBanner";
import { FestivalDecorations } from "@/components/FestivalDecorations";
import { FestivalThemeProvider } from "@/components/FestivalThemeProvider";
import { FestivalCodeLayer } from "@/components/FestivalCodeLayer";

export const metadata: Metadata = {
  title: "FLUXKIT — Everything You Need. One Powerful Workspace.",
  description: "圖片、影片、文件與音訊，一個平台完成所有處理。ALL-IN-ONE FILE & MEDIA STUDIO",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body className="min-h-screen bg-[#F8FAFC] text-[#0F172A] antialiased">
        <FestivalThemeProvider>
          <FestivalDecorations />
          {/* Announcement strip + timed mystery code: the code layer is a
              sibling of the banner (never inside it), positioned just
              below the strip; when the banner is dismissed or
              unconfigured the wrapper collapses and the chip pops out at
              the same top strip on its own. */}
          <div className="relative">
            <CampaignBanner />
            <FestivalCodeLayer />
          </div>
          <Header />
          <main>{children}</main>
          <Footer />
        </FestivalThemeProvider>
      </body>
    </html>
  );
}
