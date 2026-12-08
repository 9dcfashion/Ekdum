"use client";

import { useEffect, useSyncExternalStore } from "react";

/** Browser helpers for screens that stay open all day (kitchen display, pickup TV). */

function subscribeOnline(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

/** The browser's view of the connection. True on the server and during hydration. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

/**
 * Keeps the screen from dimming or locking while the page is open (Screen Wake
 * Lock API, where the browser has it). The browser drops the lock when the tab
 * is hidden; it is taken again when the tab comes back.
 */
export function useWakeLock() {
  useEffect(() => {
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> } }).wakeLock;
    if (!wakeLock) return;
    let disposed = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const request = async () => {
      if (document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        const next = await wakeLock.request("screen");
        if (disposed) void next.release().catch(() => {});
        else sentinel = next;
      } catch {
        // Battery saver or a browser policy said no: the screen simply follows its normal timeout.
      }
    };
    const onVisibility = () => void request();

    void request();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
    };
  }, []);
}

function subscribeFullscreen(notify: () => void) {
  document.addEventListener("fullscreenchange", notify);
  return () => document.removeEventListener("fullscreenchange", notify);
}

/** Whether the page fills the whole screen, and a toggle (call it from a tap). */
export function useFullscreen(): { active: boolean; supported: boolean; toggle: () => void } {
  const active = useSyncExternalStore(
    subscribeFullscreen,
    () => !!document.fullscreenElement,
    () => false,
  );
  const supported = useSyncExternalStore(
    subscribeFullscreen,
    () => typeof document.documentElement.requestFullscreen === "function",
    () => false,
  );

  function toggle() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  return { active, supported, toggle };
}
