// 工具使用登入門檻（Wei 決定：全部功能都要登入）。
// 瀏覽全站、查看工具列表保持公開；只有「使用」工具需要登入。
// 放在工具頁與分類工作室的唯一 choke point，包住三種工作區
//（ToolWorkspace / RepairWorkspace / SubtitleWorkspace），
// 因此直接開工具 URL 也一樣會被攔下。登入後用 ?next= 回到原本的工具頁。
"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2, LockKeyhole } from "lucide-react";

type GateState = "loading" | "authed" | "anon";

export function ToolLoginGate({ children, toolName }: { children: ReactNode; toolName?: string }) {
  const [state, setState] = useState<GateState>("loading");
  const pathname = usePathname();
  const next = encodeURIComponent(pathname ?? "/tools");

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => {
        if (alive) setState(r.ok ? "authed" : "anon");
      })
      .catch(() => {
        // 網路錯誤時 fail closed：顯示登入提示，不讓匿名使用溜過。
        if (alive) setState("anon");
      });
    return () => {
      alive = false;
    };
  }, []);

  if (state === "loading") {
    return (
      <div className="flex min-h-64 items-center justify-center rounded-3xl border-2 border-[#E2E8F0] bg-white p-8 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-bold text-[#475569]">
          <Loader2 className="h-5 w-5 animate-spin text-[#0284C7]" />
          正在確認登入狀態…
        </p>
      </div>
    );
  }

  if (state === "anon") {
    return (
      <div className="rounded-3xl border-2 border-[#BAE6FD] bg-[#F0F9FF] p-6 text-center shadow-sm sm:p-10">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#0284C7] text-white shadow-md shadow-[#0284C7]/20">
          <LockKeyhole className="h-7 w-7" />
        </span>
        <h2 className="mt-4 text-xl font-black text-[#0F172A]">登入後才能使用工具</h2>
        <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-relaxed text-[#334155]">
          {toolName ? `「${toolName}」` : "本站工具"}需要登入帳號才能使用。
          瀏覽工具介紹不用登入，登入後即可開始處理，也能記錄任務歷史與點數。
        </p>
        <div className="mx-auto mt-6 flex max-w-sm flex-col gap-3 sm:flex-row">
          <Link
            href={`/login?next=${next}`}
            className="btn-shine flex min-h-11 flex-1 items-center justify-center rounded-2xl bg-[#0284C7] px-6 py-3 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 transition hover:bg-[#0369A1]"
          >
            登入
          </Link>
          <Link
            href="/register"
            className="flex min-h-11 flex-1 items-center justify-center rounded-2xl border-2 border-[#0284C7] bg-white px-6 py-3 text-sm font-black text-[#0284C7] transition hover:bg-[#E0F2FE]"
          >
            註冊新帳號
          </Link>
        </div>
        <p className="mt-4 text-xs font-medium text-[#64748B]">
          還沒有帳號？註冊不用錢，登入後就能使用全部工具。
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
