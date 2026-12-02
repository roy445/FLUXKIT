/**
 * 分類頁載入骨架：點了分類工具列時立刻顯示，避免舊頁面原地不動。
 */
export default function CategoryLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 sm:py-12">
      <div className="h-9 w-40 animate-pulse rounded-2xl bg-[#E2E8F0]" />
      <div className="mt-8 flex flex-wrap gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-11 w-28 animate-pulse rounded-full bg-[#E2E8F0]" />
        ))}
      </div>
      <div className="mt-6 rounded-3xl border-2 border-[#E2E8F0] bg-white p-6 shadow-sm">
        <div className="h-6 w-56 animate-pulse rounded-lg bg-[#E2E8F0]" />
        <div className="mt-3 h-4 w-full max-w-2xl animate-pulse rounded-lg bg-[#F1F5F9]" />
      </div>
      <div className="mt-6 h-96 animate-pulse rounded-3xl bg-[#E2E8F0]" />
      <p className="mt-6 text-center text-sm font-bold text-[#64748B]">工具載入中…</p>
    </div>
  );
}
