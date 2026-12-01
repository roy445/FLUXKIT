// 聖誕禮物音效：WebAudio 即時合成，無外部音檔。
// 動畫由使用者按「開始領取」觸發，AudioContext 在手勢內建立，無自動播放問題。

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** 禮物從天上掉下來：0.8 秒噪音呼嘯（帶通濾波由高掃到低） */
export function playWhoosh(): void {
  const ac = audio();
  if (!ac) return;
  try {
    const dur = 0.8;
    const buffer = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(2400, ac.currentTime);
    filter.frequency.exponentialRampToValueAtTime(320, ac.currentTime + dur);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    src.connect(filter).connect(gain).connect(ac.destination);
    src.start();
    src.stop(ac.currentTime + dur);
  } catch {
    /* 音效失敗不影響領取流程 */
  }
}

/** 落地輕響：短促低音鼓點 */
export function playThud(): void {
  const ac = audio();
  if (!ac) return;
  try {
    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(160, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(55, ac.currentTime + 0.18);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.35, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.22);
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.25);
  } catch {
    /* 音效失敗不影響領取流程 */
  }
}

/** 叮：清脆風鈴雙音（E6 → B6），光漸漸變大時響起 */
export function playDing(): void {
  const ac = audio();
  if (!ac) return;
  try {
    const notes: Array<[number, number]> = [
      [1318.5, 0],
      [1975.5, 0.12],
    ];
    for (const [freq, delay] of notes) {
      const osc = ac.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const gain = ac.createGain();
      const t = ac.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      osc.connect(gain).connect(ac.destination);
      osc.start(t);
      osc.stop(t + 1.5);
    }
  } catch {
    /* 音效失敗不影響領取流程 */
  }
}

/** 小按鈕音：短促彈跳音 */
export function playPop(): void {
  const ac = audio();
  if (!ac) return;
  try {
    const osc = ac.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(620, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(940, ac.currentTime + 0.08);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.18, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.12);
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.15);
  } catch {
    /* 音效失敗不影響領取流程 */
  }
}
