// 進度回報工具：同一輪任務內，顯示的百分比只會往前、不會往後。
//
// 為什麼需要：引擎回報的進度本身會倒退，例如
// - 多檔影片／音訊：每檔 FFmpeg 各跑一次 exec，progress 事件每次都從 0→100
// - 影片合併 fallback：第一次串接失敗改重新編碼，第二個 exec 又從 0 開始
// - Whisper 分段辨識：每個段落各自回報進度
// 顯示層一律取歷來最大值，訊息照常更新；只報引擎實際回報過的最大值，
// 絕不憑空編造進度。

/** 進度值夾限到 0–100（整數）；非數字一律當 0。 */
export function clampProgressValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export interface MonotonicProgress {
  /** 回報進度：顯示值只升不降；訊息每次都更新。 */
  report: (pct: number, msg: string) => void;
  /** 新一輪開始：歸零。 */
  reset: (msg?: string) => void;
  /** 完成：直接到 100%。 */
  complete: (msg?: string) => void;
  /** 目前顯示值。 */
  value: () => number;
}

/** 建立一個單調進度回報器（每輪任務一個，不可共用）。 */
export function createMonotonicProgress(emit: (pct: number, msg: string) => void): MonotonicProgress {
  let max = 0;
  return {
    report(pct, msg) {
      const v = clampProgressValue(pct);
      if (v > max) max = v;
      emit(max, msg);
    },
    reset(msg = "") {
      max = 0;
      emit(0, msg);
    },
    complete(msg = "") {
      max = 100;
      emit(100, msg);
    },
    value() {
      return max;
    },
  };
}
