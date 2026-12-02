/**
 * 工具清單載入骨架：點了「所有工具」或搜尋跳轉時立刻顯示，
 * 讓使用者知道點按已受理、頁面正在載入，而不是原地不動。
 */
export default function ToolsLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 sm:py-12">
      <div className="h-9 w-48 animate-pulse rounded-2xl bg-[#E2E8F0]" />
      <div className="mt-2 h-5 w-72 animate-pulse rounded-full bg-[#E2E8F0]" />
      <div className="mt-8 h-12 animate-pulse rounded-2xl bg-[#E2E8F0]" />
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
            <div className="h-4 w-24 animate-pulse rounded-full bg-[#E2E8F0]" />
            <div className="mt-3 h-5 w-3/4 animate-pulse rounded-lg bg-[#E2E8F0]" />
            <div className="mt-2 h-4 w-full animate-pulse rounded-lg bg-[#F1F5F9]" />
            <div className="mt-1 h-4 w-2/3 animate-pulse rounded-lg bg-[#F1F5F9]" />
          </div>
        ))}
      </div>
      <p className="mt-6 text-center text-sm font-bold text-[#64748B]">工具清單載入中…</p>
    </div>
  );
}
