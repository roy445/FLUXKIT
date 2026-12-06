// 品牌工具箱表單（儀表板 → 設定）：Logo、浮水印文字／位置／不透明度。
// 儲存後成為 img-watermark / vid-watermark 的預設值，每次工作仍可再改。
// 站內沒有使用者檔案上傳服務，因此 Logo 有兩種來源：
// 圖片連結，或 200KB 以下的小圖（以 data URL 存進品牌工具箱）。
"use client";
import { useEffect, useRef, useState } from "react";
import { BRAND_KIT_POSITIONS, LOGO_DATA_URL_MAX_BYTES, type BrandKitPosition } from "@/lib/personalization";

export function BrandKitForm() {
  const [enabled, setEnabled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [logoUrl, setLogoUrl] = useState("");
  const [watermarkText, setWatermarkText] = useState("");
  const [position, setPosition] = useState<BrandKitPosition>("bottom-right");
  const [opacity, setOpacity] = useState(50);
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/brand-kit")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setEnabled(d.enabled === true);
        if (d.kit) {
          setLogoUrl(d.kit.logoUrl ?? "");
          setWatermarkText(d.kit.watermarkText ?? "");
          if (d.kit.watermarkPosition) setPosition(d.kit.watermarkPosition);
          if (typeof d.kit.watermarkOpacity === "number") setOpacity(d.kit.watermarkOpacity);
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  function onPickFile(f: File | undefined) {
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setMsg("請選擇圖片檔案");
      return;
    }
    if (f.size > LOGO_DATA_URL_MAX_BYTES) {
      setMsg("圖片超過 200KB，請換一張較小的圖片，或改用圖片連結");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setLogoUrl(String(reader.result ?? ""));
      setMsg("");
    };
    reader.onerror = () => setMsg("讀取圖片失敗，請再試一次");
    reader.readAsDataURL(f);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    const res = await fetch("/api/brand-kit", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ logoUrl, watermarkText, watermarkPosition: position, watermarkOpacity: opacity }),
    });
    const d = await res.json().catch(() => ({}));
    setMsg(res.ok ? "品牌工具箱已儲存，浮水印工具會自動帶入這些預設值" : (d?.error ?? "儲存失敗，請再試一次"));
    setSaving(false);
  }

  if (!loaded || !enabled) return null;

  return (
    <form onSubmit={save} className="mt-6 max-w-lg space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
      <h2 className="font-bold">品牌工具箱</h2>
      <p className="text-sm text-[#475569]">
        設定一次之後，圖片／影片浮水印工具會自動帶入你的浮水印文字、位置與不透明度；每次工作仍可再改，不會鎖死。
      </p>
      <div>
        <label className="mb-1 block text-sm" htmlFor="bk-logo">Logo 圖片連結</label>
        <input
          id="bk-logo"
          type="text"
          value={logoUrl.startsWith("data:") ? "" : logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          placeholder="https://…（或用下方上傳小圖）"
          className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5"
        />
        {logoUrl && (
          <div className="mt-2 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoUrl} alt="Logo 預覽" className="h-12 max-w-32 rounded-lg border border-[#FDE68A] bg-white object-contain" />
            <button type="button" onClick={() => setLogoUrl("")} className="text-sm font-bold text-[#64748B] underline">
              移除 Logo
            </button>
          </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-xl border-2 border-[#FDE68A] bg-white px-4 py-2 text-sm font-bold text-[#0F172A]"
          >
            上傳小圖（200KB 以下）
          </button>
          <span className="text-xs text-[#64748B]">站內沒有檔案上傳空間，超過 200KB 的 Logo 請用圖片連結</span>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => onPickFile(e.target.files?.[0])}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm" htmlFor="bk-text">浮水印文字</label>
        <input
          id="bk-text"
          type="text"
          value={watermarkText}
          onChange={(e) => setWatermarkText(e.target.value)}
          placeholder="例如：© Wei"
          maxLength={100}
          className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5"
        />
      </div>
      <div>
        <label className="mb-1 block text-sm" htmlFor="bk-pos">浮水印位置</label>
        <select
          id="bk-pos"
          value={position}
          onChange={(e) => setPosition(e.target.value as BrandKitPosition)}
          className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5"
        >
          {BRAND_KIT_POSITIONS.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-sm">
          <label htmlFor="bk-opacity">浮水印不透明度</label>
          <span className="font-bold">{opacity}%</span>
        </div>
        <input
          id="bk-opacity"
          type="range"
          min={0}
          max={100}
          value={opacity}
          onChange={(e) => setOpacity(Number(e.target.value))}
          className="w-full accent-[#F59E0B]"
        />
      </div>
      {msg && <p className="text-sm text-[#F59E0B]">{msg}</p>}
      <button disabled={saving} className="rounded-xl bg-[#F59E0B] px-5 py-2.5 font-bold text-[#FFFDF5] disabled:opacity-50">
        {saving ? "儲存中…" : "儲存品牌工具箱"}
      </button>
    </form>
  );
}
