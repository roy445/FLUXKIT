import Link from "next/link";
import { FluxLogo } from "./Logo";
import { InstallButton } from "./InstallButton";
import { ThemeIndicator } from "./ThemeIndicator";
import {
  Image as ImageIcon,
  Video,
  FileText,
  Music,
  FolderArchive,
  Crown,
  LayoutDashboard,
  MessageSquare,
  LifeBuoy,
  ShieldCheck,
  Mail,
  Sparkles,
} from "lucide-react";

export function Footer() {
  return (
    <footer className="border-t-2 border-[#E2E8F0] bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 py-14 md:grid-cols-4">
        <div>
          <FluxLogo />
          <p className="mt-4 text-xs leading-relaxed text-[#475569] font-medium">
            Everything You Need. One Powerful Workspace.<br />
            圖片、影片、文件與音訊，單一站點完成所有專業處理。
          </p>
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#E0F2FE] px-3 py-1 text-xs font-black text-[#0284C7]">
            <Sparkles className="h-3.5 w-3.5" /> 本地工具沙盒運算
          </div>
          {/* 桌面版安裝按鈕：頁首列寬度預算不夠，改放頁尾（手機版仍在漢堡選單）。
              元件本身只在瀏覽器可安裝時才顯示，不可安裝時不佔任何位置。 */}
          <div className="mt-4">
            <InstallButton />
          </div>
        </div>

        <div>
          <h4 className="mb-3.5 text-sm font-black text-[#0F172A] flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#0284C7]" />
            熱門工具分類
          </h4>
          <ul className="space-y-2 text-xs font-bold text-[#475569]">
            <li>
              <Link href="/tools/image" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <ImageIcon className="h-4 w-4 text-[#0284C7]" /> 圖片工具（插值升頻）
              </Link>
            </li>
            <li>
              <Link href="/tools/video" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <Video className="h-4 w-4 text-[#0284C7]" /> 影片工具 (4K 超清)
              </Link>
            </li>
            <li>
              <Link href="/tools/pdf" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <FileText className="h-4 w-4 text-[#0284C7]" /> PDF 工具 (合併/簽名)
              </Link>
            </li>
            <li>
              <Link href="/tools/audio" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <Music className="h-4 w-4 text-[#0284C7]" /> 音訊工具 (剪輯轉檔)
              </Link>
            </li>
            <li>
              <Link href="/tools/document" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <FolderArchive className="h-4 w-4 text-[#0284C7]" /> 文件工具 (Office 轉檔)
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="mb-3.5 text-sm font-black text-[#0F172A] flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
            會員方案與中心
          </h4>
          <ul className="space-y-2 text-xs font-bold text-[#475569]">
            <li>
              <Link href="/pricing" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <Crown className="h-4 w-4 text-[#7C3AED]" /> 會員方案 (Free / PRO / Ultimate)
              </Link>
            </li>
            <li>
              <Link href="/dashboard" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <LayoutDashboard className="h-4 w-4 text-[#0284C7]" /> 會員總覽中心
              </Link>
            </li>
            <li>
              <Link href="/dashboard/feedback" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <MessageSquare className="h-4 w-4 text-[#0284C7]" /> 意見回饋與需求投票
              </Link>
            </li>
            <li>
              <Link href="/help" className="flex items-center gap-2 transition hover:text-[#0284C7] max-lg:min-h-11">
                <LifeBuoy className="h-4 w-4 text-[#0284C7]" /> 幫助中心與常見問答
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="mb-3.5 text-sm font-black text-[#0F172A] flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            隱私條款與安全
          </h4>
          <ul className="space-y-2 text-xs font-bold text-[#475569]">
            <li><Link href="/terms" className="transition hover:text-[#0284C7] max-lg:inline-flex max-lg:min-h-11 max-lg:items-center">服務條款 (Terms)</Link></li>
            <li><Link href="/privacy" className="transition hover:text-[#0284C7] max-lg:inline-flex max-lg:min-h-11 max-lg:items-center">隱私政策 (Privacy)</Link></li>
            <li><Link href="/copyright" className="transition hover:text-[#0284C7] max-lg:inline-flex max-lg:min-h-11 max-lg:items-center">版權政策 (Copyright)</Link></li>
            <li><Link href="/about" className="transition hover:text-[#0284C7] max-lg:inline-flex max-lg:min-h-11 max-lg:items-center">關於 FLUXKIT 團隊</Link></li>
          </ul>
          <p className="mt-4 flex items-center gap-1.5 text-[11px] font-semibold text-[#64748B]">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            端到端安全隔離，支援各主流瀏覽器
          </p>
        </div>
      </div>

      <div className="border-t border-[#F1F5F9] pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center text-xs font-bold text-[#64748B]">
        © {new Date().getFullYear()} FLUXKIT STUDIO. All rights reserved.
        <ThemeIndicator />
      </div>
    </footer>
  );
}
