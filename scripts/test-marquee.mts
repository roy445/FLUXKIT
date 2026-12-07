// 橫幅跑馬燈「文字跑完再換」測試（node --loader tsx 執行）
// 執行：npm run test:marquee
// 來源級檢查：手機版（<sm）跑馬燈捲動時，輪播必須等跑馬燈捲完一整圈
// 才換下一張，不能再用 4.8 秒定時器半路切走；桌機（全文顯示、沒有
// 跑馬燈）維持 4.8 秒輪播；減弱動態時跑馬燈是靜態換行文字，也維持
// 4.8 秒（沒有動畫可等）；按住暫停必須同時暫停換張。
// 真實捲動時序（390px 看文字完整捲過才換張）由手動 / CDP 稽核做。
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok: ${name}`);
}
const src = (p: string) => readFileSync(p, "utf-8");

// ---------- 1. 一圈 = 一份文字完整捲過（動畫本身的保證） ----------
check("globals.css：跑馬燈 28 秒一圈、位移 -50%（兩份文字，一圈正好捲過一份）", () => {
  const css = src("src/app/globals.css");
  assert.ok(css.includes(".animate-marquee { animation: marquee 28s linear infinite; }"), "marquee must stay 28s linear infinite");
  assert.ok(css.includes("@keyframes marquee"), "marquee keyframes must exist");
  assert.ok(css.includes("transform: translateX(-50%)"), "one iteration must shift exactly one copy (-50% of the duplicated track)");
});

// ---------- 2. 手機跑馬燈捲動時，換張由動畫圈數驅動，不是定時器 ----------
check("CampaignBanner：兩條跑馬燈軌道（一般張＋兌換碼張）都在捲完一圈時換張", () => {
  const b = src("src/components/CampaignBanner.tsx");
  const hits = b.split("onAnimationIteration={advanceSlide}").length - 1;
  assert.equal(hits, 2, `both marquee tracks must advance on animationiteration (found ${hits})`);
  // 換張處理必須掛在跑馬燈軌道（.banner-marquee-track）本身上：每個
  // onAnimationIteration 的前一行必須是軌道的 className 行。
  const lines = b.split("\n");
  const handlerLines = lines.map((l, i) => (l.includes("onAnimationIteration={advanceSlide}") ? i : -1)).filter((i) => i >= 0);
  assert.equal(handlerLines.length, 2, "exactly two animationiteration handlers must exist");
  for (const i of handlerLines) {
    assert.ok(
      lines[i - 1].includes("banner-marquee-track animate-marquee"),
      "each handler must sit on a marquee track div",
    );
  }
});

check("CampaignBanner：跑馬燈捲動中不跑 4.8 秒定時器（定時器只在非跑馬燈時啟用）", () => {
  const b = src("src/components/CampaignBanner.tsx");
  assert.ok(b.includes("marqueeActive"), "banner must track whether the mobile marquee is animating");
  assert.ok(
    b.includes("if (!items.length || isPaused || dismissed || marqueeActive) return;"),
    "the rotation interval must bail out while the marquee is active",
  );
  assert.ok(b.includes("}, 4800);"), "desktop rotation must stay 4.8s");
  assert.ok(
    b.includes("[items.length, isPaused, dismissed, marqueeActive]"),
    "the interval effect must re-run when marqueeActive flips (resize / preference change)",
  );
});

check("CampaignBanner：只有一張時不換張（避免無意義重掛、跑馬燈重捲）", () => {
  const b = src("src/components/CampaignBanner.tsx");
  assert.ok(b.includes("if (items.length <= 1) return;"), "advanceSlide must no-op with 0/1 items");
});

// ---------- 3. 只在手機版、且跑馬燈真的在動時，才用圈數換張 ----------
check("CampaignBanner：跑馬燈啟用條件是 <sm 斷點且非減弱動態（不用 UA 嗅探）", () => {
  const b = src("src/components/CampaignBanner.tsx");
  assert.ok(!b.includes("navigator.userAgent"), "must not sniff userAgent");
  assert.ok(b.includes('window.matchMedia("(max-width: 639px)")'), "mobile must be the Tailwind sm breakpoint (640px)");
  assert.ok(b.includes('window.matchMedia("(prefers-reduced-motion: reduce)")'), "reduced-motion must be detected");
  assert.ok(
    b.includes("mobile.matches && !reduced.matches"),
    "marquee-driven advance needs mobile AND motion allowed",
  );
  assert.ok(b.includes('addEventListener("change", update)'), "must react to resize / preference changes");
});

// ---------- 4. 暫停必須同時暫停換張；桌機與減弱動態行為不變 ----------
// 機制：跑馬燈暫停（.banner-marquee-paused / :hover / :active）是
// animation-play-state: paused，動畫時鐘停住，animationiteration 就
// 不會觸發——換張跟著延後，不需要另一套計時器。
check("globals.css：暫停是 animation-play-state（凍結動畫時鐘，連帶凍結換張）", () => {
  const css = src("src/app/globals.css");
  assert.ok(css.includes(".banner-marquee-paused"), "touch-hold pause class must exist");
  assert.ok(css.includes("animation-play-state: paused"), "pause must freeze the animation clock");
});

check("CampaignBanner：按住暫停、滑過暫停、兌換碼固定、倒數藥丸都還在", () => {
  const b = src("src/components/CampaignBanner.tsx");
  assert.ok(b.includes("banner-marquee-paused"), "marquee must pause on touch-hold");
  assert.ok(b.includes("onTouchStart={() => setMarqueePaused(true)}"), "touch-hold must pause");
  assert.ok(b.includes("onTouchEnd={() => setMarqueePaused(false)}"), "releasing touch must resume");
  assert.ok(b.includes("onTouchCancel={() => setMarqueePaused(false)}"), "cancelled touch must resume");
  assert.ok(b.includes("限時代碼：{featuredCode.code}"), "redeem-code slide must keep the fixed code outside the marquee");
  assert.ok(b.includes("｜ ${countdownText}"), "mobile marquee must still append the countdown text");
  assert.ok(b.includes("sm:inline-flex"), "desktop countdown pill must stay desktop-only");
  assert.ok(b.includes("setIsPaused(true)"), "desktop hover-pause must stay");
});

// ---------- 5. 時序算術：舊行為一定切不完，新行為一定跑得完 ----------
// 舊版：手機跑馬燈 28 秒一圈，定時器 4.8 秒換張 —— 4.8 < 28，文字
// 永遠跑不完。新版：手機換張只發生在 animationiteration，也就是
// 28 秒整圈之後 —— 每一張至少完整捲過一次才換。
check("時序：28 秒一圈 > 4.8 秒定時器（舊行為必定切不完）；新行為等整圈", () => {
  const MARQUEE_MS = 28000;
  const INTERVAL_MS = 4800;
  assert.ok(INTERVAL_MS < MARQUEE_MS, "old timer would always cut the marquee short");
  const b = src("src/components/CampaignBanner.tsx");
  // 新行為下手機換張沒有任何 setTimeout/setInterval 參與：唯一的
  // setInterval 是桌機/減弱動態分支，且被 marqueeActive 擋下。
  const intervals = b.split("setInterval").length - 1;
  assert.equal(intervals, 1, `exactly one interval must remain (desktop/reduced-motion only, found ${intervals})`);
});

console.log(`\nAll ${passed} marquee checks passed.`);
