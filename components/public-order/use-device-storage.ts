"use client";

import { useSyncExternalStore } from "react";

/**
 * The guest's phone keeps their cart, name and last order in localStorage. Read
 * through useSyncExternalStore: the server render and hydration see "nothing saved"
 * and the saved value arrives right after, with no mismatch. When the browser blocks
 * storage (private mode), values live in memory until the page closes.
 */

const EVENT = "sethly:public-order-storage";
const memory = new Map<string, string>();

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(EVENT, notify);
  };
}

/** A saved value that re-renders when it changes (also from another tab). Null on the server. */
export function useStoredValue(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => readStored(key),
    () => null,
  );
}

/**
 * A saved value, only while `isFresh(raw, now)` holds. The clock is read here, outside
 * render, and the snapshot stays the saved string itself, so it is stable between reads.
 */
export function useFreshStoredValue(key: string, isFresh: (raw: string, now: number) => boolean): string | null {
  return useSyncExternalStore(
    subscribe,
    () => {
      const raw = readStored(key);
      return raw !== null && isFresh(raw, Date.now()) ? raw : null;
    },
    () => null,
  );
}
