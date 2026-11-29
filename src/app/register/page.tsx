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
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setSuccess("");
    if (!agree) { setError("請確認已閱讀並同意使用條款與隱私政策"); return; }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), email: email.trim(), password, inviteCode: inviteCode.trim() || undefined }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error ?? "註冊失敗，請稍後再試"); return; }
      setSuccess("註冊成功，正在進入會員中心…");
      window.dispatchEvent(new Event("fluxkit:auth-updated"));
      window.setTimeout(() => router.replace("/dashboard"), 350);
    } catch {
      setError("網路連線失敗，請確認服務已啟動後再試");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16">
      <FluxLogo size={56} />
      <h1 className="mt-6 text-2xl font-black text-[#111827]">註冊 FLUXKIT</h1>
      <p className="mt-1 text-sm text-[#374151]">註冊即贈 50 點免費點數</p>
      <form onSubmit={submit} className="mt-8 w-full space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
        <div><label className="mb-1 block text-sm font-medium text-[#111827]">姓名</label><input required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 text-[#111827] outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium text-[#111827]">Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 text-[#111827] outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium text-[#111827]">密碼（至少 8 字元）</label><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 text-[#111827] outline-none focus:border-[#F59E0B]" /></div>
        <div><label className="mb-1 block text-sm font-medium text-[#111827]">邀請碼（選填，雙方各得 20 點）</label><input value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} placeholder="FK-XXXXXXXX" className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5 text-[#111827] outline-none focus:border-[#F59E0B]" /></div>
        <label className="flex gap-2 text-sm text-[#374151]"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 accent-[#F59E0B]" />我已閱讀並同意<Link href="/terms" className="text-[#B45309] underline">使用條款</Link>與<Link href="/privacy" className="text-[#B45309] underline">隱私政策</Link>，並確認擁有檔案處理授權。</label>
        {error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700">{error}</p>}
        {success && <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm font-bold text-emerald-700">{success}</p>}
        <button type="submit" disabled={loading} className="w-full cursor-pointer rounded-xl bg-[#F59E0B] py-3 font-bold text-[#FFFDF5] disabled:cursor-not-allowed disabled:opacity-50">{loading ? "註冊中…" : "註冊並領取 50 點"}</button>
        <p className="text-center text-sm text-[#374151]">已有帳號？<Link href="/login" className="text-[#B45309] underline">登入</Link></p>
      </form>
    </div>
  );
}
