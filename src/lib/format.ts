export function formatBytes(n: number): string {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(2) + " MB";
  return (n / 1024 / 1024 / 1024).toFixed(2) + " GB";
}

/**
 * 壓縮節省百分比（整數）：(輸入 − 輸出) / 輸入 × 100。
 * 正數 = 真的變小；負數 = 反而變大（呼叫端要老實顯示，不可以只報喜）。
 * 輸入為 0 時回傳 0，不除以零。
 */
export function sizeSavingPercent(inputBytes: number, outputBytes: number): number {
  if (inputBytes <= 0) return 0;
  return Math.round(((inputBytes - outputBytes) / inputBytes) * 100);
}
