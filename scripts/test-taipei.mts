// 台北時間測試：每日上限的「今天」必須是台北半夜 00:00，不是伺服器半夜。
// 伺服器在 UTC（Render），舊程式用 setHours(0,0,0,0) 抓的是 UTC 半夜，
// 配額在台北早上 08:00 才重算；現在統一用 src/lib/taipei.ts。
//   npx tsx scripts/test-taipei.mts
import { taipeiDateString, taipeiMidnightUtc, taipeiParts } from "../src/lib/taipei";
import { taipeiDateString as giftTaipeiDateString } from "../src/lib/gift";
import { taipeiDateString as membershipTaipeiDateString, taipeiParts as membershipTaipeiParts } from "../src/lib/membership";
import { taipeiISODate } from "../src/lib/festival";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("== 台北日期字串 ==");
check("23:30 台北 12/5 = 台北 12/5", taipeiDateString(new Date("2026-12-05T15:30:00Z")) === "2026-12-05");
check("00:30 台北 12/6 = 台北 12/6", taipeiDateString(new Date("2026-12-05T16:30:00Z")) === "2026-12-06");
check("台北午夜整點 = 當天", taipeiDateString(new Date("2026-12-05T16:00:00Z")) === "2026-12-06");

console.log("== 台北午夜（UTC 時間點） ==");
check(
  "台北 12/6 00:00 = UTC 12/5 16:00",
  taipeiMidnightUtc(new Date("2026-12-05T23:30:00Z")).toISOString() === "2026-12-05T16:00:00.000Z",
);
check(
  "整點午夜回傳自己",
  taipeiMidnightUtc(new Date("2026-12-05T16:00:00Z")).toISOString() === "2026-12-05T16:00:00.000Z",
);
check(
  "台北 12/5 00:00 = UTC 12/4 16:00",
  taipeiMidnightUtc(new Date("2026-12-05T15:30:00Z")).toISOString() === "2026-12-04T16:00:00.000Z",
);

console.log("== 邊界：23:30 UTC 的工作算哪一天 ==");
// 工作 A：UTC 12/5 23:30 = 台北 12/6 07:30。舊程式（UTC 半夜）會算進 12/5，
// 新程式（台北半夜）必須算進台北 12/6。
const jobA = new Date("2026-12-05T23:30:00Z");
const nowTaipeiDec6 = new Date("2026-12-06T07:30:00Z"); // 和 jobA 同一瞬間：台北 12/6 早上
check("工作 A 是台北 12/6", taipeiDateString(jobA) === "2026-12-06");
check(
  "工作 A 算進台北 12/6 的配額",
  jobA.getTime() >= taipeiMidnightUtc(nowTaipeiDec6).getTime(),
  `午夜=${taipeiMidnightUtc(nowTaipeiDec6).toISOString()}`,
);
check(
  "舊程式會漏掉它（UTC 12/6 半夜才開始，工作在那之前）",
  jobA.getTime() < new Date("2026-12-06T00:00:00Z").getTime(),
);
// 工作 B：UTC 12/5 15:30 = 台北 12/5 23:30，必須算進台北 12/5，不算進 12/6。
const jobB = new Date("2026-12-05T15:30:00Z");
check("工作 B 是台北 12/5", taipeiDateString(jobB) === "2026-12-05");
check(
  "工作 B 不算進台北 12/6 的配額",
  jobB.getTime() < taipeiMidnightUtc(nowTaipeiDec6).getTime(),
);
check(
  "工作 B 算進台北 12/5 的配額",
  jobB.getTime() >= taipeiMidnightUtc(jobB).getTime(),
);

console.log("== 單一定義：三處舊 import 路徑結果一致 ==");
const boundary = new Date("2026-12-05T16:30:00Z");
check("gift 轉出口 = 台北 12/6", giftTaipeiDateString(boundary) === "2026-12-06");
check("membership 轉出口 = 台北 12/6", membershipTaipeiDateString(boundary) === "2026-12-06");
check("festival taipeiISODate = 台北 12/6", taipeiISODate(boundary) === "2026-12-06");
const parts = taipeiParts(boundary);
check(
  "taipeiParts = 2026/12/6",
  parts.y === 2026 && parts.m === 12 && parts.d === 6,
  JSON.stringify(parts),
);
const mParts = membershipTaipeiParts(boundary);
check(
  "membership 轉出口的 taipeiParts 一致",
  mParts.y === 2026 && mParts.m === 12 && mParts.d === 6,
);

console.log(`\n台北時間：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
