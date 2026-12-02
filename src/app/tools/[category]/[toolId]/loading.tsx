/**
 * 工具頁載入骨架：點了工具卡片後立刻顯示，工具工作區的 JS 量大、
 * 首訪要載入一段時間，沒有它時舊頁面會原地不動，使用者以為沒點到。
 */
export default function ToolLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 sm:py-12">
      <div className="h-5 w-72 animate-pulse rounded-full bg-[#E2E8F0]" />
      <div className="mt-6 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-7 w-28 animate-pulse rounded-full bg-[#E2E8F0]" />
          <div className="h-7 w-16 animate-pulse rounded-full bg-[#E2E8F0]" />
        </div>
        <div className="mt-4 h-8 w-64 animate-pulse rounded-xl bg-[#E2E8F0]" />
        <div className="mt-3 h-5 w-full max-w-2xl animate-pulse rounded-lg bg-[#F1F5F9]" />
      </div>
      <div className="mt-6 h-96 animate-pulse rounded-3xl bg-[#E2E8F0]" />
      <p className="mt-6 text-center text-sm font-bold text-[#64748B]">工具載入中…</p>
    </div>
  );
}
