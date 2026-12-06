// 收藏狀態共用 store（client）：整頁只打一次 GET /api/pins，
// 所有卡片上的收藏按鈕共用同一份狀態，點按後即時同步。
"use client";
import { useEffect, useState } from "react";

export interface PinsState {
  loaded: boolean;
  enabled: boolean;
  maxPins: number;
  pins: Set<string>;
  error: string;
}

const initial: PinsState = { loaded: false, enabled: false, maxPins: 8, pins: new Set(), error: "" };

let state: PinsState = initial;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setState(next: PinsState) {
  state = next;
  listeners.forEach((l) => l());
}

export function fetchPins(): Promise<void> {
  if (state.loaded || inflight) return inflight ?? Promise.resolve();
  inflight = fetch("/api/pins")
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      setState({
        loaded: true,
        enabled: d?.enabled === true,
        maxPins: typeof d?.maxPins === "number" ? d.maxPins : 8,
        pins: new Set<string>(Array.isArray(d?.pins) ? d.pins : []),
        error: "",
      });
    })
    .catch(() => setState({ ...state, loaded: true, error: "" }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function togglePin(toolId: string): Promise<string> {
  const pinned = state.pins.has(toolId);
  if (!pinned && state.pins.size >= state.maxPins) {
    const msg = `最多只能收藏 ${state.maxPins} 個工具，請先取消收藏一個再加入。`;
    setState({ ...state, error: msg });
    return msg;
  }
  const next = new Set(state.pins);
  if (pinned) next.delete(toolId);
  else next.add(toolId);
  setState({ ...state, pins: next, error: "" });
  const res = await fetch("/api/pins", {
    method: pinned ? "DELETE" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ toolId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 伺服器拒絕（例如達到上限）：還原本地狀態，顯示白話錯誤。
    setState({ ...state, error: data?.error ?? "收藏失敗，請再試一次" });
    return data?.error ?? "收藏失敗，請再試一次";
  }
  return "";
}

export function usePins(): PinsState & { toggle: (toolId: string) => Promise<string> } {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    fetchPins();
    return () => {
      listeners.delete(l);
    };
  }, []);
  return { ...state, toggle: togglePin };
}
