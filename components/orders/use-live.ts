"use client";

import { useSyncExternalStore } from "react";

/**
 * Connection state and a shared ticking clock for the order screens. Both are
 * external stores, so components read them during render without breaking the
 * React Compiler purity rules (no Date.now() in render).
 */

function subscribeOnline(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

/** False while the browser says it is offline. Always true on the server. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

const TICK_MS = 15_000;
let clock = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribeClock(notify: () => void) {
  listeners.add(notify);
  if (!timer) {
    clock = Date.now();
    timer = setInterval(() => {
      clock = Date.now();
      for (const listener of listeners) listener();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/**
 * The current time, updated every 15 seconds (timers on the board show whole
 * minutes). 0 during server rendering and hydration: show no timer then.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribeClock, readClock, () => 0);
}

/** Stable between calls (React reads the snapshot twice), started on first read. */
function readClock(): number {
  if (!clock) clock = Date.now();
  return clock;
}
