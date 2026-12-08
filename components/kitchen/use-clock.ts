"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * One shared clock for the kitchen and pickup screens, ticking every second.
 * It follows the server's time when the device clock is clearly off (cheap
 * tablets often are), so ticket timers match the time the KOT was sent.
 */

/**
 * Device clocks closer than this to the server are trusted as they are. A
 * refresh on a slow connection arrives seconds after the server stamped it, so
 * a smaller margin would make every timer jump back and forth; ticket alerts
 * work in minutes, so half a minute is precise enough.
 */
const TRUST_WITHIN_MS = 30_000;

let offsetMs = 0;
let now = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  now = Date.now() + offsetMs;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now() + offsetMs;
    timer = setInterval(tick, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
      // The next screen opened (maybe hours later) must not start from this old time.
      now = 0;
    }
  };
}

function snapshot() {
  if (!now) now = Date.now() + offsetMs;
  return now;
}

const serverSnapshot = () => 0;

/**
 * The current time in ms (server-corrected), refreshed every second. 0 during
 * the server render and hydration: callers show a placeholder or the loader's
 * own figures then, so both renders match.
 *
 * Pass the `serverNow` the page was rendered with; every refresh re-syncs.
 */
export function useKitchenClock(serverNow?: number): number {
  useEffect(() => {
    if (!serverNow) return;
    const skew = serverNow - Date.now();
    // The current correction still holds (within network delay): keep it, so timers never jitter.
    if (Math.abs(skew - offsetMs) <= TRUST_WITHIN_MS) return;
    offsetMs = Math.abs(skew) > TRUST_WITHIN_MS ? skew : 0;
    tick();
  }, [serverNow]);
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

const clockFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "8:15 pm" in IST; "--:--" before the clock is running. */
export function formatClock(ms: number): string {
  return ms ? clockFormat.format(new Date(ms)) : "--:--";
}
