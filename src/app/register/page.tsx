"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FluxLogo } from "@/components/Logo";

export default function RegisterPage() {
  const router = useRouter();
  const [inviteCode, setInviteCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!agree) { setError("請確認已閱讀並同意使用條款與隱私政策"); return; }
    const res = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email, password, inviteCode: inviteCode || undefined }) });
    const data = await res.json();
    if (!res.ok) { setError(data.error ?? "註冊失敗"); return; }
    router.push("/dashboard"); router.refresh();
  }
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16">
      <FluxLogo size={56} />
      <h1 className="mt-6 text-2xl font-black">註冊 FLUXKIT</h1>
      <p className="mt-1 text-sm text-[#64748B]">註冊即贈 50 點免費點數</p>
      <form onSubmit={submit} className="mt-8 w-full space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
        <div><label className="mb-1 block text-sm font-medium">姓名</label><input required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium">Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium">密碼（至少 8 字元）</label><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium">邀請碼（選填，雙方各得 20 點）</label><input value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} placeholder="FK-XXXXXXXX" className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 outline-none focus:border-[#F59E0B]" /></div>
        <label className="flex gap-2 text-sm text-[#64748B]"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 accent-[#F59E0B]" />我已閱讀並同意<Link href="/terms" className="text-[#F59E0B] underline">使用條款</Link>與<Link href="/privacy" className="text-[#F59E0B] underline">隱私政策</Link>，並確認擁有檔案處理授權。</label>
        {error && <p className="rounded-lg bg-red-500/10 border border-red-500/40 p-3 text-sm text-red-200">{error}</p>}
        <button className="w-full rounded-xl bg-[#F59E0B] py-3 font-bold text-[#FFFDF5]">註冊並領取 50 點</button>
        <p className="text-center text-sm text-[#64748B]">已有帳號？<Link href="/login" className="text-[#F59E0B] underline">登入</Link></p>
      </form>
    </div>
  );
}
