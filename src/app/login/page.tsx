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
  const [loading, setLoading] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setError("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) { setError(data.error ?? "登入失敗"); return; }
    router.push(data.role === "admin" ? "/admin" : "/dashboard"); router.refresh();
  }
  function fillDemo() { setEmail("demo@fluxkit.local"); setPassword("Demo1234!"); }
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16">
      <FluxLogo size={56} />
      <h1 className="mt-6 text-2xl font-black">登入 FLUXKIT</h1>
      <form onSubmit={submit} className="mt-8 w-full space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
        <div><label className="mb-1 block text-sm font-medium">Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium">密碼</label><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        {error && <p className="rounded-lg bg-red-500/10 border border-red-500/40 p-3 text-sm text-red-200">{error}</p>}
        <button disabled={loading} className="w-full rounded-xl bg-[#F59E0B] py-3 font-bold text-[#FFFDF5] disabled:opacity-50">{loading ? "登入中…" : "登入"}</button>
        <button type="button" onClick={fillDemo} className="w-full rounded-xl border border-[#FDE68A] py-2.5 text-sm text-[#64748B]">填入 Demo 帳號（demo@fluxkit.local / Demo1234!）</button>
        <div className="flex justify-between text-sm"><Link href="/register" className="text-[#F59E0B] underline">註冊新帳號</Link><Link href="/forgot-password" className="text-[#64748B] underline">忘記密碼</Link></div>
      </form>
    </div>
  );
}
