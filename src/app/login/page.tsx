"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FluxLogo } from "@/components/Logo";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true); setError(""); setSuccess("");
    try {
      const res = await fetch("/api/auth/login", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error ?? "登入失敗"); setLoading(false); return; }
      setSuccess("登入成功，正在進入會員中心…");
      window.dispatchEvent(new Event("fluxkit:auth-updated"));
      const next = new URLSearchParams(window.location.search).get("next");
      window.setTimeout(() => router.replace(next?.startsWith("/") ? next : data.role === "admin" ? "/admin" : "/dashboard"), 350);
    } catch {
      setError("網路連線失敗，請稍後再試");
      setLoading(false);
    }
  }
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16">
      <FluxLogo size={56} />
      <h1 className="mt-6 text-2xl font-black text-[#111827]">登入 FLUXKIT</h1>
      <form onSubmit={submit} className="mt-8 w-full space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
        <div><label className="mb-1 block text-sm font-medium text-[#111827]">Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 text-[#111827] outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium text-[#111827]">密碼</label><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 text-[#111827] outline-none focus:border-[#F59E0B]" /></div>
        {error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700">{error}</p>}
        {success && <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm font-bold text-emerald-700">{success}</p>}
        <button type="submit" disabled={loading} className="w-full cursor-pointer rounded-xl bg-[#F59E0B] py-3 font-bold text-[#FFFDF5] disabled:cursor-not-allowed disabled:opacity-50">{loading ? "登入中…" : "登入"}</button>
        <div className="flex justify-between text-sm"><Link href="/register" className="text-[#B45309] underline">註冊新帳號</Link><Link href="/forgot-password" className="text-[#374151] underline">忘記密碼</Link></div>
      </form>
    </div>
  );
}
