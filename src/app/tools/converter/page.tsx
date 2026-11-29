import { CategoryStudio } from "@/components/CategoryStudio";
export default function Page() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <h1 className="text-3xl font-black">格式轉換</h1>
      <p className="mt-2 text-[#64748B]">選擇工具，拖放檔案，調整參數後開始處理。</p>
      <div className="mt-8"><CategoryStudio category="converter" /></div>
    </div>
  );
}
