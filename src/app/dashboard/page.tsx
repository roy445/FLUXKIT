"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Coins, CheckCircle2, XCircle, Clock, Crown } from "lucide-react";
import JobsList from "@/components/JobsList";
import OnboardingChecklist from "@/components/OnboardingChecklist";
import QuestsSection from "@/components/QuestsSection";

interface Job { id: string; toolName: string; status: string; creditsCharged: number; createdAt: string; inputNames: string[]; }

export default function OverviewPage() {
  const [me, setMe] = useState<{ balance: number; planName: string; maxFileSizeMb: number } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [gift, setGift] = useState<{ active: boolean; claimed: boolean; claim: { rewardLabel: string } | null } | null>(null);
  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d) => setMe(d.user)).catch(() => {});
    fetch("/api/jobs").then((r) => r.json()).then((d) => setJobs(d.jobs ?? [])).catch(() => {});
    const loadGift = () => fetch("/api/gift").then((r) => r.json()).then(setGift).catch(() => {});
    loadGift();
    // 在 /gift 領完回來（或同頁其他入口領取）時立即更新為已領取，不用重新整理。
    window.addEventListener("fluxkit:gift-claimed", loadGift);
    return () => window.removeEventListener("fluxkit:gift-claimed", loadGift);
  }, []);
  const monthJobs = jobs.filter((j) => new Date(j.createdAt) > new Date(Date.now() - 30 * 24 * 3600 * 1000));
  const done = monthJobs.filter((j) => j.status === "completed").length;
  const failed = monthJobs.filter((j) => j.status === "failed").length;
  const spent = monthJobs.reduce((a, j) => a + j.creditsCharged, 0);
  return (
    <div>
      <h1 className="text-2xl font-black">會員總覽</h1>
      {gift?.active && !gift.claimed && (
        <Link href="/gift" className="mt-4 flex items-center justify-between gap-3 rounded-2xl border-2 border-[#FECACA] bg-gradient-to-r from-[#FEF2F2] to-[#FFFBEB] px-5 py-4 shadow-sm transition hover:shadow-md">
          <span>
            <span className="text-lg font-black text-[#DC2626]">🎁 節慶禮物來了！</span>
            <span className="mt-0.5 block text-sm font-medium text-[#64748B]">二選一：固定禮物 100 點＋PRO 3 天，或拚機率抽永久 ULTIMATE 會員。</span>
          </span>
          <span className="shrink-0 rounded-xl bg-[#DC2626] px-4 py-2 text-sm font-black text-white">去領取</span>
        </Link>
      )}
      {gift?.active && gift.claimed && gift.claim && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#FDE68A] bg-[#FFFBEB] px-5 py-3">
          <p className="text-sm font-bold text-[#92400E]">
            🎁 節慶禮物已領取：{gift.claim.rewardLabel}
          </p>
          <button
            disabled
            aria-disabled="true"
            className="shrink-0 cursor-not-allowed rounded-xl bg-[#94A3B8] px-4 py-2 text-sm font-black text-white"
          >
            已領取
          </button>
        </div>
      )}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[["目前方案", me?.planName ?? "—", <Crown key="a" className="h-6 w-6 text-[#F59E0B]" />], ["剩餘點數", `${me?.balance ?? 0} 點`, <Coins key="b" className="h-6 w-6 text-[#F59E0B]" />], ["本月成功任務", `${done}`, <CheckCircle2 key="c" className="h-6 w-6 text-emerald-400" />], ["本月失敗任務", `${failed}`, <XCircle key="d" className="h-6 w-6 text-red-400" />]].map(([l, v, ic]) => (
          <div key={l as string} className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5"><div className="flex justify-between"><span className="text-sm text-[#64748B]">{l}</span>{ic}</div><p className="mt-2 text-2xl font-black">{v}</p></div>
        ))}
      </div>
      <ActivityWidgets />
      <OnboardingChecklist />
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <JobsList />
        <QuestsSection />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
          <h3 className="font-bold">本月使用量</h3>
          <p className="mt-2 text-sm text-[#64748B]">任務 {monthJobs.length} 次 · 消耗 {spent} 點 · 單檔上限 {me?.maxFileSizeMb ?? "—"}MB</p>
          <Link href="/pricing" className="mt-4 inline-block rounded-xl bg-[#F59E0B] px-5 py-2.5 text-sm font-bold text-[#FFFDF5]">升級方案</Link>
        </div>
        <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFFFF] p-5">
          <h3 className="font-bold">最近工作</h3>
          <div className="mt-3 space-y-2">
            {jobs.slice(0, 5).map((j) => <div key={j.id} className="flex items-center justify-between rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm"><span className="flex items-center gap-2"><Clock className="h-4 w-4 text-[#64748B]" />{j.toolName}</span><span className={j.status === "completed" ? "text-emerald-400" : j.status === "failed" ? "text-red-400" : "text-amber-400"}>{j.status}</span></div>)}
            {jobs.length === 0 && <p className="text-sm text-[#64748B]">尚無任務，去<Link href="/tools" className="text-[#F59E0B] underline">工具中心</Link>開始處理吧。</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function ActivityWidgets() {
  const [checkin, setCheckin] = useState<{ checkedIn: boolean; points: number; isMemberDay?: boolean } | null>(null);
  const [referral, setReferral] = useState<{ code: string; link: string; invitedCount: number; earnedPoints: number } | null>(null);
  const [birthday, setBirthday] = useState<{ birthMonth: number | null; birthDay: number | null; isBirthdayMonth: boolean; isBirthdayToday: boolean; claimedThisYear: boolean; claimedPoints: number | null; monthPoints: number; birthdayUsesLeft: number } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    fetch("/api/checkin").then((r) => r.json()).then(setCheckin).catch(() => {});
    fetch("/api/referral").then((r) => r.json()).then(setReferral).catch(() => {});
    fetch("/api/birthday").then((r) => r.json()).then(setBirthday).catch(() => {});
  }, []);
  async function doCheckin() {
    const res = await fetch("/api/checkin", { method: "POST" });
    const d = await res.json();
    if (res.ok) { setCheckin({ checkedIn: true, points: d.points, isMemberDay: d.isMemberDay }); window.dispatchEvent(new CustomEvent("fluxkit:credits-updated")); setMsg(`簽到成功 +${d.points} 點！`); }
    else setMsg(d.error ?? "簽到失敗");
  }
  async function claimBirthday() {
    const res = await fetch("/api/birthday/claim", { method: "POST" });
    const d = await res.json();
    if (res.ok) {
      setBirthday((b) => b ? { ...b, claimedThisYear: true, claimedPoints: d.points } : b);
      window.dispatchEvent(new CustomEvent("fluxkit:credits-updated"));
      setMsg(`生日禮物領取成功 +${d.points} 點！`);
    } else setMsg(d.error ?? "領取失敗");
  }
  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <div className="rounded-3xl border-2 border-[#FDE68A] bg-white p-5">
        <h3 className="font-black">每日簽到</h3>
        <p className="mt-1 text-sm text-[#64748B]">依方案領點數：免費 10 點／PRO 20 點／ULTIMATE 50 點，每天一次；每月 17 號會員日簽到雙倍</p>
        {checkin?.checkedIn ? <p className="mt-3 rounded-full bg-[#FFF3CD] px-4 py-2 text-center text-sm font-bold text-[#B8860B]">今日已簽到 ✓</p> : <button onClick={doCheckin} className="mt-3 w-full rounded-2xl bg-[#F59E0B] py-2.5 text-sm font-black text-white hover:bg-[#D97706]">立即簽到 +{checkin?.points ?? 10} 點{checkin?.isMemberDay ? "（會員日雙倍）" : ""}</button>}
        {msg && <p className="mt-2 text-center text-sm font-bold text-[#D97706]">{msg}</p>}
      </div>
      <div className="rounded-3xl border-2 border-[#FDE68A] bg-white p-5">
        <h3 className="font-black">🎂 生日禮物</h3>
        {birthday?.isBirthdayToday ? (
          <>
            <p className="mt-1 text-sm font-bold text-[#D97706]">今天是你的生日！全站工具 10 點特惠，今日還剩 {birthday.birthdayUsesLeft} 次</p>
            {birthday.isBirthdayMonth && !birthday.claimedThisYear && <button onClick={claimBirthday} className="mt-3 w-full rounded-2xl bg-[#F59E0B] py-2.5 text-sm font-black text-white hover:bg-[#D97706]">領取生日月禮物 +{birthday.monthPoints} 點</button>}
            {birthday.claimedThisYear && <p className="mt-3 rounded-full bg-[#FFF3CD] px-4 py-2 text-center text-sm font-bold text-[#B8860B]">今年已領取 {birthday.claimedPoints ?? 0} 點 ✓</p>}
          </>
        ) : birthday?.isBirthdayMonth ? (
          <>
            <p className="mt-1 text-sm text-[#64748B]">本月是你的生日月，生日禮物 {birthday.monthPoints} 點還沒領！</p>
            {birthday.claimedThisYear
              ? <p className="mt-3 rounded-full bg-[#FFF3CD] px-4 py-2 text-center text-sm font-bold text-[#B8860B]">今年已領取 {birthday.claimedPoints ?? 0} 點 ✓</p>
              : <button onClick={claimBirthday} className="mt-3 w-full rounded-2xl bg-[#F59E0B] py-2.5 text-sm font-black text-white hover:bg-[#D97706]">領取生日月禮物 +{birthday.monthPoints} 點</button>}
          </>
        ) : birthday?.birthMonth ? (
          <p className="mt-1 text-sm text-[#64748B]">你的生日是 {birthday.birthMonth} 月 {birthday.birthDay} 日，生日月可領 {birthday.monthPoints} 點禮物，生日當天全站工具 10 點特惠。</p>
        ) : (
          <p className="mt-1 text-sm text-[#64748B]">還沒設定生日。<Link href="/dashboard/profile" className="font-bold text-[#F59E0B] underline">設定生日領取生日禮</Link></p>
        )}
      </div>
      <div className="rounded-3xl border-2 border-[#FDE68A] bg-white p-5">
        <h3 className="font-black">邀請好友</h3>
        <p className="mt-1 text-sm text-[#64748B]">已邀請 {referral?.invitedCount ?? 0} 人 · 累積 {referral?.earnedPoints ?? 0} 點</p>
        <div className="mt-3 flex gap-2">
          <input readOnly value={referral?.link ?? "載入中…"} className="min-w-0 flex-1 rounded-xl border-2 border-[#FDE68A] bg-[#FFF8E1] px-3 py-2 text-xs" />
          <button onClick={() => { navigator.clipboard.writeText(referral?.link ?? ""); setMsg("已複製邀請連結！"); }} className="shrink-0 rounded-xl bg-[#F59E0B] px-4 py-2 text-sm font-black text-white hover:bg-[#D97706]">複製</button>
        </div>
        <p className="mt-2 text-xs text-[#64748B]">邀請碼：<b className="text-[#D97706]">{referral?.code ?? "—"}</b>（雙方各得 20 點）</p>
      </div>
    </div>
  );
}
