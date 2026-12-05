// 強制全部登出（revoke-all）測試：
//  - revokeAllSessions 刪掉全部 session、回傳被撤銷的筆數
//  - 沒有 rowCount 時回傳 0（不炸掉）
//  - 路由先驗證管理員（requireAdmin 在 revoke 之前），非管理員 403
// 註：沙箱沒有真 DB，DB 行為用假 db 測；路由本身用靜態檢查
// （requireAdmin 在 revokeAllSessions 之前、回傳 403）確認守門順序。
import { readFileSync } from "node:fs";
import { revokeAllSessions } from "../src/lib/sessions";
import { sessions } from "../src/db/schema";

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}
function eq<T>(a: T, b: T) { return JSON.stringify(a) === JSON.stringify(b); }

// --- 1. revokeAllSessions：刪全部 session、回傳筆數 ---
{
  let deletedTable: unknown = null;
  const fakeDb = {
    delete: async (table: unknown) => { deletedTable = table; return { rowCount: 3 }; },
  };
  const n = await revokeAllSessions(fakeDb as never);
  check("revokeAllSessions 回傳被撤銷的筆數（3）", n === 3);
  check("revokeAllSessions 刪的是 sessions 表", deletedTable === sessions);
}

// --- 2. rowCount 缺失時回傳 0 ---
{
  const fakeDb = { delete: async () => ({ rowCount: null }) };
  const n = await revokeAllSessions(fakeDb as never);
  check("rowCount 為 null 時回傳 0", n === 0);
}

// --- 3. 路由：先驗證管理員再撤銷，非管理員 403 ---
{
  const src = readFileSync("src/app/api/admin/sessions/revoke-all/route.ts", "utf8");
  const adminIdx = src.indexOf("requireAdmin()");
  const revokeIdx = src.indexOf("revokeAllSessions(db)");
  check("路由呼叫 requireAdmin", adminIdx >= 0);
  check("requireAdmin 在 revokeAllSessions 之前（先守門再刪）", adminIdx >= 0 && revokeIdx > adminIdx);
  check("非管理員回 403", src.includes('status: 403'));
  check("路由回傳 revoked 筆數", src.includes("revoked"));
  check("路由把操作寫進 audit log", src.includes("revoke_all_sessions"));
}

// --- 4. UI：安全頁有危險區 + 警告包含自己也被登出 + 顯示撤銷筆數 ---
{
  const page = readFileSync("src/app/admin/security/page.tsx", "utf8");
  check("安全頁有「強制登出全部帳號」按鈕", page.includes("強制登出全部帳號"));
  check("UI 警告包含自己也會被登出", page.includes("包含你自己"));
  check("UI 有確認步驟（先確認再執行）", page.includes("確定要登出全部帳號嗎"));
  check("執行後顯示撤銷的 session 數", page.includes("已撤銷"));
}

console.log(`\nrevoke-all: ${pass} 通過，${fail} 失敗`);
if (fail > 0) process.exit(1);
