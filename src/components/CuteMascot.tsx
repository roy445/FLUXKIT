export function CuteMascot({ size = 140 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 160 160"
      fill="none"
      aria-label="FLUXKIT 吉祥物"
      className="animate-bounce-soft select-none"
    >
      {/* 柔和輕雲 */}
      <ellipse cx="30" cy="28" rx="22" ry="12" fill="#E0F2FE" />
      <ellipse cx="48" cy="22" rx="16" ry="10" fill="#E0F2FE" />
      <ellipse cx="128" cy="36" rx="18" ry="10" fill="#F1F5F9" />

      {/* 閃爍四芒星 */}
      <path
        d="M138 12 Q138 21 147 21 Q138 21 138 30 Q138 21 129 21 Q138 21 138 12 Z"
        fill="#00D2FF"
        className="animate-twinkle"
      />
      <circle cx="138" cy="21" r="2" fill="#FFFFFF" />

      <path
        d="M18 52 Q18 59 25 59 Q18 59 18 66 Q18 59 11 59 Q18 59 18 52 Z"
        fill="#38BDF8"
        className="animate-twinkle"
      />

      {/* 主體：圓角立體智慧檔案機器人小角色 */}
      <rect x="42" y="38" width="76" height="92" rx="22" fill="#0284C7" />
      <rect x="42" y="38" width="76" height="92" rx="22" fill="url(#cute-mascot-shine)" />

      <defs>
        <linearGradient id="cute-mascot-shine" x1="42" y1="38" x2="118" y2="130" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="60%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
      </defs>

      {/* 右上折角 (檔案特徵) */}
      <path d="M96 38 L118 60 L96 60 Z" fill="#BAE6FD" />
      <path d="M96 60 L118 60" stroke="#0369A1" strokeWidth="1.5" />

      {/* 護目螢幕 / 面部 */}
      <rect x="52" y="66" width="56" height="36" rx="14" fill="#0F172A" />

      {/* 眼睛 (電光藍圓眼) */}
      <circle cx="68" cy="82" r="5" fill="#00F0FF" />
      <circle cx="92" cy="82" r="5" fill="#00F0FF" />
      <circle cx="70" cy="80" r="1.8" fill="#FFFFFF" />
      <circle cx="94" cy="80" r="1.8" fill="#FFFFFF" />

      {/* 腮紅 */}
      <ellipse cx="60" cy="94" rx="4.5" ry="2.5" fill="#38BDF8" opacity="0.8" />
      <ellipse cx="100" cy="94" rx="4.5" ry="2.5" fill="#38BDF8" opacity="0.8" />

      {/* 微笑嘴巴 */}
      <path d="M76 90 Q80 94 84 90" stroke="#00F0FF" strokeWidth="2.2" strokeLinecap="round" fill="none" />

      {/* 小手 */}
      <circle cx="38" cy="98" r="8" fill="#7DD3FC" />
      <circle cx="122" cy="98" r="8" fill="#7DD3FC" />

      {/* 小腳 */}
      <ellipse cx="64" cy="134" rx="9" ry="5" fill="#0F172A" />
      <ellipse cx="96" cy="134" rx="9" ry="5" fill="#0F172A" />
    </svg>
  );
}

export function WaveDivider({ flip = false, color = "#F8FAFC" }: { flip?: boolean; color?: string }) {
  return (
    <svg
      viewBox="0 0 1440 60"
      preserveAspectRatio="none"
      className={`block h-[40px] w-full ${flip ? "rotate-180" : ""}`}
      aria-hidden
    >
      <path d="M0,25 C320,60 640,0 960,35 C1200,60 1360,15 1440,25 L1440,60 L0,60 Z" fill={color} />
    </svg>
  );
}
