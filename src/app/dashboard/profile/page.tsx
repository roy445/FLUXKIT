"use client";
import { useEffect, useState } from "react";
export default function ProfilePage() {
  const [me, setMe] = useState<{ name: string; email: string; planName: string; role: string } | null>(null);
  useEffect(() => { fetch("/api/auth/me").then((r) => r.json()).then((d) => setMe(d.user)).catch(() => {}); }, []);
  if (!me) return <p className="text-[#64748B]">載入中…</p>;
  return (
    <div>
      <h1 className="text-2xl font-black">個人資料</h1>
      <div className="mt-6 max-w-lg rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6 space-y-3 text-sm">
        <p className="flex justify-between"><span className="text-[#64748B]">姓名</span><b>{me.name}</b></p>
        <p className="flex justify-between"><span className="text-[#64748B]">Email</span><b>{me.email}</b></p>
        <p className="flex justify-between"><span className="text-[#64748B]">方案</span><b>{me.planName}</b></p>
        <p className="flex justify-between"><span className="text-[#64748B]">角色</span><b>{me.role}</b></p>
        <p className="text-xs text-[#64748B]">資料修改請聯繫客服；密碼以 scrypt 雜湊儲存。</p>
      </div>
    </div>
  );
}
