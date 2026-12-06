"use client";
import { useState } from "react";
import { BrandKitForm } from "@/components/BrandKitForm";
export default function SettingsPage() {
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, newPassword }) });
    const d = await res.json();
    setMsg(res.ok ? d.message : d.error);
  }
  return (
    <div>
      <h1 className="text-2xl font-black">設定</h1>
      <form onSubmit={submit} className="mt-6 max-w-lg space-y-4 rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6">
        <h2 className="font-bold">變更密碼</h2>
        <div><label className="mb-1 block text-sm">Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5" /></div>
        <div><label className="mb-1 block text-sm">新密碼</label><input type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-lg border border-[#FDE68A] bg-[#FFF8E1] px-3 py-2.5" /></div>
        {msg && <p className="text-sm text-[#F59E0B]">{msg}</p>}
        <button className="rounded-xl bg-[#F59E0B] px-5 py-2.5 font-bold text-[#FFFDF5]">更新</button>
      </form>
      <BrandKitForm />
    </div>
  );
}
