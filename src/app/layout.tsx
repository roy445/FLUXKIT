import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { CampaignBanner } from "@/components/CampaignBanner";
import { FestivalDecorations } from "@/components/FestivalDecorations";

export const metadata: Metadata = {
  title: "FLUXKIT — Everything You Need. One Powerful Workspace.",
  description: "圖片、影片、文件與音訊，一個平台完成所有處理。ALL-IN-ONE FILE & MEDIA STUDIO",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body className="min-h-screen bg-[#F8FAFC] text-[#0F172A] antialiased">
        <FestivalDecorations />
        <CampaignBanner />
        <Header />
        <main>{children}</main>
        <Footer />
      </body>
    </html>
  );
}
