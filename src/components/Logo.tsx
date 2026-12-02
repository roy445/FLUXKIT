export function FluxLogo({
  size = 36,
  withText = true,
  withSubtext = true,
  animated = false,
}: {
  size?: number;
  withText?: boolean;
  withSubtext?: boolean;
  animated?: boolean;
}) {
  // 手機版量身縮小：預設尺寸時圖示 28px（桌機 36px）、字標 15px
  // （桌機 18px），9px 副標在手機上根本看不清，直接隱藏 — 這樣
  // 360px 的頁首才塞得下 logo＋登入＋註冊＋漢堡選單。
  // 非預設尺寸（例如首頁 hero 的 130px 大圖）不受影響。
  const isDefaultSize = size === 36;
  return (
    <span className="inline-flex items-center gap-2 sm:gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 160 160"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="FLUXKIT Logo"
        className={`${animated ? "animate-glow " : ""}${isDefaultSize ? "h-7 w-7 sm:h-9 sm:w-9" : ""}`}
      >
        <defs>
          {/* 深邃漸層 */}
          <linearGradient id="fk-bg-glow" x1="0" y1="0" x2="160" y2="160" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0B132B" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>

          {/* 底層深藍羽翼 */}
          <linearGradient id="fk-layer-1" x1="20" y1="20" x2="100" y2="140" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0052D4" />
            <stop offset="60%" stopColor="#003180" />
            <stop offset="100%" stopColor="#020E2E" />
          </linearGradient>

          {/* 中層電光青羽翼 */}
          <linearGradient id="fk-layer-2" x1="35" y1="25" x2="115" y2="135" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#00F0FF" />
            <stop offset="45%" stopColor="#0099FF" />
            <stop offset="100%" stopColor="#0033AA" />
          </linearGradient>

          {/* 頂層金屬亮銀羽翼 F 頂部橫樑 */}
          <linearGradient id="fk-layer-top" x1="50" y1="20" x2="145" y2="55" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="40%" stopColor="#E2E8F0" />
            <stop offset="75%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#1E293B" />
          </linearGradient>

          {/* 頂層 F 中間曲臂橫樑 */}
          <linearGradient id="fk-layer-mid" x1="45" y1="65" x2="130" y2="95" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="50%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>

          {/* 星芒高光 */}
          <radialGradient id="fk-star-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="40%" stopColor="#A5F3FC" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#00D2FF" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* 底層外邊緣立體光暈 */}
        <path
          d="M62 16 C88 16 112 24 132 44 L114 62 C100 48 82 42 62 42 C40 42 24 58 24 80 C24 102 40 118 62 118 L76 118 L68 136 L62 136 C30 136 6 110 6 80 C6 48 30 16 62 16 Z"
          fill="url(#fk-layer-1)"
          opacity="0.85"
        />

        {/* 中層：電光青厚感切片與外輪廓 */}
        <path
          d="M74 24 C100 24 122 36 138 56 L120 72 C108 58 92 50 74 50 C54 50 38 64 38 82 C38 100 52 112 70 112 L86 112 L78 128 L70 128 C42 128 20 108 20 82 C20 54 44 24 74 24 Z"
          fill="url(#fk-layer-2)"
        />

        {/* 頂部主翼翅膀（F 上橫樑，銀白金屬反光） */}
        <path
          d="M58 28 L142 28 C150 28 156 34 154 42 L144 58 C140 64 134 68 126 68 L64 68 C50 68 40 58 42 44 C44 34 50 28 58 28 Z"
          fill="url(#fk-layer-top)"
        />
        {/* 上橫樑高光斜切面 */}
        <path
          d="M58 28 L142 28 L126 44 L52 44 Z"
          fill="#FFFFFF"
          opacity="0.6"
        />

        {/* 中間主臂（F 中橫桿，柔順向前延伸彎曲） */}
        <path
          d="M56 72 L120 72 C128 72 134 78 132 86 L124 98 C120 104 114 108 106 108 L62 108 C46 108 38 98 40 84 C42 76 48 72 56 72 Z"
          fill="url(#fk-layer-mid)"
        />

        {/* 核心立體電光青背板深槽 */}
        <path
          d="M52 48 L80 48 C72 62 70 76 72 90 L48 90 C46 76 48 62 52 48 Z"
          fill="#00E5FF"
          opacity="0.95"
        />

        {/* 核心閃爍四芒星 (The Iconic Center Spark) */}
        <g transform="translate(86, 76)">
          <circle cx="0" cy="0" r="14" fill="url(#fk-star-glow)" className={animated ? "animate-twinkle" : ""} />
          {/* 四芒星主體 */}
          <path
            d="M0 -15 Q0 0 15 0 Q0 0 0 15 Q0 0 -15 0 Q0 0 0 -15 Z"
            fill="#FFFFFF"
          />
          <circle cx="0" cy="0" r="2.5" fill="#FFFFFF" />
        </g>
      </svg>

      {withText && (
        <span className="flex flex-col">
          <span className="flex items-center text-[15px] font-black tracking-[0.16em] leading-none text-[#0F172A] sm:text-[18px]">
            <span>FLU</span>
            <span className="relative text-[#0284C7]">
              X
              <span className="absolute inset-0 text-[#00F0FF] opacity-75 blur-[1px]">X</span>
            </span>
            <span>KIT</span>
          </span>
          {/* 9px 副標在手機上看不清，<sm 直接隱藏；頁首也不渲染——
              副標（141px）比字標（98px）寬，是頁首寬度預算的大頭，
              頁尾與其他地方仍保留完整標誌。 */}
          {withSubtext && (
            <span className="mt-1 hidden text-[9px] font-bold tracking-[0.26em] text-[#64748B] sm:block">
              FILE &amp; MEDIA STUDIO
            </span>
          )}
        </span>
      )}
    </span>
  );
}
