import { ToolsExplorer } from "@/components/ToolsExplorer";
import { TOOLS } from "@/lib/tools";
export default async function ToolsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <h1 className="text-3xl font-black">所有工具</h1>
      <p className="mt-2 text-[#64748B]">共 {TOOLS.length} 個真實處理工具，分類瀏覽或搜尋。</p>
      <div className="mt-8"><ToolsExplorer initialQuery={q ?? ""} /></div>
    </div>
  );
}
