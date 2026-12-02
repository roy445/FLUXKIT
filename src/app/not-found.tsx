import Link from "next/link";

// Custom 404 inside the root layout, so the header, footer, campaign
// banner and festival theme all apply (the default Next 404 has no
// themed button). The button uses the themed accent token.
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-6xl font-black text-[#0284C7]">404</p>
      <h1 className="mt-4 text-2xl font-black text-[#0F172A]">找不到這個頁面</h1>
      <p className="mt-3 text-sm font-semibold leading-6 text-[#64748B]">
        這個連結可能已經失效，或是你輸入了錯誤的網址。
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
