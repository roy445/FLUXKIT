import Link from "next/link";

// Offline fallback page — served by the service worker when a navigation
// fails with no connection. Static by design; plain link, no JS needed, and
// it never pretends any tool works offline.
export const dynamic = "force-static";

export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-2xl font-black text-[#0F172A]">你目前離線</h1>
      <p className="mt-3 text-sm font-semibold leading-6 text-[#64748B]">
        FLUXKIT 的工具需要連線才能處理檔案。請檢查網路連線後，再重新整理或回首頁。
      </p>
      <Link
        href="/"
        className="mt-6 rounded-xl bg-[#0284C7] px-5 py-2.5 text-sm font-black text-white shadow-md shadow-[#0284C7]/20 transition hover:bg-[#0369A1]"
      >
        回首頁
      </Link>
    </main>
  );
}
