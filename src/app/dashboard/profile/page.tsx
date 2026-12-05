"use client";
import { useEffect, useState } from "react";

interface BirthdayStatus {
  birthMonth: number | null;
  birthDay: number | null;
  canEdit: boolean;
  nextEditableAt: string | null;
  isBirthdayMonth: boolean;
  isBirthdayToday: boolean;
  claimedThisYear: boolean;
  claimedPoints: number | null;
  monthPoints: number;
  birthdayUsesLeft: number;
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export default function ProfilePage() {
  const [me, setMe] = useState<{ name: string; email: string; planName: string; role: string } | null>(null);
  const [birthday, setBirthday] = useState<BirthdayStatus | null>(null);
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d) => setMe(d.user)).catch(() => {});
    fetch("/api/birthday").then((r) => r.json()).then((d) => {
      setBirthday(d);
      if (d.birthMonth) setMonth(String(d.birthMonth));
      if (d.birthDay) setDay(String(d.birthDay));
    }).catch(() => {});
  }, []);

  const maxDay = month ? DAYS_IN_MONTH[Number(month) - 1] : 31;

  async function saveBirthday() {
    if (!month || !day) { setMsg("請先選擇生日月日"); return; }
    setSaving(true);
    setMsg("");
    const res = await fetch("/api/birthday", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ birthMonth: Number(month), birthDay: Number(day) }),
    });
    const d = await res.json();
    setSaving(false);
    if (res.ok) {
      setBirthday(d);
      setMsg("生日已設定！生日月可領取生日禮物，生日當天全站工具享 10 點特惠。");
    } else {
      setMsg(d.error ?? "設定失敗，請稍後再試");
    }
  }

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

      <div className="mt-6 max-w-lg rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-6 text-sm">
        <h2 className="font-black">🎂 生日設定</h2>
        {birthday?.birthMonth && birthday?.birthDay ? (
          <p className="mt-2">目前生日：<b>{birthday.birthMonth} 月 {birthday.birthDay} 日</b></p>
        ) : (
          <p className="mt-2 text-[#64748B]">設定生日即可領取生日月禮物與生日當天優惠</p>
        )}
        {!birthday?.canEdit && birthday?.nextEditableAt && (
          <p className="mt-1 text-xs text-[#64748B]">下次可更改：{birthday.nextEditableAt}（設定後一年內不能更改）</p>
        )}
        {birthday?.isBirthdayMonth && (
          <p className="mt-1 font-bold text-[#D97706]">
            {birthday.claimedThisYear ? `今年生日禮物已領取 ${birthday.claimedPoints ?? 0} 點` : `本月是你的生日月！可領取 ${birthday.monthPoints} 點生日禮物`}
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <select value={month} onChange={(e) => { setMonth(e.target.value); setDay(""); }} disabled={!birthday?.canEdit} className="min-w-0 flex-1 rounded-xl border-2 border-[#FDE68A] bg-[#FFF8E1] px-3 py-2 disabled:opacity-50">
            <option value="">選擇月份</option>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} 月</option>)}
          </select>
          <select value={day} onChange={(e) => setDay(e.target.value)} disabled={!birthday?.canEdit || !month} className="min-w-0 flex-1 rounded-xl border-2 border-[#FDE68A] bg-[#FFF8E1] px-3 py-2 disabled:opacity-50">
            <option value="">選擇日期</option>
            {Array.from({ length: maxDay }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} 日</option>)}
          </select>
          <button onClick={saveBirthday} disabled={saving || !birthday?.canEdit} className="shrink-0 rounded-xl bg-[#F59E0B] px-5 py-2 font-black text-white hover:bg-[#D97706] disabled:opacity-50">
            {saving ? "儲存中…" : "儲存生日"}
          </button>
        </div>
        {!birthday?.canEdit && (
          <p className="mt-2 text-xs text-[#64748B]">生日設定後一年內不能更改，請確認無誤再設定。</p>
        )}
        {msg && <p className="mt-2 text-center font-bold text-[#D97706]">{msg}</p>}
      </div>
    </div>
  );
}
