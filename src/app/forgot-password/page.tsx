"use client";
import { useState } from "react";
import Link from "next/link";
import { FluxLogo } from "@/components/Logo";

export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setMsg("");
    const res = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, newPassword }) });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "失敗"); else setMsg(data.message ?? "已重設");
  }
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16">
      <FluxLogo size={56} />
      <h1 className="mt-6 text-2xl font-black">重設密碼</h1>
      <p className="mt-1 text-center text-sm text-[#64748B]">本機示範直接重設；正式環境應寄送一次性連結。</p>
      <form onSubmit={submit} className="mt-8 w-full space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
        <div><label className="mb-1 block text-sm font-medium">Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium">新密碼（至少 8 字元）</label><input type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        {error && <p role="alert" className="rounded-lg bg-red-500/10 border border-red-500/40 p-3 text-sm text-red-700">{error}</p>}
        {msg && <p role="status" className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 p-3 text-sm text-emerald-700">{msg}</p>}
        <button className="w-full rounded-xl bg-[#F59E0B] py-3 font-bold text-[#FFFDF5]">重設密碼</button>
        <p className="text-center text-sm"><Link href="/login" className="text-[#F59E0B] underline">返回登入</Link></p>
      </form>
    </div>
  );
}
